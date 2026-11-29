/**
 * @file       doorController.ts
 * @project    VectorSpace
 * @author     Goh Pin Kai
 * @brief      Manages viewport doors, including doorway placement,
 *             room transitions, entrance positioning, and door interactions.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/

import * as THREE from 'three'
import type { CameraPose } from '../project/model'
import { doorKeepClear, type FloorArea, type FloorGridLines } from '../editor/placementRules'
import { centrePose, createRoomDoors, entrancePose, findDoorway, type DoorSide, type Doorway, type RoomDoor } from './roomDoors'
import type { PlayMove } from './Viewport'

// Each environment's doorways, by "<environmentId>|<side>", found once and kept for the
// session (finding one casts a few hundred rays). Environment files don't change while open.
const KNOWN_DOORWAYS = new Map<string, Doorway>()
// In Play a door opens only from this close (metres, across the floor); further off, the visitor is told to come closer
const DOOR_REACH = 2.5
// how far in front of a door's hit box its own wall may be, doorUnder() ignores anything less than this in front of the hit box
const IN_WALL = 0.25

/** The room standing in the scene once it has loaded (null while the next one loads). */
export type LoadedRoom = { environmentId: string; sceneId: string | undefined }

/** The viewport props the doors read, fresh on every call. */
export interface DoorState {
  doors?: readonly RoomDoor[]
  sceneId?: string
  arriveFrom?: DoorSide | null
  runtimeMode?: 'edit' | 'play'
  playMove?: PlayMove
  startCamera: CameraPose
  /** Set when a door can be used (opens its room); without it doors don't react to the pointer. */
  onDoor?: (sceneId: string) => void
}

export interface DoorControllerInput {
  scene: THREE.Scene
  environmentGroup: THREE.Group
  /** The room's things: one in front of a door hides it from the pointer. */
  objectsGroup: THREE.Group
  /** The viewport's canvas: where the pointer is read and its cursor set. */
  canvas: HTMLElement
  /** The camera the view is drawn from (it changes with the camera mode). */
  getCamera: () => THREE.Camera
  /** The room's outline when no environment is loaded (the floor grid's). */
  getEmptyRoomBox: () => THREE.Box3
  /** Where the floor grid's lines are, so each door's red space covers whole squares. */
  getGridLines: () => FloorGridLines
  getLoadedRoom: () => LoadedRoom | null
  getState: () => DoorState
  playMovement: { walkTo: (stand: THREE.Vector3) => void; cancel: () => void }
  showNotice: (text: string) => void
  requestRender: () => void
}

