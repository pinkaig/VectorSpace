/**
 * @file        playRun.ts
 * @project     VectorSpace
 * @author      Sherman Goh Wee Hao
 * @author      Chloe Lau Rey En
 * @brief       The play-mode run lifecycle (start, restart, room change, stop) and the single
 *              path from runtime events into the dispatcher. Moved out of Viewport.tsx.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
import type { CameraPose, InteractionRule, SceneObject, ZoneDefinition } from '../project/model'
import {
  dispatch,
  enterRoom,
  resetRuntime,
  type ActionRegistry,
  type ActionSequencer,
  type EffectRegistry,
  type RuntimeEvent,
  type RuntimeState,
  type ZoneTracker,
} from '../../packages/interaction/src/index'

// What the run reads from the Viewport on every call; the Viewport passes dataRef.current
export interface PlayRunData {
  runtimeMode: 'edit' | 'play'
  sceneId: string
  objects: readonly SceneObject[]
  zones: readonly ZoneDefinition[]
  rules: readonly InteractionRule[]
  startCamera: CameraPose
}

export interface PlayRunDeps {
  getData: () => PlayRunData
  sequencer: ActionSequencer
  effects: EffectRegistry
  actions: ActionRegistry
  getZoneTracker: () => ZoneTracker // a getter because the Viewport rebuilds the tracker when zones change
  stopAudio: () => void // the AudioSystem stays in the Viewport; the run only needs to silence it
  onClick: (objectId: string) => void // built-in "click shows its card or video", which needs the text system
  onReset: () => void // forces one object rebuild from the untouched project data
}

export interface PlayRun {
  emit: (event: RuntimeEvent) => void
  update: (playing: boolean) => void // called once per frame
  isRunning: () => boolean
  restart: () => void
  stop: () => void
}

export const createPlayRun = (deps: PlayRunDeps): PlayRun => {
  const { getData, sequencer, effects, actions } = deps
  let runtimeState: RuntimeState | null = null
  // the room the run started in: going through a door starts the next room's run afresh
  let runSceneId = ''

  // The live pieces resetRuntime / enterRoom tear down
  const session = () => ({ sequencer, effects, zones: deps.getZoneTracker() })

  /**
   * dispatch() takes a ProjectData for rule context but must never mutate it.
   * The viewport only holds the active scene's objects, so this assembles the
   * minimum shape the signature needs without copying the whole project.
   */
  const projectForDispatch = () => {
    const data = getData()
    return {
      schemaVersion: 1 as const,
      id: 'runtime',
      name: 'runtime',
      activeSceneId: data.sceneId,
      scenes: [{
        id: data.sceneId,
        name: 'runtime',
        objects: data.objects as SceneObject[],
        environmentId: '',
        startCamera: data.startCamera,
        zones: data.zones as ZoneDefinition[],
      }],
      rules: data.rules as InteractionRule[],
    }
  }

  /**
   * The single path from any event source into the pure dispatcher. Tier 1
   * sources call this; it never runs on the frame loop itself.
   */
  const emit = (event: RuntimeEvent) => {
    if (getData().runtimeMode !== 'play' || !runtimeState) return
    // Built in: clicking a thing (or reaching it on a tour) shows its info card, or its
    // video if it has no card, before and alongside any reactions the student added.
    if (event.kind === 'click' && event.objectId) deps.onClick(event.objectId)
    const result = dispatch(event, getData().rules, projectForDispatch(), runtimeState)
    runtimeState = result.nextState
    for (const action of result.actions) {
      // Executors are registered by whoever owns the action vocabulary; an
      // unregistered kind is a no-op, so an empty registry is harmless.
      void actions.execute(action, { state: runtimeState, effects }).then((next) => {
        runtimeState = next
      })
    }
  }

  // Every arrival (Play starts, R restart, door) goes through enterRoom, so there is one path into a room
  const arrive = () => {
    const { sceneId } = getData()
    const entry = enterRoom(session(), sceneId) // reset leftovers, fresh state, sceneStart to fire
    runtimeState = entry.state
    runSceneId = sceneId
    for (const event of entry.events) emit(event) // after the state is stored, or emit ignores the event
  }

  /** Shared by "exit play mode" and "restart scene", per the design doc. */
  const stopRun = (restart: boolean) => {
    // Clear the run first: resetting closes open cards, and those close events must not fire card-closed rules mid-restart
    runtimeState = null
    resetRuntime(session(), { restart: false }) // tear down only; arrive() makes the new state
    // effects.disposeAll() above already stops every voice started via playAudio
    // (each executor registers a disposer), but stopping all audio also catches anything
    // that never made it out of the pre-unlock queue.
    deps.stopAudio()
    // ProjectData was never mutated during the run, so forcing one rebuild
    // from it is the whole visual reset.
    deps.onReset()
    runSceneId = getData().sceneId
    if (restart) arrive()
  }

  return {
    emit,
    update: (playing) => {
      // same three cases the frame loop used to check inline
      if (playing && !runtimeState) arrive()
      else if (playing && runSceneId !== getData().sceneId) stopRun(true)
      else if (!playing && runtimeState) stopRun(false)
    },
    isRunning: () => runtimeState !== null,
    restart: () => stopRun(true),
    stop: () => stopRun(false),
  }
}