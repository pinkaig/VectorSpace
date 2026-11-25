/**
 * @file       hotspotSwitches.ts
 * @project    VectorSpace
 * @author     Sherman Goh Wee Hao
 * @brief      Turns Play's hotspots off and on, by reason, so several features can each hide
 *             a hotspot without undoing one another.
 *
 * @responsibility
 * A hotspot is hidden while at least one reason hides it. Each feature uses its own reason
 * ('try-it', 'tutorial', 'rule', …): showing with 'tutorial' only takes back what 'tutorial'
 * hid, so a hotspot Try it hid stays hidden. ALL_HOTSPOTS stands for every hotspot in the room.
 * Pure data, no three.js: playHotspots.ts reads it every frame.
 * registerHotspotActions adds the rule actions "hideHotspot" and "showHotspot".
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import type { ActionRegistry } from '../../packages/interaction/src/index'

/** Pass instead of an object id to hide or show every hotspot. */
export const ALL_HOTSPOTS = '*'

export interface HotspotSwitches {
  /** Hides this thing's hotspot (or every one, with ALL_HOTSPOTS) for this reason. */
  hide(objectId: string, reason: string): void
  /** Takes back what this reason hid on this thing (or on every one). Other reasons still hold. */
  show(objectId: string, reason: string): void
  /** Takes back everything this reason hid, on every thing. */
  clearReason(reason: string): void
  /** True while any reason hides this thing's hotspot. */
  isHidden(objectId: string): boolean
  /** The reasons hiding this thing's hotspot, including ones that hide every hotspot. */
  reasonsFor(objectId: string): string[]
  /** Called after every change; returns the unsubscribe. */
  subscribe(listener: () => void): () => void
  /** Forgets every reason, without telling listeners (the viewport is going away). */
  reset(): void
}

export const createHotspotSwitches = (): HotspotSwitches => {
  // object id (or ALL_HOTSPOTS) -> the reasons hiding it
  const hiddenBy = new Map<string, Set<string>>()
  const listeners = new Set<() => void>()
  const changed = () => listeners.forEach((listener) => listener())

  return {
    hide(objectId, reason) {
      const reasons = hiddenBy.get(objectId) ?? new Set<string>()
      if (reasons.has(reason)) return
      reasons.add(reason)
      hiddenBy.set(objectId, reasons)
      changed()
    },
    show(objectId, reason) {
      const reasons = hiddenBy.get(objectId)
      if (!reasons?.delete(reason)) return
      if (reasons.size === 0) hiddenBy.delete(objectId)
      changed()
    },
    clearReason(reason) {
      let any = false
      for (const [objectId, reasons] of hiddenBy) {
        if (!reasons.delete(reason)) continue
        any = true
        if (reasons.size === 0) hiddenBy.delete(objectId)
      }
      if (any) changed()
    },
    isHidden(objectId) {
      return hiddenBy.has(objectId) || hiddenBy.has(ALL_HOTSPOTS)
    },
    reasonsFor(objectId) {
      return [...new Set([...(hiddenBy.get(ALL_HOTSPOTS) ?? []), ...(hiddenBy.get(objectId) ?? [])])]
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    reset() {
      hiddenBy.clear()
    },
  }
}

/** The reason rules hide hotspots under: a rule's "show" takes back any rule's "hide". */
export const RULE_REASON = 'rule'

/**
 * WHEN→DO actions: { kind: 'hideHotspot' | 'showHotspot', params: { objectId } }, where
 * objectId names a thing, or is ALL_HOTSPOTS for every hotspot. A hide lasts until a
 * showHotspot, or until the run restarts or Play stops (it is registered as an effect).
 */
export const registerHotspotActions = (registry: ActionRegistry, switches: HotspotSwitches): void => {
  const target = (params: Record<string, unknown> | undefined) =>
    typeof params?.objectId === 'string' && params.objectId !== '' ? params.objectId : undefined

  registry.register('hideHotspot', (action, ctx) => {
    const objectId = target(action.params)
    if (!objectId) {
      console.warn("[hotspots] hideHotspot needs params.objectId (a thing's id, or '*' for all)", action)
      return ctx.state
    }
    switches.hide(objectId, RULE_REASON)
    ctx.effects.add(() => switches.show(objectId, RULE_REASON))
    return ctx.state
  })

  registry.register('showHotspot', (action, ctx) => {
    const objectId = target(action.params)
    if (!objectId) {
      console.warn("[hotspots] showHotspot needs params.objectId (a thing's id, or '*' for all)", action)
      return ctx.state
    }
    switches.show(objectId, RULE_REASON)
    return ctx.state
  })
}
