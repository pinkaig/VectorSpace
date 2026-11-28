/**
 * @file        playRun.ts
 * @project     VectorSpace
 * @author      Chloe Lau Rey En
 * @author      Sherman Goh Wee Hao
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
  exitRoom,
  resetRuntime,
  waitSeconds,
  type ActionRegistry,
  type ActionSpec,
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
  // Play with a play session (RuntimeView): the room the session says has started. The run
  // only arrives in a room on a new arrival for the room on screen, so it waits for the
  // room's load, never starts after a failed load, and ignores a late ready from a room
  // already left (the session drops those). Left out, the run arrives on its first frame.
  startedRoom?: { sceneId: string; arrival: number } | null
}

export interface PlayRunDeps {
  getData: () => PlayRunData
  sequencer: ActionSequencer
  effects: EffectRegistry
  actions: ActionRegistry
  getZoneTracker: () => ZoneTracker // a getter because the Viewport rebuilds the tracker when zones change
  occupiedZoneIds: Set<string> // zones the visitor is in right now, kept up to date by the Viewport's zone tick
  stopAudio: () => void // the AudioSystem stays in the Viewport; the run only needs to silence it
  onClick: (objectId: string) => void // built-in "click shows its card or video", which needs the text system
  onReset: () => void // forces one object rebuild from the untouched project data
  // sees every event the run accepts, before dispatch; the visitor's analytics (src/analytics/visitTracker.ts)
  observe?: (event: RuntimeEvent) => void
}

export interface PlayRun {
  emit: (event: RuntimeEvent) => void
  update: (playing: boolean) => void // called once per frame
  isRunning: () => boolean
  restart: () => void
  stop: () => void
  leave: () => void // call before switching rooms, while the old room is still loaded
}

// "Play it: While there": a walk-in sound that should stop when the visitor walks out
const isWhileThere = (action: ActionSpec): boolean => action.kind === 'playAudio' && action.params?.whileThere === true

export const createPlayRun = (deps: PlayRunDeps): PlayRun => {
  const { getData, sequencer, effects, actions } = deps
  let runtimeState: RuntimeState | null = null
  // the room the run started in: going through a door starts the next room's run afresh
  let runSceneId = ''
  // the room just left through a door: update() waits for the next room instead of restarting this one
  let leftSceneId: string | null = null
  // with a play session: the last session arrival this run has arrived for
  let arrivedFor = 0
  const sessionManaged = () => getData().startedRoom !== undefined

  // "How often: First time" memory: rules that already fired this Play run. Kept across doors, cleared on stop/restart,
  // so a First time "arrives in a room" reaction doesn't replay every time the visitor walks back in
  const firedRuleIds = new Set<string>()
  
  // The live pieces resetRuntime / enterRoom / exitRoom tear down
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
    try {
      deps.observe?.(event)
    } catch {
      // an observer must never stop the museum from running
    }
    // Built in: clicking a thing (or reaching it on a tour) shows its info card, or its
    // video if it has no card, before and alongside any reactions the student added.
    if (event.kind === 'click' && event.objectId) deps.onClick(event.objectId)
    if (event.kind === 'zoneExit' && event.zoneId) stopWhileThere(event.zoneId) // walking out stops that zone's "While there" sounds
    const result = dispatch(event, getData().rules, projectForDispatch(), runtimeState)
    runtimeState = result.nextState
    // rule by rule (same order as result.actions) so each rule's own How often / Wait first can apply
    for (const rule of result.rulesMatched) {
      if (rule.firstTimeOnly) {
        if (firedRuleIds.has(rule.id)) continue // First time: already happened this run
        firedRuleIds.add(rule.id) // marked now, so a second click during the wait can't queue it twice
      }
      const delay = rule.delaySeconds ?? 0
      if (delay > 0) {
        // the sequencer is stopped on stop, restart and room change, so a pending wait never fires in the wrong place
        sequencer.start(function* () {
          let ran = false
          try {
            yield waitSeconds(delay)
            if (rule.zoneId && rule.actions.some(isWhileThere) && !deps.occupiedZoneIds.has(rule.zoneId)) return // walked out during the wait, so don't start it
            runActions(rule.actions)
            ran = true
          } finally {
            if (!ran && rule.firstTimeOnly) firedRuleIds.delete(rule.id) // cancelled before it ran (left the room), so First time can still happen
          }
        })
      } else runActions(rule.actions)
    }
  }

  // Runs one rule's actions now
  const runActions = (list: readonly ActionSpec[]) => {
    for (const action of list) {
      if (!runtimeState) return // the run ended while this rule was waiting
      // Executors are registered by whoever owns the action vocabulary; an
      // unregistered kind is a no-op, so an empty registry is harmless.
      void actions.execute(action, { state: runtimeState, effects }).then((next) => {
        runtimeState = next
      })
    }
  }

  // "Play it: While there": walking out of a zone stops the sounds its walk-in reactions started
  const stopWhileThere = (zoneId: string) => {
    for (const rule of getData().rules) {
      if (rule.zoneId !== zoneId || !rule.triggers.includes('zoneEnter')) continue // only this zone's walk-in reactions
      runActions(rule.actions.filter(isWhileThere).map((action) => ({ kind: 'stopAudio', params: { assetId: action.params?.assetId } })))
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
    leftSceneId = null // exiting Play or restarting cancels any pending room change
    // Clear the run first: resetting closes open cards, and those close events must not fire card-closed rules mid-restart
    runtimeState = null
    firedRuleIds.clear() // a new run: First time reactions can happen again
    resetRuntime(session(), { restart: false }) // tear down only; arrive() makes the new state
    // effects.disposeAll() above already stops every voice started via playAudio
    // (each executor registers a disposer), but stopping all audio also catches anything
    // that never made it out of the pre-unlock queue.
    deps.stopAudio()
    // ProjectData was never mutated during the run, so forcing one rebuild
    // from it is the whole visual reset.
    deps.onReset()
    runSceneId = getData().sceneId
    // with a play session, Restart arrives when the session starts the room again (update)
    if (restart && !sessionManaged()) arrive()
  }

  // Leaving through a door: fire zone exits while the old room still exists, then tear it down
  const leave = () => {
    if (!runtimeState) return // not running (e.g. edit mode), nothing to leave
    leftSceneId = runSceneId
    exitRoom(session(), {
      occupantId: 'viewer', // same id the Viewport's zone tick uses for the visitor's camera
      occupiedZoneIds: [...deps.occupiedZoneIds], // copy, because we clear the set right after
      emit,
      detach: () => { runtimeState = null }, // so fact cards closed by the teardown don't fire card-closed rules
    })
    deps.occupiedZoneIds.clear()
    deps.stopAudio()
    deps.onReset()
  }

  return {
    emit,
    update: (playing) => {
      const { sceneId, startedRoom } = getData()
      if (startedRoom !== undefined) {
        if (!playing) {
          if (runtimeState) stopRun(false)
          return
        }
        // a room change that skipped leave(): tear down only, and wait for the session's start
        if (runtimeState && runSceneId !== sceneId) stopRun(false)
        // no rule runs until the session says this room has started
        if (!runtimeState && startedRoom && startedRoom.sceneId === sceneId && startedRoom.arrival !== arrivedFor) {
          arrivedFor = startedRoom.arrival
          leftSceneId = null
          arrive()
        }
        return
      }
      if (playing && !runtimeState) {
        if (leftSceneId === sceneId) return // just left this room; wait until the new room's data arrives
        leftSceneId = null
        arrive()
      } else if (playing && runSceneId !== sceneId) stopRun(true) // fallback for room changes that skipped leave()
      else if (!playing && runtimeState) stopRun(false)
    },
    isRunning: () => runtimeState !== null,
    restart: () => stopRun(true),
    stop: () => stopRun(false),
    leave,
  }
}