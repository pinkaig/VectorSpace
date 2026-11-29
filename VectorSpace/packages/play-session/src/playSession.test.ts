import { describe, expect, it } from 'vitest'
import type { CameraPose, ProjectData, SceneData } from '@vectorspace/project'
import { goTo, IDLE_SESSION, partFailed, partReady, shownSceneId, start, stop, type PlayStep } from './playSession'

const pose: CameraPose = { position: [0, 1.6, 4], target: [0, 1.6, 0] } as CameraPose
const room = (id: string): SceneData => ({ id, name: id, objects: [], environmentId: 'env', startCamera: pose })
const project: ProjectData = { schemaVersion: 1, id: 'p', name: 'p', scenes: [room('a'), room('b'), room('c')], activeSceneId: 'a' }
const ENV = ['environment']

const kinds = (step: PlayStep) => step.commands.map((command) => command.kind)
/** Play started in `a` and its environment loaded. */
const runningInA = () => partReady(start(IDLE_SESSION, project, 'a', ENV).session, 'a', 'environment').session

describe('start', () => {
  it('loads the room and waits for its parts before starting it', () => {
    const step = start(IDLE_SESSION, project, 'a', ENV)
    expect(step.session.phase).toBe('loading')
    expect(step.session.pendingSceneId).toBe('a')
    expect([...step.session.waitingFor]).toEqual(['environment'])
    expect(step.commands).toEqual([{ kind: 'loadRoom', sceneId: 'a', parts: ['environment'] }])
  })

  it('starts the room once its last part is ready', () => {
    const step = partReady(start(IDLE_SESSION, project, 'a', ENV).session, 'a', 'environment')
    expect(step.session.phase).toBe('running')
    expect(step.session.currentSceneId).toBe('a')
    expect(step.commands).toEqual([{ kind: 'roomStarted', sceneId: 'a', arrival: 1, firstVisit: true }])
  })

  it('waits for every part', () => {
    let session = start(IDLE_SESSION, project, 'a', ['environment', 'models']).session
    const first = partReady(session, 'a', 'models')
    expect(first.commands).toEqual([])
    session = first.session
    expect(kinds(partReady(session, 'a', 'environment'))).toEqual(['roomStarted'])
  })

  it('starts at once when the room waits for nothing', () => {
    expect(kinds(start(IDLE_SESSION, project, 'a', []))).toEqual(['loadRoom', 'roomStarted'])
  })

  it('ignores an unknown room', () => {
    expect(start(IDLE_SESSION, project, 'nowhere', ENV)).toEqual({ session: IDLE_SESSION, commands: [] })
  })

  it('restart leaves the room, forgets visits, and counts a new arrival', () => {
    const inB = partReady(goTo(runningInA(), project, 'b', ENV).session, 'b', 'environment').session
    const restart = start(inB, project, 'a', ENV)
    expect(restart.commands[0]).toEqual({ kind: 'leaveRoom', sceneId: 'b' })
    expect([...restart.session.visitedRooms]).toEqual([])
    const started = partReady(restart.session, 'a', 'environment')
    expect(started.commands).toEqual([{ kind: 'roomStarted', sceneId: 'a', arrival: 3, firstVisit: true }])
  })
})