export const createDoorController = ({
  scene,
  environmentGroup,
  objectsGroup,
  canvas,
  getCamera,
  getEmptyRoomBox,
  getGridLines,
  getLoadedRoom,
  getState,
  playMovement,
  showNotice,
  requestRender,
}: DoorControllerInput) => {
  const layer = createRoomDoors(scene, requestRender)

  // the room's outline: its environment's bounds, or the floor grid's for an empty room
  const roomBox = () => {
    const loaded = new THREE.Box3().setFromObject(environmentGroup)
    return loaded.isEmpty() ? null : loaded
  }

  const doorwayOn = (side: DoorSide) => {
    const room = getLoadedRoom()
    const key = `${room?.environmentId ?? ''}|${side}`
    const known = KNOWN_DOORWAYS.get(key)
    if (known) return known
    const loaded = roomBox()
    const found = loaded ? findDoorway(environmentGroup, loaded, side) : findDoorway(null, getEmptyRoomBox(), side)
    if (room) KNOWN_DOORWAYS.set(key, found)
    return found
  }

  /**
   * The floor kept clear in front of each door of this room (editor/placementRules.ts); none until
   * the room has loaded, as the old room's walls are no guide to where its doors are.
   */
  const keepClearDoors = (): { area: FloorArea; inward: THREE.Vector3; label: string }[] => {
    const room = getLoadedRoom()
    const state = getState()
    if (room === null || room.sceneId !== state.sceneId) return []
    return (state.doors ?? []).map((door) => {
      const { point, inward } = doorwayOn(door.side)
      return { area: doorKeepClear(point, inward, getGridLines()), inward, label: door.label }
    })
  }
  const keepClearAreas = (): FloorArea[] => keepClearDoors().map((door) => door.area)
  /** The floor that would be kept clear for a door on `side` of this room (null until the room has loaded). */
  const keepClearOn = (side: DoorSide): FloorArea | null => {
    const room = getLoadedRoom()
    if (room === null || room.sceneId !== getState().sceneId) return null
    const { point, inward } = doorwayOn(side)
    return doorKeepClear(point, inward, getGridLines())
  }

  /** Redraws the doors; none until this room has loaded, as the old room's walls are no guide. */
  const refresh = () => {
    const room = getLoadedRoom()
    const state = getState()
    const ready = room !== null && room.sceneId === state.sceneId
    layer.update(ready ? state.doors ?? [] : [], doorwayOn)
    requestRender()
  }

  /**
   * Where Play starts: in front of the door you came through,
   * else the middle of the room. The editor keeps the start view.
   */
  const startPose = (): CameraPose => {
    const { arriveFrom: side, doors, runtimeMode, startCamera } = getState()
    if (runtimeMode !== 'play') return startCamera
    if (side && doors?.some((door) => door.side === side)) return entrancePose(doorwayOn(side))
    return centrePose(roomBox() ?? getEmptyRoomBox(), startCamera)
  }

  // The door under the pointer, if the pointer really is on it. A door's hit box is checked
  // against the room's walls and things: one in front of the door (an exhibit, a pillar) means
  // the pointer is on that, not the door. Labels are drawn over everything, so a label always
  // counts. (The door stands in the wall, so anything less than IN_WALL in front of its hit
  // box is the doorway's own wall, not something in the way.)
  const doorUnder = (picker: THREE.Raycaster, labelOnly: boolean): string | null => {
    const hit = layer.pickDoor(picker, labelOnly)
    if (!hit) return null
    if (hit.label) return hit.sceneId
    const shown = (object: THREE.Object3D) => {
      for (let item: THREE.Object3D | null = object; item; item = item.parent) if (!item.visible) return false
      return true
    }
    const inFront = picker.intersectObjects([objectsGroup, environmentGroup], true)
      .find(({ object, distance }) => distance < hit.distance - IN_WALL && (object as THREE.Mesh).isMesh && shown(object))
    return inFront ? null : hit.sceneId
  }

  /**
   * A click that may have landed on a door (or its label; in the editor, only its label). In Play the visitor has to be at
   * the door first: from further off, Walk and Tap to go both say to come closer.
   * Returns true when the click was a door's, so nothing else should handle it.
   */
  const handleClick = (picker: THREE.Raycaster, eye: THREE.Vector3, onDoor: (sceneId: string) => void): boolean => {
    const state = getState()
    // in the editor only the label goes to the room; a click on the door does nothing
    const sceneId = doorUnder(picker, state.runtimeMode !== 'play')
    if (!sceneId) return false
    const door = (state.doors ?? []).find((item) => item.sceneId === sceneId)
    // Tour spots never walks: a door click goes straight to its room
    const doorway = door && state.runtimeMode === 'play' && state.playMove !== 'tour' ? doorwayOn(door.side) : null
    const away = doorway ? Math.hypot(eye.x - doorway.point.x, eye.z - doorway.point.z) : 0
    if (door && doorway && away > DOOR_REACH) {
      // too far: the visitor has to come up to the door first (Walk with the keys, Tap to go by
      // clicking the floor near it); a click from across the room doesn't carry them there
      showNotice(state.playMove === 'walk' ? `Walk up to the door to go to ${door.label}` : `Get closer to the door to go to ${door.label}`)
      return true
    }
    playMovement.cancel()
    onDoor(sceneId)
    return true
  }

  /**
   * Where the door to `sceneId` can be seen on screen (normalised -1..1, y up): the middle of
   * the part in view, and that part's top. Null when none of it can be seen: out of view,
   * behind a wall, or seen from behind. Points over the door's front are each checked for
   * being on screen and in sight of the camera (rays are cheap with the ray index, rayIndex.ts).
   */
  const sightLine = new THREE.Raycaster()
  const doorOnScreen = (sceneId: string, camera: THREE.Camera): { x: number; top: number } | null => {
    const face = layer.doorFace(sceneId)
    if (!face) return null
    const eye = camera.getWorldPosition(new THREE.Vector3())
    // from behind (outside the room) the door can't be seen
    if (eye.clone().sub(face.base).dot(face.facing) <= 0) return null
    camera.updateMatrixWorld()
    let left = Infinity
    let right = -Infinity
    let top = -Infinity
    for (const point of face.points) {
      if (point.clone().applyMatrix4(camera.matrixWorldInverse).z >= -0.1) continue // behind the camera
      const ndc = point.clone().project(camera)
      if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) continue // off screen
      const toPoint = point.clone().sub(eye)
      const away = toPoint.length()
      sightLine.set(eye, toPoint.normalize())
      // a wall in front, not counting the doorway's own wall round the door
      sightLine.far = Math.max(0, away - IN_WALL)
      if (sightLine.intersectObject(environmentGroup, true).length > 0) continue
      left = Math.min(left, ndc.x)
      right = Math.max(right, ndc.x)
      top = Math.max(top, ndc.y)
    }
    return top === -Infinity ? null : { x: (left + right) / 2, top }
  }

  // HOVER over a door (or, in the editor, its label): it lights up and the pointer becomes a
  // hand. Not while a mouse button is held (a drag), nor for touch.
  // In Walk a door only lights up within reach, and while the mouse is held for looking the
  // pointer is the crosshair in the middle of the view. The pointer's last spot is kept so the
  // hover can be checked again when the camera moves under a still mouse (a glide, or walking),
  // else a door stays lit after it has slid out from under the pointer.
  let hovered = false
  let pointerAt: { x: number; y: number } | null = null
  let hoverPose = ''

  /** The door under the pointer (or crosshair) shows as hovered, and the cursor becomes a hand. */
  const checkHover = () => {
    const state = getState()
    const camera = getCamera()
    const play = state.runtimeMode === 'play'
    const walking = play && state.playMove === 'walk'
    let ndc: THREE.Vector2 | null = null
    if (state.onDoor && walking && document.pointerLockElement === canvas) ndc = new THREE.Vector2(0, 0)
    else if (state.onDoor && pointerAt && !document.pointerLockElement) {
      const rect = canvas.getBoundingClientRect()
      ndc = new THREE.Vector2(((pointerAt.x - rect.left) / rect.width) * 2 - 1, -((pointerAt.y - rect.top) / rect.height) * 2 + 1)
    }
    let sceneId: string | null = null
    if (ndc) {
      const picker = new THREE.Raycaster()
      picker.setFromCamera(ndc, camera)
      // in the editor only a label opens a door, so only a label reacts
      sceneId = doorUnder(picker, !play)
    }
    // Walk opens a door only from within reach (handleClick), so it only lights up from there too
    if (sceneId && walking) {
      const door = (state.doors ?? []).find((item) => item.sceneId === sceneId)
      const doorway = door ? doorwayOn(door.side) : null
      const eye = camera.position
      if (!doorway || Math.hypot(eye.x - doorway.point.x, eye.z - doorway.point.z) > DOOR_REACH) sceneId = null
    }
    const over = sceneId !== null
    if (over !== hovered) {
      hovered = over
      canvas.style.cursor = over ? 'pointer' : ''
    }
    if (layer.setHovered(sceneId, play)) requestRender()
  }

  /** The canvas's pointermove: a mouse with no button held (a held button is a drag: no hover then). */
  const pointerMoved = (event: PointerEvent) => {
    pointerAt = event.pointerType === 'mouse' && event.buttons === 0 ? { x: event.clientX, y: event.clientY } : null
    checkHover()
  }

  /** The canvas's pointerleave: nothing is under the pointer any more. */
  const pointerLeft = () => {
    pointerAt = null
    checkHover()
  }

  /** Each frame: if the camera moved (or the way of moving changed) under a still mouse, check again. */
  const cameraMoved = () => {
    const camera = getCamera()
    const { playMove, runtimeMode } = getState()
    const pose = `${camera.position.toArray().map((value) => value.toFixed(3))}|${camera.quaternion.toArray().map((value) => value.toFixed(3))}|${playMove}|${runtimeMode}`
    if (pose === hoverPose) return
    hoverPose = pose
    if (pointerAt || hovered || document.pointerLockElement === canvas) checkHover()
  }

  return {
    refresh,
    keepClearAreas,
    keepClearDoors,
    keepClearOn,
    entrancePose: startPose,
    handleClick,
    pointerMoved,
    pointerLeft,
    cameraMoved,
    labelPoint: layer.labelPoint,
    doorOnScreen,
    fadeDoors: layer.setFade,
    dispose: layer.dispose,
  }
}

export type DoorController = ReturnType<typeof createDoorController>
