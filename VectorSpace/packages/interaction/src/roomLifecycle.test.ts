/**
 * @file        roomLifecycle.test.ts
 * @project     VectorSpace
 * @author      Chloe Lau Rey En
 * @brief       Tests for exitRoom / enterRoom ordering and teardown.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */

import { describe, expect, it } from 'vitest'
import type { ZoneDefinition } from '@vectorspace/project'
import { createActionSequencer, type ActionGenerator } from './ActionSequencer'
import { createEffectRegistry } from './actions/registry'
import { createZoneTracker } from './zoneTracker'
import type { RuntimeEvent } from './RuntimeEvent'
import { enterRoom, exitRoom } from './roomLifecycle'

// One 2 m box zone at the origin, so a visitor at [0, 0, 0] counts as inside
const zone: ZoneDefinition = {
  id: 'zone-a',
  name: 'Zone A',
  shape: { kind: 'box', size: [2, 2, 2] },
  position: [0, 0, 0],
}

// Fresh session per test so effects and zones never leak between tests
const session = () => ({
  sequencer: createActionSequencer(),
  effects: createEffectRegistry(),
  zones: createZoneTracker([zone]),
})

describe('exitRoom', () => {
  it('fires one zoneExit per zone the visitor is in', () => {
    const emitted: RuntimeEvent[] = [] // collects what exitRoom asks the caller to dispatch
    exitRoom(session(), {
      occupantId: 'visitor',
      occupiedZoneIds: ['zone-a', 'zone-b'], // visitor standing in two zones at once
      emit: (event) => emitted.push(event),
      detach: () => {}, // not under test here
    })
    expect(emitted).toEqual([
      { kind: 'zoneExit', objectId: 'visitor', zoneId: 'zone-a' },
      { kind: 'zoneExit', objectId: 'visitor', zoneId: 'zone-b' }, // same order as given, one each
    ])
  })

  it('fires zone exits, then detaches the state, then tears down', () => {
    const live = session()
    const order: string[] = [] // records which step ran when
    live.effects.add(() => order.push('teardown')) // stands in for a fact card closing during reset
    exitRoom(live, {
      occupantId: 'visitor',
      occupiedZoneIds: ['zone-a'],
      emit: () => order.push('emit'),
      detach: () => order.push('detach'),
    })
    expect(order).toEqual(['emit', 'detach', 'teardown']) // detach before teardown = no card-closed rules on leave
  })

  it('still tears down when the visitor is in no zones', () => {
    const live = session()
    const handle = live.sequencer.start(function* (): ActionGenerator {
      yield // keeps the sequence running across ticks
      yield
    })
    live.sequencer.tick(0.016) // one frame, so the sequence is mid-run
    exitRoom(live, { occupantId: 'visitor', occupiedZoneIds: [], emit: () => {}, detach: () => {} })
    expect(live.sequencer.isRunning(handle)).toBe(false) // old room's sequences don't carry over
    expect(live.effects.size).toBe(0) // nothing left registered
  })
})

describe('enterRoom', () => {
  it('returns a fresh state for the new room and a sceneStart', () => {
    const entry = enterRoom(session(), 'scene-fossil-lab')
    expect(entry.state.currentSceneId).toBe('scene-fossil-lab') // state belongs to the room just entered
    expect(entry.state.visitedZones.size).toBe(0) // nothing carried from the last room
    expect(entry.events).toEqual([{ kind: 'sceneStart' }]) // "someone arrives in a room" fires
  })

  it('cleans up leftovers when a room change skipped exitRoom', () => {
    const live = session()
    const closed: string[] = []
    live.effects.add(() => closed.push('panel')) // left open because exitRoom never ran
    enterRoom(live, 'scene-fossil-lab')
    expect(closed).toEqual(['panel']) // enterRoom still closes it, so the fallback path is safe
  })

  it('works straight after exitRoom', () => {
    const live = session()
    exitRoom(live, { occupantId: 'visitor', occupiedZoneIds: [], emit: () => {}, detach: () => {} })
    expect(() => enterRoom(live, 'scene-fossil-lab')).not.toThrow() // the normal door path resets twice; must be harmless
  })

  it('re-arms zones so the new room fires its own zone enters', () => {
    const live = session()
    const inside = [{ id: 'visitor', position: [0, 0, 0] as [number, number, number] }]
    live.zones.tick(inside) // visitor already counted as inside
    enterRoom(live, 'scene-fossil-lab')
    expect(live.zones.tick(inside)).toHaveLength(1) // counted as a new enter after arriving
  })
})