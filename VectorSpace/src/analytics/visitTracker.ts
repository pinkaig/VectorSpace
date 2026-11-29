/**
 * @file        visitTracker.ts
 * @project     VectorSpace
 * @author      Sherman Goh Wee Hao
 * @brief       Assignment analytics, the visitor's side: turns what happens in a museum into the
 *              four events the teacher's Results page counts (M3-audit #7).
 *
 *              room_reached   once per room per visit, the first room included, so "reached room 2"
 *                             is "this visit reached two or more rooms"
 *              hotspot_click  every click on an exhibit: an object with a fact card, a video or a
 *                             click reaction. Scenery is not an exhibit and is not counted
 *              card_opened    every fact card or video pop-up that opens on an exhibit, however it
 *                             opened: the built-in click, the card's own reaction or a tour spot.
 *                             Counted from the text system's panelOpened, which all three go through
 *              time_spent     seconds while the tab is visible, per room. Sent when the visitor
 *                             changes room, hides or leaves the page, and every minute as a backstop
 *
 *              Pure on purpose: the clock, the sender, "is this an exhibit" and "whose card is this" are passed in, so the
 *              timing rules are tested exactly (visitTracker.test.ts) without a browser. A failed send
 *              is dropped: analytics must never break the museum.
 *
 *              The server does the trusting: the session id comes from GET /visit/{slug}, and the
 *              server finds the museum from it (apps/api/app/routers/analytics.py).
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */

import type { VisitorEvent } from '../api/projects'

export interface VisitTrackerDeps {
  send: (event: VisitorEvent) => Promise<unknown> | void
  now: () => number // milliseconds; Date.now in the app, a fake clock in tests
  isExhibit: (objectId: string) => boolean
  /** The object a card or video pop-up belongs to, by the panel's attachment id; undefined for any other panel. */
  cardOwner: (attachmentId: string) => string | undefined
}

export interface VisitTracker {
  roomReached: (roomId: string) => void
  /** Every event the play run fires (playRun.emit); clicks and panel openings are used. */
  runtimeEvent: (event: { kind: string; objectId?: string; payload?: Record<string, unknown> }) => void
  /** The tab became visible or hidden. */
  visibility: (visible: boolean) => void
  /** Send the time so far (the page is closing, or the minute backstop). */
  flush: () => void
  /** The page is going away: flush, then ignore anything else. */
  stop: () => void
}

const MIN_SECONDS = 1 // less than a second in a room is a click-through, not time spent

export function createVisitTracker({ send, now, isExhibit, cardOwner }: VisitTrackerDeps): VisitTracker {
  const reached = new Set<string>()
  let room: string | null = null
  let visibleSince: number | null = now() // the page opens visible
  let banked = 0 // visible milliseconds in this room not yet sent
  let stopped = false

  const post = (event: VisitorEvent) => {
    if (stopped) return
    try {
      void Promise.resolve(send(event)).catch(() => undefined)
    } catch {
      // a sender that throws synchronously is dropped the same way
    }
  }

  const sendTime = () => {
    if (visibleSince !== null) {
      banked += now() - visibleSince
      visibleSince = now()
    }
    const seconds = Math.round(banked / 1000)
    if (seconds < MIN_SECONDS) return
    banked = 0
    post({ event_type: 'time_spent', payload: room ? { seconds, room_id: room } : { seconds } })
  }

  return {
    roomReached(roomId) {
      if (roomId === room) return
      sendTime() // the time so far belongs to the room being left
      room = roomId
      if (reached.has(roomId)) return
      reached.add(roomId)
      post({ event_type: 'room_reached', payload: { room_id: roomId } })
    },
    runtimeEvent(event) {
      if (event.kind === 'click' && event.objectId && isExhibit(event.objectId)) {
        post({ event_type: 'hotspot_click', payload: { object_id: event.objectId } })
      }
      const attachmentId = event.payload?.attachmentId
      if (event.kind === 'panelOpened' && typeof attachmentId === 'string') {
        const objectId = cardOwner(attachmentId)
        if (objectId) post({ event_type: 'card_opened', payload: { object_id: objectId } })
      }
    },
    visibility(visible) {
      if (visible) {
        if (visibleSince === null) visibleSince = now()
        return
      }
      if (visibleSince !== null) banked += now() - visibleSince
      visibleSince = null
      sendTime() // hidden may be the last chance: phones rarely fire pagehide
    },
    flush: sendTime,
    stop() {
      sendTime()
      stopped = true
    },
  }
}
