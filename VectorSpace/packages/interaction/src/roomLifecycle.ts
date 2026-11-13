/**
 * @file        roomLifecycle.ts
 * @project     VectorSpace
 * @author      Chloe Lau Rey En
 * @brief       exitRoom / enterRoom for room changes in Play: leaving fires zone exits while the
 *              old room is still live, then drops the state and tears down; arriving starts a
 *              fresh state and returns the sceneStart to fire.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */

import type { RuntimeEvent } from './RuntimeEvent'
import { resetRuntime, type RuntimeSession } from './resetRuntime'
import type { RuntimeState } from './RuntimeState'

export interface ExitRoomOptions {
    // Id of the visitor leaving, used as the zoneExit objectId\
    occupantId: string 
    // Zones the visitor is standing in right now
    occupiedZoneIds: Iterable<string>
    // Dispatches an event; called while the caller's RuntimeState & old room are still live
    emit: (event: RuntimeEvent) => void
    // Caller drops its RuntimeState here, so panels closed by the teardown can't fire card-closed rules (Same as stopRun)
    detach: () => void
}

export interface RoomEntry {
    // Fresh state for the new room; caller stores it before emitting the events
    state: RuntimeState
    // Events to emit once the state is stored (which si just sceneStart for now)
    events: RuntimeEvent[]
}

/**
 * Call BEFORE the old room's objects are cleared.
 * Order: zone exits → detach state → teardown.
 */
export const exitRoom = (session: RuntimeSession, options: ExitRoomOptions): void => {
  for (const zoneId of options.occupiedZoneIds) {
    options.emit({ kind: 'zoneExit', objectId: options.occupantId, zoneId }) // visitor leaves every zone they were in
  }
  options.detach() // state goes first so cleanup below can't trigger rules
  resetRuntime(session, { restart: false }) // stop sequences, close panels/videos, forget zone occupancy
}

/**
 * Call AFTER the new room's objects are loaded.
 * Safe to call after exitRoom: resetRuntime is idempotent, and this also covers room changes that skipped exitRoom.
 */
export const enterRoom = (session: RuntimeSession, sceneId: string): RoomEntry => {
  const state = resetRuntime(session, { restart: true, sceneId }) // fresh state, nothing carried from the last room
  if (!state) throw new Error('enterRoom: resetRuntime did not return a state') // can't happen with restart: true; keeps the type non-null
  return { state, events: [{ kind: 'sceneStart' }] } // "someone arrives in a room" reuses sceneStart, no new event
}
