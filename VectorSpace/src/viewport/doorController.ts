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
import { centrePose, createRoomDoors, entrancePose, findDoorway, type DoorSide, type Doorway, type RoomDoor } from './roomDoors'
import type { PlayMove } from './Viewport'

// Each environment's doorways, by "<environmentId>|<side>", found once and kept for the
// session (finding one casts a few hundred rays). Environment files don't change while open.
const KNOWN_DOORWAYS = new Map<string, Doorway>()
// In Play a door opens only from this close (metres, across the floor), and Tap to go
// toward a far door stops this far in front of it
const DOOR_REACH = 2.5
const DOOR_STAND = 1.2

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
}

export interface DoorControllerInput {
  scene: THREE.Scene
  environmentGroup: THREE.Group
  /** The room's outline when no environment is loaded (the floor grid's). */
  getEmptyRoomBox: () => THREE.Box3
  getLoadedRoom: () => LoadedRoom | null
  getState: () => DoorState
  playMovement: { walkTo: (stand: THREE.Vector3) => void; cancel: () => void }
  showNotice: (text: string) => void
  requestRender: () => void
}

export const createDoorController = ({
  scene,
  environmentGroup,
  getEmptyRoomBox,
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

  /**
   * A click that may have landed on a door (or its label; in the editor, only its label). In Play the visitor has to be at
   * the door first: from further off, Tap to go walks up to it and Walk says to come closer.
   * Returns true when the click was a door's, so nothing else should handle it.
   */
  const handleClick = (picker: THREE.Raycaster, eye: THREE.Vector3, onDoor: (sceneId: string) => void): boolean => {
    const state = getState()
    // in the editor only the label goes to the room; a click on the door does nothing
    const sceneId = layer.pickDoor(picker, state.runtimeMode !== 'play')
    if (!sceneId) return false
    const door = (state.doors ?? []).find((item) => item.sceneId === sceneId)
    // Tour spots never walks: a door click goes straight to its room
    const doorway = door && state.runtimeMode === 'play' && state.playMove !== 'tour' ? doorwayOn(door.side) : null
    const away = doorway ? Math.hypot(eye.x - doorway.point.x, eye.z - doorway.point.z) : 0
    if (door && doorway && away > DOOR_REACH) {
      if (state.playMove !== 'walk') {
        playMovement.walkTo(doorway.point.clone().addScaledVector(doorway.inward, DOOR_STAND))
      } else {
        showNotice(`Walk up to the door to go to ${door.label}`)
      }
      return true
    }
    playMovement.cancel()
    onDoor(sceneId)
    return true
  }

  /**
   * The pointer moved: the door (or label) under it shows as hovered. In the editor only a
   * label opens a door, so only a label reacts. Returns whether something is hovered, and
   * whether the look changed (so the frame should be drawn).
   */
  const handleHover = (picker: THREE.Raycaster | null) => {
    const play = getState().runtimeMode === 'play'
    const sceneId = picker ? layer.pickDoor(picker, !play) : null
    return { over: sceneId !== null, changed: layer.setHovered(sceneId, play) }
  }

  return { refresh, entrancePose: startPose, handleClick, handleHover, labelPoint: layer.labelPoint, dispose: layer.dispose }
}

export type DoorController = ReturnType<typeof createDoorController>
