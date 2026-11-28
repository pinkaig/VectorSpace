/**
 * @file        visitorId.ts
 * @project     VectorSpace
 * @author      Sherman Goh Wee Hao
 * @brief       The random id this browser keeps so the teacher's Results can tell signed-out visitors
 *              apart: sent on GET /visit/{slug} (?visitor=), which counts one visit per visitor until
 *              30 minutes pass with nothing from them (apps/api/app/routers/visit.py).
 *
 *              Made once, on the first visit, and kept in localStorage: the same device keeps it, a
 *              private window or cleared storage gets a new one (a new visitor), and a classroom on one
 *              school network is still one visitor per device. It is a meaningless random string, not
 *              an IP address or anything about the person. Storage that is blocked or throws gives
 *              null: the visit still opens, only counted the old way.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */

export const VISITOR_ID_KEY = 'vectorspace-visitor-id'
const SHAPE = /^[A-Za-z0-9-]{16,64}$/ // what the API accepts (routers/visit.py VISITOR_KEY)

/** This browser's visitor id, made and kept on first use; null when storage is unavailable. */
export function visitorId(storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage): string | null {
  try {
    if (!storage) return null
    const kept = storage.getItem(VISITOR_ID_KEY)
    if (kept && SHAPE.test(kept)) return kept
    const made = crypto.randomUUID()
    storage.setItem(VISITOR_ID_KEY, made)
    return storage.getItem(VISITOR_ID_KEY) === made ? made : null // a store that drops writes can't keep it
  } catch {
    return null
  }
}
