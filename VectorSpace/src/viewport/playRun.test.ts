/**
 * @file        playRun.test.ts
 * @project     VectorSpace
 * @author      Sherman Goh Wee Hao
 * @brief       When the play run arrives in a room: on its first frame without a play session,
 *              and only on a new session arrival for the room on screen with one.
 */
import { describe, expect, it } from 'vitest'
import {
  createActionRegistry,
  createActionSequencer,
  createEffectRegistry,
  createZoneTracker,
} from '../../packages/interaction/src/index'
import { createPlayRun, type PlayRunData } from './playRun'

const setup = (startedRoom?: PlayRunData['startedRoom']) => {
  const data: PlayRunData = {
    runtimeMode: 'play',
    sceneId: 'a',
    objects: [],
    zones: [],
    rules: [],
    startCamera: { position: [0, 2, 5], target: [0, 1, 0] } as PlayRunData['startCamera'],
    startedRoom,
  }
  const run = createPlayRun({
    getData: () => data,
    sequencer: createActionSequencer(),
    effects: createEffectRegistry(),
    actions: createActionRegistry(),
    getZoneTracker: () => createZoneTracker([]),
    occupiedZoneIds: new Set(),
    stopAudio: () => {},
    onClick: () => {},
    onReset: () => {},
  })
  return { data, run }
}

describe('playRun without a play session', () => {
  it('arrives on its first frame, as before', () => {
    const { run } = setup()
    run.update(true)
    expect(run.isRunning()).toBe(true)
  })
})

describe('playRun with a play session', () => {
  it('waits while the room loads (startedRoom null)', () => {
    const { run } = setup(null)
    run.update(true)
    expect(run.isRunning()).toBe(false)
  })

  it('arrives once the session starts the room on screen', () => {
    const { data, run } = setup(null)
    run.update(true)
    data.startedRoom = { sceneId: 'a', arrival: 1 }
    run.update(true)
    expect(run.isRunning()).toBe(true)
  })

  it('ignores a start for a room that is not on screen', () => {
    const { data, run } = setup({ sceneId: 'b', arrival: 1 })
    run.update(true)
    expect(run.isRunning()).toBe(false)
    data.sceneId = 'b'
    run.update(true)
    expect(run.isRunning()).toBe(true)
  })

  it('does not arrive again for the same arrival after leaving', () => {
    const { data, run } = setup({ sceneId: 'a', arrival: 1 })
    run.update(true)
    run.leave()
    run.update(true)
    expect(run.isRunning()).toBe(false)
    data.startedRoom = { sceneId: 'a', arrival: 2 }
    run.update(true)
    expect(run.isRunning()).toBe(true)
  })

  it('Restart tears down and waits for the session to start the room again', () => {
    const { data, run } = setup({ sceneId: 'a', arrival: 1 })
    run.update(true)
    run.restart()
    expect(run.isRunning()).toBe(false)
    run.update(true)
    expect(run.isRunning()).toBe(false)
    data.startedRoom = { sceneId: 'a', arrival: 2 }
    run.update(true)
    expect(run.isRunning()).toBe(true)
  })

  it('stops when Play ends', () => {
    const { data, run } = setup({ sceneId: 'a', arrival: 1 })
    run.update(true)
    data.runtimeMode = 'edit'
    run.update(false)
    expect(run.isRunning()).toBe(false)
  })
})
