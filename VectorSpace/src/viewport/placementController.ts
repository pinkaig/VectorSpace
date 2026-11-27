/**
 * @file        placementController.ts
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @brief       Where things may stand in the editor, and keeping doors clear (the rules are in
 *              editor/placementRules.ts). Moved out of Viewport.tsx; the Viewport creates it, calls
 *              update() every frame and hands its checks to the handle.
 *                - PLACING from the catalogue (or a teacher's starter object): the thing follows the
 *                  pointer over the floor, see-through, until a click where it fits places it.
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
import { clearOfDoorways, HANG_CLEARANCE, inWalkingBand, overlaps, placementMessage, placementProblem, type FloorArea, type PlacementProblem } from '../editor/placementRules'
import { createPlacementGuide } from './placementGuide'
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
  canvas: HTMLElement
  // the floor the pointer is followed on (at the room's floor height)
  floorPlane: THREE.Plane
  getFloorLayout: () => FloorLayout
  getFloorY: () => number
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
  scene, objectsGroup, canvas, floorPlane, getFloorLayout, getFloorY, getCamera, getState, getLoadedRoom, isDragging, showNotice, requestRender, resync,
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
  const footprintOf = (node: THREE.Object3D): FloorArea | null => {
    node.updateWorldMatrix(true, true)
    const box = new THREE.Box3().setFromObject(node)
    if (box.isEmpty()) return null
    const floorY = getFloorY()
    return { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, bottom: box.min.y - floorY, top: box.max.y - floorY }
  }

  /** Whether a thing taking up this area may stand there: null if so, else why not. */
  const checkPlacement = (area: FloorArea): PlacementProblem | null => placementProblem(area, floorArea(), doors.keepClearAreas())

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
    if (!here) return to
    const fits = (point: THREE.Vector3) => {
      const dx = point.x - from.x
      const dy = point.y - from.y
      const dz = point.z - from.z
      return checkPlacement({
        minX: here.minX + dx, maxX: here.maxX + dx, minZ: here.minZ + dz, maxZ: here.maxZ + dz,
        bottom: here.bottom === undefined ? undefined : here.bottom + dy,
        top: here.top === undefined ? undefined : here.top + dy,
      }) === null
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
    const problem = area ? checkPlacement(area) : null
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
  // where the thing would take up the floor with its middle at `point` (a 1 m square while its model loads)
  const ghostFootprint = (point: THREE.Vector3): FloorArea => {
    if (ghost?.node) {
      ghost.node.position.set(point.x, ghost.item.transform.position[1], point.z)
      const area = footprintOf(ghost.node)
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
    const problem = checkPlacement(ghostFootprint(pointerOnFloor))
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
    const reach = state.pointerReach
    if (ghost && pointerOnFloor) footprint = ghostFootprint(pointerOnFloor)
    else if (editing && reach && pointerOnFloor) {
      footprint = { minX: pointerOnFloor.x - reach, maxX: pointerOnFloor.x + reach, minZ: pointerOnFloor.z - reach, maxZ: pointerOnFloor.z + reach }
    } else if (editing && isDragging() && state.selectedId) {
      const node = objectsGroup.getObjectByName(state.selectedId)
      footprint = node ? footprintOf(node) : null
    }
    if (ghost?.node) ghost.node.visible = !!pointerOnFloor
    const show = editing && (!!state.placeGuide || !!ghost || footprint !== null)
    const problem = footprint ? checkPlacement(footprint) : null
    const fits = problem === null
    // HEIGHT: a thing lifted off the floor shows how high it is, and over a door's red, how high it must hang
    const lifted = footprint?.bottom ?? 0
    const heightText = lifted > 0.05
      ? `${lifted.toFixed(1)} m up${problem === 'door' ? ` · ${HANG_CLEARANCE} m to clear the door` : ''}`
      : undefined
    const y = getFloorY()
    const keepClear = show ? doors.keepClearAreas() : []
    const key = JSON.stringify([show, footprint, fits, heightText, keepClear, y, !!ghost?.node?.visible])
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