describe('goTo', () => {
  it('leaves the current room, then loads the next', () => {
    const step = goTo(runningInA(), project, 'b', ENV)
    expect(step.commands).toEqual([
      { kind: 'leaveRoom', sceneId: 'a' },
      { kind: 'loadRoom', sceneId: 'b', parts: ['environment'] },
    ])
    expect(step.session.currentSceneId).toBe('a')
    expect(shownSceneId(step.session)).toBe('b')
  })

  it('marks a second visit as not the first', () => {
    let session = partReady(goTo(runningInA(), project, 'b', ENV).session, 'b', 'environment').session
    session = goTo(session, project, 'a', ENV).session
    expect(partReady(session, 'a', 'environment').commands).toEqual([{ kind: 'roomStarted', sceneId: 'a', arrival: 3, firstVisit: false }])
  })

  it('ignores the room you are in, an unknown room, and an idle session', () => {
    const session = runningInA()
    expect(goTo(session, project, 'a', ENV).commands).toEqual([])
    expect(goTo(session, project, 'nowhere', ENV).commands).toEqual([])
    expect(goTo(IDLE_SESSION, project, 'b', ENV).commands).toEqual([])
  })

  it('changing course mid-load does not leave the room that never started', () => {
    const toB = goTo(runningInA(), project, 'b', ENV).session
    expect(goTo(toB, project, 'c', ENV).commands).toEqual([{ kind: 'loadRoom', sceneId: 'c', parts: ['environment'] }])
  })
})

describe('reliability guards', () => {
  it('no double start: the last part reporting twice starts the room once', () => {
    const once = partReady(start(IDLE_SESSION, project, 'a', ENV).session, 'a', 'environment')
    expect(kinds(once)).toEqual(['roomStarted'])
    expect(partReady(once.session, 'a', 'environment').commands).toEqual([])
  })

  it('nothing for a room already left: a late ready from it is ignored', () => {
    const toB = goTo(runningInA(), project, 'b', ENV).session
    expect(partReady(toB, 'a', 'environment').commands).toEqual([])
    // A -> B -> C quickly: B's ready arrives after C was asked for
    const toC = goTo(toB, project, 'c', ENV).session
    expect(partReady(toC, 'b', 'environment')).toEqual({ session: toC, commands: [] })
  })

  it('nothing for a failed load: the room stays loading and never starts', () => {
    const loadingA = start(IDLE_SESSION, project, 'a', ENV).session
    const failed = partFailed(loadingA, 'a', 'environment', 'network error')
    expect(failed.commands).toEqual([{ kind: 'showLoadError', sceneId: 'a', part: 'environment', reason: 'network error' }])
    expect(failed.session.phase).toBe('loading')
    // a retry that succeeds still starts it, and clears the error
    const retried = partReady(failed.session, 'a', 'environment')
    expect(kinds(retried)).toEqual(['roomStarted'])
    expect(retried.session.loadError).toBeNull()
  })

  it('a failure for another room is ignored', () => {
    const toB = goTo(runningInA(), project, 'b', ENV).session
    expect(partFailed(toB, 'a', 'environment', 'late').commands).toEqual([])
  })

  it('stop works from every phase', () => {
    expect(stop(IDLE_SESSION)).toEqual({ session: IDLE_SESSION, commands: [] })
    const loadingA = start(IDLE_SESSION, project, 'a', ENV).session
    expect(stop(loadingA).commands).toEqual([{ kind: 'leaveRoom', sceneId: 'a' }])
    expect(stop(runningInA()).commands).toEqual([{ kind: 'leaveRoom', sceneId: 'a' }])
    const toB = goTo(runningInA(), project, 'b', ENV).session
    const stopped = stop(toB)
    expect(stopped.session.phase).toBe('idle')
    expect(stopped.session.arrival).toBe(1)
    expect(shownSceneId(stopped.session)).toBeNull()
  })

  it('a one-room project plays as before: start, ready, one start', () => {
    const solo: ProjectData = { ...project, scenes: [room('a')] }
    const step = partReady(start(IDLE_SESSION, solo, 'a', ENV).session, 'a', 'environment')
    expect(step.commands).toEqual([{ kind: 'roomStarted', sceneId: 'a', arrival: 1, firstVisit: true }])
  })

  it('never touches the project it is given', () => {
    const before = JSON.stringify(project)
    let session = runningInA()
    session = goTo(session, project, 'b', ENV).session
    session = partReady(session, 'b', 'environment').session
    stop(session)
    expect(JSON.stringify(project)).toBe(before)
    expect(project.activeSceneId).toBe('a')
  })
})
