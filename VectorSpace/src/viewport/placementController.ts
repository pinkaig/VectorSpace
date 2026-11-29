/**
 * @file        placementController.ts
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @brief       Where things may stand in the editor, and keeping doors clear (the rules are in
 *              editor/placementRules.ts). Moved out of Viewport.tsx; the Viewport creates it, calls
 *              update() every frame and hands its checks to the handle.
 *                - PLACING from the catalogue (or a teacher's starter object): the thing follows the
 *                  pointer over the floor, see-through and turned as picked (placingTurn), until a
 *                  click where it fits places it.
 *                - FLOOR COLOURS (placementGuide.ts) while placing, dragging, or when asked: green
 *                  floor, red in front of each door, and the thing's own space green or red.
 *                - A drag, resize or turn that ends in red is refused (the thing goes back).
 *                - A NEW DOOR (a room added beside this one): things already in front of it are moved
 *                  the shortest way clear, or reported if too big; adding a room is refused if
 *                  something can't be moved out of its door's way.
 *                - PLAY: anything still in front of a door can be walked through (collision.ts).
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import * as THREE from 'three'
import type { SceneObject } from '../project/model'
import { clearOfDoorways, HANG_CLEARANCE, inWalkingBand, overlaps, placementMessage, placementProblem, TOUCH_SLACK, type FloorArea, type PlacementProblem } from '../editor/placementRules'
import { createPlacementGuide } from './placementGuide'
import { createWallContact } from './wallContact'
import { isExhibitAsset } from '../content/assets'
import { createArtefactNode } from './syncArtefacts'
import type { FloorLayout } from './floorGrid'
import type { LoadedRoom } from './doorController'
import type { DoorSide, RoomDoor } from './roomDoors'

/** What the controller reads from the Viewport on every call (the Viewport passes its live props). */
export interface PlacementState {
  runtimeMode: 'edit' | 'play'
  sceneId: string
  objects: readonly SceneObject[]
  selectedId: string | null
  doors?: readonly RoomDoor[]
  placing?: SceneObject | null
  /**
   * How far (radians, about the vertical) the thing being placed is turned from how it was made.
   * A live value, read every frame: holding R turns it smoothly without re-rendering the page.
   */
  placingTurn?: { readonly current: number }
  onPlace?: (position: [number, number, number]) => void
  placeGuide?: boolean
  pointerReach?: number | null
  clearDoorways?: boolean
  onClearDoorways?: (moves: { id: string; position: [number, number, number] }[], names: string[], stuck: string[]) => void
}

/** The door controller's side of it: where each door's clear space is. */
export interface DoorKeepClear {
  keepClearAreas: () => FloorArea[]
  keepClearOn: (side: DoorSide) => FloorArea | null
}

export interface PlacementControllerInput {
  scene: THREE.Scene
  objectsGroup: THREE.Group
  // the room model: things may not go into its walls
  environmentGroup: THREE.Group
  canvas: HTMLElement
  // the floor the pointer is followed on (at the room's floor height)
  floorPlane: THREE.Plane
  getFloorLayout: () => FloorLayout
  getFloorY: () => number
  // the top of the room's walls (world y): things may not go higher; null when there is no room yet
  getCeilingY: () => number | null
  getCamera: () => THREE.Camera
  getState: () => PlacementState
  getLoadedRoom: () => LoadedRoom | null
  isDragging: () => boolean
  showNotice: (text: string) => void
  requestRender: () => void
  // rebuild the things from the project data (puts a refused drag back)
  resync: () => void
}

// a model that never loads (a missing file) stops holding up a new door's clearing after this long
const LOAD_WAIT_MS = 5000

