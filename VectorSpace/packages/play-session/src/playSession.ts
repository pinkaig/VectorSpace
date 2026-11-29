/**
 * @file        playSession.ts
 * @author      Sherman Goh Wee Hao
 * @date        2026-11-11
 * @brief       Play's scene manager: which room the visitor is in, and the change from one
 *              room to the next (leave, load, start).
 *
 * @responsibility
 * Holds the visitor's current room apart from the project, so playing never writes
 * `activeSceneId`. A room only counts as started once every part it waits for (the
 * environment, later models or audio) has reported ready. Only then does it hand back
 * `roomStarted`, which the app turns into interaction's `sceneStart`.
 *
 * @guards
 *  - no double start: a part that reports ready twice counts once, and a running room ignores it
 *  - nothing for a room already left: a ready for any room but the pending one is ignored
 *  - nothing for a failed load: a failed part keeps the room loading (it can still be retried)
 *  - stop works from every phase
 *
 * @ownership
 * Pure: no Three.js, React or DOM, and it imports `@vectorspace/project` only. It does not
 * import interaction (When->Do) or load anything itself. Each function returns the next
 * session plus plain commands, and the app carries them out:
 *   loadRoom    -> show that room (media loaders then report partReady / partFailed)
 *   leaveRoom   -> interaction's exitRoom (playRun.leave) + media clean-up for the room being left
 *   roomStarted -> emit interaction's sceneStart
 *   showLoadError -> tell the visitor (the viewport overlay already shows environment errors)
 *
 * There is no 'leaving' phase: leaving is instant here, so it is the leaveRoom command
 * that comes before loadRoom in the same step.
 *
 * @documentation
 * Plan: Desktop/docs/handover "scene-and-room-state-managers-plan".
 */
import type { ProjectData } from '@vectorspace/project'

export type PlayPhase = 'idle' | 'loading' | 'running'

export interface PlayLoadError {
  sceneId: string
  part: string
  reason: string
}

export interface PlaySession {
  readonly phase: PlayPhase
  /** The room that is running (or ran last, while the next one loads). Null before the first start. */
  readonly currentSceneId: string | null
  /** Where the visitor is going while it loads; null when nothing is loading. */
  readonly pendingSceneId: string | null
  /** Parts the pending room still waits for, e.g. 'environment'. Doubles as loading progress. */
  readonly waitingFor: ReadonlySet<string>
  /** Room memory for this run: rooms that have started at least once. */
  readonly visitedRooms: ReadonlySet<string>
  /**
   * Counts roomStarted over the session's whole life, restarts included, so the app can tell
   * two arrivals in the same room apart (Restart in the starting room).
   */
  readonly arrival: number
  /** The last part that failed for the pending room; cleared when it loads. */
  readonly loadError: PlayLoadError | null
}

export type PlayCommand =
  | { kind: 'loadRoom'; sceneId: string; parts: readonly string[] }
  | { kind: 'leaveRoom'; sceneId: string }
  | { kind: 'roomStarted'; sceneId: string; arrival: number; firstVisit: boolean }
  | ({ kind: 'showLoadError' } & PlayLoadError)

export interface PlayStep {
  session: PlaySession
  commands: PlayCommand[]
}

/** Not playing. Every session starts from here. */
export const IDLE_SESSION: PlaySession = {
  phase: 'idle',
  currentSceneId: null,
  pendingSceneId: null,
  waitingFor: new Set(),
  visitedRooms: new Set(),
  arrival: 0,
  loadError: null,
}

const unchanged = (session: PlaySession): PlayStep => ({ session, commands: [] })

const hasRoom = (project: ProjectData, sceneId: string): boolean =>
  project.scenes.some((scene) => scene.id === sceneId)

/** The room in use: being loaded, else running. */
const roomInUse = (session: PlaySession): string | null => session.pendingSceneId ?? session.currentSceneId

/** The room the app should show: the one loading, else the one running, else null (idle). */
export const shownSceneId = (session: PlaySession): string | null =>
  session.phase === 'idle' ? null : roomInUse(session)

