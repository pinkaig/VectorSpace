/**
 * @file        useVisitTracker.ts
 * @project     VectorSpace
 * @author      Sherman Goh Wee Hao
 * @brief       The visitor's page side of assignment analytics: one tracker per visit, sending through
 *              the API, timed by the tab's visibility. Hand the result to RuntimeView's tracker prop.
 *
 *              No session id (the owner looking at their own museum, or an older API) = no tracker,
 *              so nothing is counted. An exhibit is an object with a fact card or video (the built-in
 *              click shows it) or a click reaction: the prototype's "Clicks on each exhibit's fact
 *              card or reaction".
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */

import { useEffect, useMemo } from 'react'
import type { GetToken } from '../api/client'
import { recordVisitorEvent } from '../api/projects'
import type { ProjectData } from '../project/model'
import { clickPanelFor, videoPopup } from '../runtime/builtInInteractions'
import { createVisitTracker, type VisitTracker } from './visitTracker'

const BACKSTOP_MS = 60_000 // send the time every minute too, in case the page never says it is closing

/** Object ids a click on counts as an exhibit click, across every room. */
export function exhibitIds(project: ProjectData): Set<string> {
  const ids = new Set<string>()
  for (const scene of project.scenes) {
    for (const object of scene.objects) if (clickPanelFor(object)) ids.add(object.id)
  }
  for (const rule of project.rules ?? []) {
    if (rule.objectId && rule.triggers.includes('click')) ids.add(rule.objectId)
  }
  return ids
}

/**
 * Card or video pop-up attachment id -> the object it is on, across every room. The ids are the
 * ones the text system opens panels under: a fact card's own id, and "video:<id>" for a video
 * shown on its own (builtInInteractions.videoPopup).
 */
export function cardOwners(project: ProjectData): Map<string, string> {
  const owners = new Map<string, string>()
  for (const scene of project.scenes) {
    for (const object of scene.objects) {
      for (const item of object.attachments ?? []) {
        if (item.kind === 'text' && item.presentation.mode === 'card') owners.set(item.id, object.id)
        if (item.kind === 'video') owners.set(videoPopup(object, item).id, object.id)
      }
    }
  }
  return owners
}

export function useVisitTracker(getToken: GetToken, sessionId: string | null, project: ProjectData | null): VisitTracker | undefined {
  const tracker = useMemo(() => {
    if (!sessionId || !project) return undefined
    const exhibits = exhibitIds(project)
    const cards = cardOwners(project)
    return createVisitTracker({
      send: (event) => recordVisitorEvent(getToken, sessionId, event),
      now: Date.now, // called later, by the tracker, never during render
      isExhibit: (id) => exhibits.has(id),
      cardOwner: (attachmentId) => cards.get(attachmentId),
    })
  }, [getToken, sessionId, project])

  useEffect(() => {
    if (!tracker) return
    const onVisibility = () => tracker.visibility(document.visibilityState === 'visible')
    const onHide = () => tracker.flush()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onHide)
    const backstop = window.setInterval(() => tracker.flush(), BACKSTOP_MS)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onHide)
      window.clearInterval(backstop)
      tracker.stop() // leaving the page inside the app (a link, Back) sends the last time
    }
  }, [tracker])

  return tracker
}