export const createPlacementController = ({
  scene, objectsGroup, environmentGroup, canvas, floorPlane, getFloorLayout, getFloorY, getCeilingY, getCamera, getState, getLoadedRoom, isDragging, showNotice, requestRender, resync,
}: PlacementControllerInput) => {
  const guide = createPlacementGuide(scene)
  // the doors, once the door controller exists (useDoors)
  let doors: DoorKeepClear = { keepClearAreas: () => [], keepClearOn: () => null }

  const floorArea = (): FloorArea => {
    const { centerX, centerZ, width, depth } = getFloorLayout()
    return { minX: centerX - width / 2, maxX: centerX + width / 2, minZ: centerZ - depth / 2, maxZ: centerZ + depth / 2 }
  }
  // the floor a thing takes up (its outline seen from above), and how high it reaches above the
  // floor, so a thing hung high or lying flat can be over a door's red (placementRules inWalkingBand)
  // `assetId`: what the thing is, when it isn't one of the room's things yet (the one being placed)
  const footprintOf = (node: THREE.Object3D, assetId?: string): FloorArea | null => {
    node.updateWorldMatrix(true, true)
    const box = new THREE.Box3().setFromObject(node)
    if (box.isEmpty()) return null
    const floorY = getFloorY()
    const asset = assetId ?? getState().objects.find((object) => object.id === node.name)?.assetId
    const exhibit = !!asset && isExhibitAsset(asset) // never "flat enough to step over" (placementRules)
    return { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, bottom: box.min.y - floorY, top: box.max.y - floorY, exhibit }
  }

  /** Whether a thing taking up this area may stand there (doors and the floor's edge only): null if so, else why not. */
  const checkPlacement = (area: FloorArea): PlacementProblem | null => placementProblem(area, floorArea(), doors.keepClearAreas())

  // how high the ceiling is above the floor; a room under this tall has no ceiling to speak of (the
  // empty floor), so nothing is limited
  const MIN_CEILING = 1.5
  const ceilingHeight = (): number | null => {
    const top = getCeilingY()
    const height = top === null ? null : top - getFloorY()
    return height !== null && height >= MIN_CEILING ? height : null
  }
  // the room's thing (a child of objectsGroup) that `node` is, or is part of
  const thingOf = (node: THREE.Object3D): THREE.Object3D => {
    let thing = node
    while (thing.parent && thing.parent !== objectsGroup) thing = thing.parent
    return thing
  }
  // the spaces the room's other things take up (not `self`, nor the thing it is part of); hidden
  // things and ones still loading don't count
  const othersThan = (self: THREE.Object3D | null): FloorArea[] => {
    const mine = self ? thingOf(self) : null
    return objectsGroup.children
      .filter((child) => child !== mine && child.visible)
      .map((child) => footprintOf(child))
      .filter((area): area is FloorArea => area !== null)
  }
  // While a thing is dragged or placed, the other things stand still, so measuring them all again
  // every frame gives the same answer: remember the list for a moment (REMEMBER_MS). A model that
  // finishes loading mid-drag is picked up within that time. The final checks (a click to place,
  // a drag let go) still measure afresh with othersThan.
  const REMEMBER_MS = 250
  let othersMemo: { self: THREE.Object3D | null; at: number; areas: FloorArea[] } | null = null
  const othersThanRecent = (self: THREE.Object3D | null): FloorArea[] => {
    const now = performance.now()
    if (othersMemo && othersMemo.self === self && now - othersMemo.at < REMEMBER_MS) return othersMemo.areas
    othersMemo = { self, at: now, areas: othersThan(self) }
    return othersMemo.areas
  }
  // whether a thing's space cuts into the room's walls. Its box starts a little above the floor (or
  // its own bottom, if higher), so the floor it stands on doesn't count, and is a touch smaller all
  // round, so a thing standing flush against a wall is fine
  const wallContact = createWallContact(environmentGroup)
  const WALL_FLOOR_GAP = 0.05
  let wallMemo: { key: string; at: number; hit: boolean } | null = null
  const hitsWall = (area: FloorArea): boolean => {
    const floorY = getFloorY()
    const box = new THREE.Box3(
      new THREE.Vector3(area.minX + TOUCH_SLACK, floorY + Math.max(area.bottom ?? 0, 0) + WALL_FLOOR_GAP, area.minZ + TOUCH_SLACK),
      new THREE.Vector3(area.maxX - TOUCH_SLACK, floorY + (area.top ?? 1.7) - TOUCH_SLACK, area.maxZ - TOUCH_SLACK),
    )
    if (!(box.min.x < box.max.x && box.min.y < box.max.y && box.min.z < box.max.z)) return false
    // the same box as just now (the pointer is still): the same answer, without testing the walls again
    const key = `${box.min.toArray()}|${box.max.toArray()}`
    const now = performance.now()
    if (wallMemo && wallMemo.key === key && now - wallMemo.at < REMEMBER_MS) return wallMemo.hit
    wallMemo = { key, at: now, hit: wallContact(box) }
    return wallMemo.hit
  }

  /**
   * A thing's own check: the doors and the floor's edge, and also the other things, the walls and the ceiling.
   * `limits` (while it is moved) can stretch the ceiling for a thing already through it, and add the
   * floor, so it can't be pushed any further out than it already is.
   */
  const checkThing = (area: FloorArea, others: readonly FloorArea[], limits: { ceiling?: number | null; lowest?: number | null } = {}): PlacementProblem | null =>
    placementProblem(area, floorArea(), doors.keepClearAreas(), { others, ceiling: ceilingHeight(), hitsWall, ...limits })

  /** The smallest move out of every door's way, staying on the floor: [0, 0] if not in the way, null if it can't be. */
  const wayOutOfDoorways = (area: FloorArea): [number, number] | null => clearOfDoorways(area, floorArea(), doors.keepClearAreas())

  /** The things (by name) that would block a door on `side` of this room and couldn't be moved clear of it. */
  const blockersOfNewDoor = (side: DoorSide): string[] => {
    const added = doors.keepClearOn(side)
    if (!added) return []
    const zones = [...doors.keepClearAreas(), added]
    return getState().objects
      .filter((object) => !object.parentId)
      .filter((object) => {
        const node = objectsGroup.getObjectByName(object.id)
        const area = node ? footprintOf(node) : null
        return area !== null && clearOfDoorways(area, floorArea(), zones) === null
      })
      .map((object) => object.name)
  }

  /**
   * A thing being moved from `from` toward `to` (world space): where it may go. It goes all the way
   * if it fits there; else as far as it fits, then slides along the boundary (the red in front of a
   * door, the floor's edge) on whichever directions are still free, like walking into a wall. A thing
   * already somewhere it may not be (placed before the rule) moves freely, so it can be got out.
   */
  const constrainMove = (id: string, from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 => {
    const node = objectsGroup.getObjectByName(id)
    const here = node ? footprintOf(node) : null
    if (!node || !here) return to
    const others = othersThanRecent(node) // worked out once per move, not for every point tried
    // not into the floor, nor through the ceiling. A thing already clearly past one (a model that
    // dips below its base as it was made, or something placed before these rules) may stay where it
    // is but go no further out. Only "clearly" past: one just within the touching slack counts as
    // at the limit, or each step could add another slack's worth and it would creep through.
    const ceiling = ceilingHeight()
    const bottom = here.bottom ?? 0
    const top = here.top ?? 0
    const limits = {
      lowest: bottom < -TOUCH_SLACK ? bottom + TOUCH_SLACK - 1e-6 : 0,
      ceiling: ceiling === null ? null : top > ceiling + TOUCH_SLACK ? top - TOUCH_SLACK + 1e-6 : ceiling,
    }
    const fits = (point: THREE.Vector3) => {
      const dx = point.x - from.x
      const dy = point.y - from.y
      const dz = point.z - from.z
      return checkThing({
        ...here, // keeps what it is (an exhibit can't lie on the red)
        minX: here.minX + dx, maxX: here.maxX + dx, minZ: here.minZ + dz, maxZ: here.maxZ + dz,
        bottom: here.bottom === undefined ? undefined : here.bottom + dy,
        top: here.top === undefined ? undefined : here.top + dy,
      }, others, limits) === null
    }
    if (fits(to) || !fits(from)) return to.clone()
    // the furthest point from `start` toward `end` that still fits (found by halving the gap)
    const reach = (start: THREE.Vector3, end: THREE.Vector3) => {
      let near = 0
      let far = 1
      for (let step = 0; step < 12; step += 1) {
        const middle = (near + far) / 2
        if (fits(start.clone().lerp(end, middle))) near = middle
        else far = middle
      }
      return start.clone().lerp(end, near)
    }
    let point = reach(from, to)
    // then slide along the boundary: each direction on its own, as far as it goes
    for (const axis of ['x', 'z', 'y'] as const) {
      const along = point.clone()
      along[axis] = to[axis]
      point = fits(along) ? along : reach(point, along)
    }
    return point
  }

  /** A drag, resize or turn just let go (the thing already stands there): true if refused, and it goes back. */
  const refuse = (id: string): boolean => {
    const node = objectsGroup.getObjectByName(id)
    const area = node ? footprintOf(node) : null
    const problem = node && area ? checkThing(area, othersThan(node)) : null
    if (!problem) return false
    showNotice(placementMessage(problem))
    resync()
    requestRender()
    return true
  }

  // ---- PLACING: the thing following the pointer (built like a placed one, see-through) -------
  const ghostGroup = new THREE.Group()
  scene.add(ghostGroup)
  let ghost: { item: SceneObject; node: THREE.Object3D | null } | null = null
  let pointerOnFloor: THREE.Vector3 | null = null
  const disposeGhost = () => {
    ghostGroup.children.forEach((child) => child.traverse((part) => {
      const mesh = part as THREE.Mesh
      if (!mesh.isMesh) return
      ;(Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((material) => material.dispose())
      if (!part.userData.sharedResources) mesh.geometry.dispose()
    }))
    ghostGroup.clear()
  }
  const buildGhost = (item: SceneObject): THREE.Object3D | null => {
    const node = createArtefactNode(item, () => {
      if (ghost?.item === item && !ghost.node) ghost.node = buildGhost(item)
      requestRender()
    })
    if (!node) return null
    // its own see-through copies of the materials: the originals are shared with every placed copy
    node.traverse((part) => {
      const mesh = part as THREE.Mesh
      if (!mesh.isMesh) return
      const see = (material: THREE.Material) => Object.assign(material.clone(), { transparent: true, opacity: 0.6, depthWrite: false })
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(see) : see(mesh.material)
      mesh.raycast = () => {} // never picked
    })
    node.visible = false
    ghostGroup.add(node)
    return node
  }
  const syncGhost = () => {
    const state = getState()
    const placing = state.runtimeMode === 'play' ? null : state.placing ?? null
    if (ghost?.item === placing || (!ghost && !placing)) return
    disposeGhost()
    ghost = placing ? { item: placing, node: buildGhost(placing) } : null
  }
  // where the thing would take up the floor with its middle at `point`, turned as picked (a 1 m square
  // while its model loads)
  const ghostFootprint = (point: THREE.Vector3): FloorArea => {
    if (ghost?.node) {
      ghost.node.position.set(point.x, ghost.item.transform.position[1], point.z)
      ghost.node.rotation.y = ghost.item.transform.rotation[1] + (getState().placingTurn?.current ?? 0)
      const area = footprintOf(ghost.node, ghost.item.assetId)
      if (area) return area
    }
    return { minX: point.x - 0.5, maxX: point.x + 0.5, minZ: point.z - 0.5, maxZ: point.z + 0.5 }
  }
  // the pointer over the floor, for the thing being placed (or the pointerReach outline)
  const pointerMoved = (event: PointerEvent) => {
    if (!ghost && !getState().pointerReach) return
    const rect = canvas.getBoundingClientRect()
    const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    const picker = new THREE.Raycaster()
    picker.setFromCamera(ndc, getCamera())
    pointerOnFloor = picker.ray.intersectPlane(floorPlane, new THREE.Vector3())
    requestRender()
  }
  const pointerLeft = () => { pointerOnFloor = null; requestRender() }
  canvas.addEventListener('pointermove', pointerMoved)
  canvas.addEventListener('pointerleave', pointerLeft)

  /**
   * A click in the view (not a drag): while placing, it puts the thing down where it fits, or says
   * why not. Returns true when the click was the placing's, so nothing else should handle it.
   */
  const handleClick = (event: PointerEvent): boolean => {
    if (!ghost) return false
    pointerMoved(event)
    const { onPlace } = getState()
    if (!pointerOnFloor || !onPlace) return true
    const problem = checkThing(ghostFootprint(pointerOnFloor), othersThan(null))
    if (problem) showNotice(placementMessage(problem))
    else onPlace([pointerOnFloor.x, ghost.item.transform.position[1], pointerOnFloor.z])
    return true
  }

  // ---- FLOOR COLOURS: while placing, while dragging a thing, and when asked (placeGuide) ---------
  let guideKey = ''
  const updateGuide = () => {
    syncGhost()
    const state = getState()
    const editing = state.runtimeMode !== 'play'
    let footprint: FloorArea | null = null
    // a thing (the one being placed, or dragged) is also checked against the others and the
    // ceiling; a suggested spot's outline (pointerReach) only against the doors and the floor
    let others: FloorArea[] | null = null
    const reach = state.pointerReach
    if (ghost && pointerOnFloor) {
      footprint = ghostFootprint(pointerOnFloor)
      others = othersThanRecent(null)
    } else if (editing && reach && pointerOnFloor) {
      footprint = { minX: pointerOnFloor.x - reach, maxX: pointerOnFloor.x + reach, minZ: pointerOnFloor.z - reach, maxZ: pointerOnFloor.z + reach }
    } else if (editing && isDragging() && state.selectedId) {
      const node = objectsGroup.getObjectByName(state.selectedId)
      footprint = node ? footprintOf(node) : null
      others = node ? othersThanRecent(node) : null
    }
    if (ghost?.node) ghost.node.visible = !!pointerOnFloor
    const show = editing && (!!state.placeGuide || !!ghost || footprint !== null)
    const problem = !footprint ? null : others ? checkThing(footprint, others) : checkPlacement(footprint)
    const fits = problem === null
    // HEIGHT: a thing lifted off the floor shows how high it is, and over a door's red, how high it must hang
    const lifted = footprint?.bottom ?? 0
    const heightText = lifted > 0.05
      ? `${lifted.toFixed(1)} m up${problem === 'door' ? ` · ${HANG_CLEARANCE} m to clear the door` : ''}`
      : undefined
    const y = getFloorY()
    const keepClear = show ? doors.keepClearAreas() : []
    // the ghost's angle too, so turning a round thing (whose footprint barely changes) still redraws
    const key = JSON.stringify([show, footprint, fits, heightText, keepClear, y, !!ghost?.node?.visible, ghost?.node?.rotation.y.toFixed(3)])
    if (key === guideKey) return
    guideKey = key
    guide.showZones(show ? floorArea() : null, keepClear, y)
    guide.showFootprint(show ? footprint : null, fits, y, heightText)
    requestRender()
  }

  // ---- A NEW DOOR (clearDoorways): things already in front of it are moved clear. Done once per
  // room and set of doors, when the room and every thing in it have loaded (their sizes are needed).
  let clearedKey = ''
  let waitKey = ''
  let waitingSince = 0
  const clearNewDoorways = () => {
    const state = getState()
    if (!state.clearDoorways || !state.onClearDoorways || state.runtimeMode === 'play') return
    const room = getLoadedRoom()
    if (!room || room.sceneId !== state.sceneId) return
    const key = `${state.sceneId}|${(state.doors ?? []).map((door) => `${door.side}:${door.sceneId}`).join(',')}`
    if (key === clearedKey) return
    const things = state.objects.filter((object) => !object.parentId)
    const nodes = things.map((object) => objectsGroup.getObjectByName(object.id))
    if (waitKey !== key) { waitKey = key; waitingSince = performance.now() }
    if (nodes.some((node) => !node) && performance.now() - waitingSince < LOAD_WAIT_MS) return // a model still loading: try again next frame
    clearedKey = key
    const moves: { id: string; position: [number, number, number] }[] = []
    const names: string[] = []
    const stuck: string[] = []
    things.forEach((object, index) => {
      const node = nodes[index]
      const area = node ? footprintOf(node) : null
      if (!area) return
      const way = wayOutOfDoorways(area)
      if (!way) { stuck.push(object.name); return } // too big to go anywhere: Play lets visitors through it (isPassable)
      const [dx, dz] = way
      if (dx === 0 && dz === 0) return
      const [x, y, z] = object.transform.position
      moves.push({ id: object.id, position: [x + dx, y, z + dz] })
      names.push(object.name)
    })
    state.onClearDoorways(moves, names, stuck)
  }

  /** Every frame: the thing being placed, the floor colours, and clearing a new door. */
  const update = () => {
    updateGuide()
    clearNewDoorways()
  }

  // ---- PLAY: a thing left standing in front of a door is no wall, so visitors never get stuck
  // short of it. Worked out again when the things, the doors or the room change.
  let passableKey = ''
  let passableObjects: readonly SceneObject[] | null = null
  let passableIds = new Set<string>()
  const doorBlockerIds = () => {
    const state = getState()
    const key = `${getLoadedRoom()?.sceneId}|${(state.doors ?? []).map((door) => door.side).join(',')}|${objectsGroup.children.length}`
    if (key === passableKey && state.objects === passableObjects) return passableIds
    passableKey = key
    passableObjects = state.objects
    const zones = doors.keepClearAreas()
    passableIds = new Set(objectsGroup.children.filter((node) => {
      const area = footprintOf(node)
      // one hung above the walking height, or lying flat, is no wall anyway
      return area !== null && inWalkingBand(area) && zones.some((zone) => overlaps(area, zone))
    }).map((node) => node.name))
    return passableIds
  }
  /** For collision.ts: a thing's mesh visitors may walk through (its thing stands in front of a door). */
  const isPassable = (mesh: THREE.Mesh): boolean => {
    let top: THREE.Object3D | null = mesh
    while (top && top.parent !== objectsGroup) top = top.parent
    return !!top && doorBlockerIds().has(top.name)
  }

  /** Hands over the doors once the door controller exists. */
  const useDoors = (next: DoorKeepClear) => { doors = next }

  const dispose = () => {
    canvas.removeEventListener('pointermove', pointerMoved)
    canvas.removeEventListener('pointerleave', pointerLeft)
    disposeGhost()
    scene.remove(ghostGroup)
    guide.dispose()
  }

  return { update, handleClick, refuse, constrainMove, checkPlacement, wayOutOfDoorways, blockersOfNewDoor, isPassable, useDoors, dispose }
}

export type PlacementController = ReturnType<typeof createPlacementController>