/** A room with nothing left to wait for starts at once, in the same step. */
const settle = (session: PlaySession, commands: PlayCommand[]): PlayStep => {
  if (session.phase !== 'loading' || session.waitingFor.size > 0 || session.pendingSceneId === null) {
    return { session, commands }
  }
  const sceneId = session.pendingSceneId
  const firstVisit = !session.visitedRooms.has(sceneId)
  const arrival = session.arrival + 1
  return {
    session: {
      ...session,
      phase: 'running',
      currentSceneId: sceneId,
      pendingSceneId: null,
      visitedRooms: new Set([...session.visitedRooms, sceneId]),
      arrival,
      loadError: null,
    },
    commands: [...commands, { kind: 'roomStarted', sceneId, arrival, firstVisit }],
  }
}

const loading = (session: PlaySession, sceneId: string, parts: readonly string[]): PlaySession => ({
  ...session,
  phase: 'loading',
  pendingSceneId: sceneId,
  waitingFor: new Set(parts),
  loadError: null,
})

/** The room the visitor was in, for a leaveRoom; null when nothing ran yet. */
const leaving = (session: PlaySession): PlayCommand[] => {
  const room = session.phase === 'idle' ? null : roomInUse(session)
  return room === null ? [] : [{ kind: 'leaveRoom', sceneId: room }]
}

/**
 * Starts a run in `sceneId` (Play, or Restart: back to the starting room). From a running
 * session it leaves the current room first and forgets the rooms visited; `arrival` carries on.
 * An unknown room changes nothing.
 */
export const start = (session: PlaySession, project: ProjectData, sceneId: string, parts: readonly string[]): PlayStep => {
  if (!hasRoom(project, sceneId)) return unchanged(session)
  const fresh: PlaySession = { ...IDLE_SESSION, arrival: session.arrival }
  return settle(loading(fresh, sceneId, parts), [
    ...leaving(session),
    { kind: 'loadRoom', sceneId, parts: [...parts] },
  ])
}

/**
 * Goes to another room (a door). Leaves the room the visitor is in, then loads the next.
 * Ignored when idle, when already in or going to that room, or for an unknown room.
 */
export const goTo = (session: PlaySession, project: ProjectData, sceneId: string, parts: readonly string[]): PlayStep => {
  if (session.phase === 'idle' || !hasRoom(project, sceneId) || roomInUse(session) === sceneId) return unchanged(session)
  // a room that was still loading never started, so there is nothing of it to leave
  const leave: PlayCommand[] =
    session.phase === 'running' && session.currentSceneId !== null ? [{ kind: 'leaveRoom', sceneId: session.currentSceneId }] : []
  return settle(loading(session, sceneId, parts), [...leave, { kind: 'loadRoom', sceneId, parts: [...parts] }])
}

/** A media loader says one part of `sceneId` is ready. Only counts for the room being loaded. */
export const partReady = (session: PlaySession, sceneId: string, part: string): PlayStep => {
  if (session.phase !== 'loading' || session.pendingSceneId !== sceneId || !session.waitingFor.has(part)) return unchanged(session)
  const waitingFor = new Set(session.waitingFor)
  waitingFor.delete(part)
  const loadError = session.loadError?.part === part ? null : session.loadError
  return settle({ ...session, waitingFor, loadError }, [])
}

/** A part of `sceneId` failed. The room stays loading, so it never starts, but a retry can still finish it. */
export const partFailed = (session: PlaySession, sceneId: string, part: string, reason: string): PlayStep => {
  if (session.phase !== 'loading' || session.pendingSceneId !== sceneId || !session.waitingFor.has(part)) return unchanged(session)
  const loadError: PlayLoadError = { sceneId, part, reason }
  return { session: { ...session, loadError }, commands: [{ kind: 'showLoadError', ...loadError }] }
}

/** Ends the run from any phase. `arrival` carries on, so a later start is still a new arrival. */
export const stop = (session: PlaySession): PlayStep => {
  if (session.phase === 'idle') return unchanged(session)
  return { session: { ...IDLE_SESSION, arrival: session.arrival }, commands: leaving(session) }
}
