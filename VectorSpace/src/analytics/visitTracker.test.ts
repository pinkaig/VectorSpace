import { describe, expect, it } from 'vitest'
import type { VisitorEvent } from '../api/projects'
import { createVisitTracker } from './visitTracker'

// a tracker with a hand-turned clock; exhibits are the ids starting with "ex", and card "card-mummy" is on "ex-mummy"
const setup = () => {
  let clock = 0
  const sent: VisitorEvent[] = []
  const tracker = createVisitTracker({
    send: (event) => { sent.push(event) },
    now: () => clock,
    isExhibit: (id) => id.startsWith('ex'),
    cardOwner: (id) => (id === 'card-mummy' ? 'ex-mummy' : undefined),
  })
  return { tracker, sent, wait: (seconds: number) => { clock += seconds * 1000 } }
}

describe('visitTracker', () => {
  it('reports each room once per visit, the first room included', () => {
    const { tracker, sent } = setup()
    tracker.roomReached('a')
    tracker.roomReached('b')
    tracker.roomReached('a')
    expect(sent.filter((e) => e.event_type === 'room_reached').map((e) => e.payload)).toEqual([{ room_id: 'a' }, { room_id: 'b' }])
  })

  it('counts every click on an exhibit and none on scenery', () => {
    const { tracker, sent } = setup()
    tracker.runtimeEvent({ kind: 'click', objectId: 'ex-mummy' })
    tracker.runtimeEvent({ kind: 'click', objectId: 'ex-mummy' })
    tracker.runtimeEvent({ kind: 'click', objectId: 'wall' })
    tracker.runtimeEvent({ kind: 'sceneStart' })
    tracker.runtimeEvent({ kind: 'zoneEnter', objectId: 'ex-mummy' })
    expect(sent).toEqual([
      { event_type: 'hotspot_click', payload: { object_id: 'ex-mummy' } },
      { event_type: 'hotspot_click', payload: { object_id: 'ex-mummy' } },
    ])
  })

  // the text system's panelOpened, which the built-in click, a card's own reaction and a tour spot all
  // end in. Counting only the built-in click missed every card saved with its reaction (28 Nov).
  it('reports a card opening, however it was opened, as its exhibit', () => {
    const { tracker, sent } = setup()
    tracker.runtimeEvent({ kind: 'panelOpened', payload: { attachmentId: 'card-mummy', assetId: 't', panelId: 'panel-1' } })
    expect(sent).toEqual([{ event_type: 'card_opened', payload: { object_id: 'ex-mummy' } }])
  })

  it('ignores panels that are not an exhibit card, and panels closing', () => {
    const { tracker, sent } = setup()
    tracker.runtimeEvent({ kind: 'panelOpened', payload: { attachmentId: 'intro-sign', assetId: 't', panelId: 'panel-1' } })
    tracker.runtimeEvent({ kind: 'panelClosed', payload: { attachmentId: 'card-mummy', assetId: 't', panelId: 'panel-1' } })
    tracker.runtimeEvent({ kind: 'panelOpened' })
    expect(sent).toEqual([])
  })

  it('counts only visible time, and gives each room its own', () => {
    const { tracker, sent, wait } = setup()
    tracker.roomReached('a')
    wait(10)
    tracker.visibility(false) // 10 s in room a, sent on hide
    wait(20) // hidden: not counted
    tracker.visibility(true)
    wait(5)
    tracker.roomReached('b') // 5 more in a, sent on leaving it
    wait(7)
    tracker.stop() // 7 in b, sent on leaving the page
    expect(sent.filter((e) => e.event_type === 'time_spent').map((e) => e.payload)).toEqual([
      { seconds: 10, room_id: 'a' },
      { seconds: 5, room_id: 'a' },
      { seconds: 7, room_id: 'b' },
    ])
  })

  it('does not send a click-through of under a second', () => {
    const { tracker, sent, wait } = setup()
    tracker.roomReached('a')
    wait(0.3)
    tracker.roomReached('b')
    expect(sent.some((e) => e.event_type === 'time_spent')).toBe(false)
  })

  it('the minute backstop sends time without losing any', () => {
    const { tracker, sent, wait } = setup()
    tracker.roomReached('a')
    wait(60)
    tracker.flush()
    wait(30)
    tracker.stop()
    const seconds = sent.filter((e) => e.event_type === 'time_spent').map((e) => (e.payload as { seconds: number }).seconds)
    expect(seconds).toEqual([60, 30])
  })

  it('hiding twice in a row does not double count', () => {
    const { tracker, sent, wait } = setup()
    tracker.roomReached('a')
    wait(4)
    tracker.visibility(false)
    tracker.visibility(false)
    tracker.stop()
    const seconds = sent.filter((e) => e.event_type === 'time_spent').map((e) => (e.payload as { seconds: number }).seconds)
    expect(seconds).toEqual([4])
  })

  it('sends nothing after stop', () => {
    const { tracker, sent } = setup()
    tracker.stop()
    tracker.roomReached('a')
    tracker.runtimeEvent({ kind: 'click', objectId: 'ex-mummy' })
    expect(sent).toEqual([])
  })

  it('a failing sender never breaks the museum', async () => {
    const tracker = createVisitTracker({
      send: () => Promise.reject(new Error('offline')),
      now: () => 0,
      isExhibit: () => true,
      cardOwner: () => 'x',
    })
    expect(() => tracker.runtimeEvent({ kind: 'click', objectId: 'x' })).not.toThrow()
    const throwing = createVisitTracker({ send: () => { throw new Error('boom') }, now: () => 0, isExhibit: () => true, cardOwner: () => 'x' })
    expect(() => throwing.runtimeEvent({ kind: 'panelOpened', payload: { attachmentId: 'c' } })).not.toThrow()
  })
})
