/**
 * @file        thingsList.ts
 * @brief       The rows of "Things in this room" (V3.07), and the padlock on each row.
 *
 * @responsibility
 * Puts a room's things and zones into one list: a zone takes the place of the first thing it
 * wraps, with the zones inside it and the things it wraps nested under it (like folders inside
 * folders); things nested under a parent stay nested.
 * Zones that wrap nothing that is listed (free zones, a teacher's empty zone) go at the end.
 * Also flips the row padlock (`ownLock`) on a thing or a zone.
 *
 * @boundary
 * No React, no mutation. Uses buildSceneTree for the thing order so the list never disagrees
 * with the parent/child order used elsewhere.
 */
import type { ProjectData, SceneObject, ZoneDefinition } from '../project/model'
import { wouldCreateCycle } from '@vectorspace/authoring-engine'
import { buildSceneTree } from './sceneTree'
import { flipFlag, mapObjects } from './teacherTools'

/**
 * One piece of a zone's rounded bracket on one row, at the indent step of that zone's row:
 * 'start' on the zone's own row (curves in from the right), 'mid' down past what it holds,
 * 'end' on its last row (curves back out).
 */
export type ZoneLine = { step: number; edge: 'start' | 'mid' | 'end' }

/**
 * One row of the list. `depth`: how far in it is drawn (zones and parents both indent it).
 * `zoneLines`: a piece of bracket for each zone it is listed inside (and its own, on a zone's row).
 */
export type ThingsRow =
  | { kind: 'object'; object: SceneObject; depth: number; zoneId?: string; zoneLines: ZoneLine[] }
  | { kind: 'zone'; zone: ZoneDefinition; depth: number; count: number; open: boolean; zoneLines: ZoneLine[] }

const mids = (steps: readonly number[]): ZoneLine[] => steps.map((step) => ({ step, edge: 'mid' }))

/**
 * How a room's zones sit in each other and what each one holds, worked out from what the zones
 * wrap rather than only from `zoneIds`:
 * - a zone holds the things it wraps and every thing under them (children move with their parent);
 * - a zone sits inside the zone it was put in (`zoneIds`), or else inside the smallest zone that
 *   holds everything it holds and more (a zone made around things already in a zone);
 * - a thing is in the smallest zone that holds it.
 * So the list and the zone panel show a zone inside a zone however it was made.
 */
export const zoneNesting = (objects: readonly SceneObject[], zones: readonly ZoneDefinition[]) => {
  const children = new Map<string, string[]>()
  for (const object of objects) {
    if (object.parentId === undefined) continue
    const list = children.get(object.parentId)
    if (list) list.push(object.id)
    else children.set(object.parentId, [object.id])
  }
  const holds = new Map<string, Set<string>>()
  for (const zone of zones) {
    const held = new Set<string>()
    const add = (id: string) => {
      if (held.has(id)) return // guards against a parent loop in a broken save
      held.add(id)
      for (const child of children.get(id) ?? []) add(child)
    }
    for (const id of zone.objectIds ?? []) if (objects.some((object) => object.id === id)) add(id)
    holds.set(zone.id, held)
  }
  const heldBy = (zone: ZoneDefinition) => holds.get(zone.id) ?? new Set<string>()
  const smallestFirst = (list: ZoneDefinition[]) => list.sort((a, b) => heldBy(a).size - heldBy(b).size)

  const outer = new Map<string, ZoneDefinition>()
  for (const zone of zones) {
    const put = zones.find((other) => other !== zone && other.zoneIds?.includes(zone.id))
    if (put) { outer.set(zone.id, put); continue }
    const mine = heldBy(zone)
    if (mine.size === 0) continue // a free zone wraps nothing: it sits on its own
    const around = smallestFirst(zones.filter((other) => {
      const theirs = heldBy(other)
      return other !== zone && theirs.size > mine.size && [...mine].every((id) => theirs.has(id))
    }))[0]
    if (around) outer.set(zone.id, around)
  }
  const chain = (zoneId: string | null): ZoneDefinition[] => {
    const list: ZoneDefinition[] = []
    let zone = zoneId === null ? undefined : zones.find((item) => item.id === zoneId)
    while (zone && !list.includes(zone)) { // the includes guards against a loop in a broken save
      list.push(zone)
      zone = outer.get(zone.id)
    }
    return list
  }
  return {
    /** the things a zone holds, its own and the ones under them */
    holds: (zone: ZoneDefinition) => heldBy(zone),
    /** the zone a zone sits inside, if any */
    outerOf: (zoneId: string) => outer.get(zoneId),
    /** the zones sitting directly inside a zone, in the room's zone order */
    innerOf: (zoneId: string) => zones.filter((zone) => outer.get(zone.id)?.id === zoneId),
    /** the smallest zone a thing is in, if any */
    zoneOf: (objectId: string) => smallestFirst(zones.filter((zone) => heldBy(zone).has(objectId)))[0],
    /** a zone and every zone around it, innermost first; empty for null (no zone) */
    chain,
  }
}

/** The zone a thing is listed under: the smallest zone that holds it (see zoneNesting). */
export const zoneWrapping = (objects: readonly SceneObject[], zones: readonly ZoneDefinition[], objectId: string): ZoneDefinition | undefined =>
  zoneNesting(objects, zones).zoneOf(objectId)

/**
 * Moving a thing from its zone to `newZoneId` (null = no zone): the zones it has to leave and
 * the zones it has to join. Moving from an inner zone to the zone around it only leaves the
 * inner one; moving into an inner zone also joins every zone around it.
 */
export const zoneMoves = (objects: readonly SceneObject[], zones: readonly ZoneDefinition[], movedId: string, newZoneId: string | null) => {
  const nesting = zoneNesting(objects, zones)
  const from = nesting.chain(nesting.zoneOf(movedId)?.id ?? null)
  const to = nesting.chain(newZoneId)
  return {
    leave: from.filter((zone) => !to.includes(zone)),
    join: to.filter((zone) => !from.includes(zone)).reverse(), // outermost first, so each zone grows before the one inside it
  }
}

/**
 * The list, walked in tree order (buildSceneTree). Wherever the walk meets a thing in a zone it
 * is not already listing, that zone's row goes there, with what the zone holds under it, one step
 * further in. So a zone around a thing that sits under another thing (or inside another zone) is
 * drawn inside it, like a folder inside a folder.
 *
 * @param collapsedZoneIds zones folded shut: their row shows, the zones and things inside don't
 */
export const buildThingsList = (
  objects: readonly SceneObject[],
  zones: readonly ZoneDefinition[],
  collapsedZoneIds: ReadonlySet<string> = new Set(),
): ThingsRow[] => {
  const order = buildSceneTree(objects).map((row) => row.object) // depth-first
  const byId = new Map(order.map((object) => [object.id, object]))
  const children = new Map<string, SceneObject[]>()
  for (const object of order) {
    if (object.parentId === undefined) continue
    const list = children.get(object.parentId)
    if (list) list.push(object)
    else children.set(object.parentId, [object])
  }
  const nesting = zoneNesting(objects, zones)
  const own = new Map(order.map((object) => [object.id, nesting.zoneOf(object.id)]))
  const chainOf = (object: SceneObject) => nesting.chain(own.get(object.id)?.id ?? null)
  const inZone = (object: SceneObject, zone: ZoneDefinition) => nesting.holds(zone).has(object.id)
  const hidden = (object: SceneObject) => chainOf(object).some((zone) => collapsedZoneIds.has(zone.id))

  const rows: ThingsRow[] = []
  const shown = new Set<string>() // zones listed
  const listed = new Set<string>() // things listed
  const foldedAway = new Set<string>() // things under a folded zone's things (and any zone around them stays hidden too)
  const foldAway = (object: SceneObject) => {
    foldedAway.add(object.id)
    for (const child of children.get(object.id) ?? []) foldAway(child)
  }
  const keptOut = (zone: ZoneDefinition) => (zone.objectIds ?? []).some((id) => foldedAway.has(id))

  // a thing and the things under it, while listing `context` (null = no zone)
  const pushThing = (object: SceneObject, depth: number, context: ZoneDefinition | null, lines: readonly number[]) => {
    if (listed.has(object.id)) return
    const zone = own.get(object.id)
    if (zone && zone !== context) {
      // its zone (and any zone around that one, up to the one being listed) opens here
      const chain = nesting.chain(zone.id)
      const stop = context ? chain.indexOf(context) : -1
      const outward = stop >= 0 ? chain.slice(0, stop) : chain
      const top = outward[outward.length - 1] ?? zone
      if (!shown.has(top.id)) {
        pushZone(top, depth, lines)
        return
      }
      if (hidden(object)) return // inside a folded zone
    }
    listed.add(object.id)
    rows.push({ kind: 'object', object, depth, zoneId: zone?.id, zoneLines: mids(lines) })
    for (const child of children.get(object.id) ?? []) pushThing(child, depth + 1, context, lines)
  }

  // a zone's row, then (unless folded) what it holds, one step further in
  const pushZone = (zone: ZoneDefinition, depth: number, lines: readonly number[]) => {
    if (shown.has(zone.id)) return
    shown.add(zone.id)
    const innerZones = nesting.innerOf(zone.id)
    // its "top" things: in it, but not under a parent that is also in it (those come with their parent)
    const tops = order.filter((object) => {
      if (!inZone(object, zone)) return false
      const parent = object.parentId === undefined ? undefined : byId.get(object.parentId)
      return !parent || !inZone(parent, zone)
    })
    const open = !collapsedZoneIds.has(zone.id)
    // what is directly inside it, as in the prototype; a zone that wraps nothing listed counts what it wraps
    const count = innerZones.length + tops.filter((object) => own.get(object.id) === zone).length || (zone.objectIds?.length ?? 0)
    const at = rows.length
    rows.push({ kind: 'zone', zone, depth, count, open, zoneLines: mids(lines) })
    if (!open) {
      markShown(innerZones)
      for (const object of tops) foldAway(object)
      return
    }
    const inside = [...lines, depth] // its own line runs down the column of its row
    for (const object of tops) pushThing(object, depth + 1, zone, inside)
    for (const inner of innerZones) pushZone(inner, depth + 1, inside) // inner zones not listed yet (nothing in them)
    // its bracket: from its own row down to the last row it holds (none if it holds no rows)
    const last = rows[rows.length - 1]
    if (rows.length - 1 > at && last) {
      rows[at].zoneLines.push({ step: depth, edge: 'start' })
      last.zoneLines = last.zoneLines.map((line) => (line.step === depth ? { ...line, edge: 'end' } : line))
    }
  }
  const markShown = (list: readonly ZoneDefinition[]) => {
    for (const zone of list) {
      if (shown.has(zone.id)) continue
      shown.add(zone.id)
      markShown(nesting.innerOf(zone.id))
    }
  }

  for (const object of order) if (object.parentId === undefined) pushThing(object, 0, null, [])
  // zones with nothing listed in them, then (a broken save) anything still missing
  for (const zone of zones) if (!nesting.outerOf(zone.id) && !keptOut(zone)) pushZone(zone, 0, [])
  for (const zone of zones) if (!keptOut(zone)) pushZone(zone, 0, [])
  for (const object of order) {
    if (listed.has(object.id) || hidden(object) || foldedAway.has(object.id)) continue
    listed.add(object.id)
    rows.push({ kind: 'object', object, depth: 0, zoneId: own.get(object.id)?.id, zoneLines: [] })
  }
  return rows
}

/** The padlock on a thing's row: locks it in place, or unlocks it again. */
export const toggleObjectOwnLock = (project: ProjectData, sceneId: string, objectId: string): ProjectData =>
  mapObjects(project, sceneId, (object) => (object.id === objectId ? flipFlag(object, 'ownLock') : object))

/** The padlock on a zone's row: locks it as it is, or unlocks it again. */
export const toggleZoneOwnLock = (project: ProjectData, sceneId: string, zoneId: string): ProjectData => ({
  ...project,
  scenes: project.scenes.map((scene) => scene.id !== sceneId ? scene : {
    ...scene,
    zones: (scene.zones ?? []).map((zone) => (zone.id === zoneId ? flipFlag(zone, 'ownLock') : zone)),
  }),
})

/** May `childId` be dropped onto the middle of `parentId`'s row? Not where it already is, nor into itself. */
export const canNestUnder = (objects: readonly SceneObject[], childId: string, parentId: string): boolean => {
  const child = objects.find((object) => object.id === childId)
  if (!child || child.parentId === parentId) return false
  if (!objects.some((object) => object.id === parentId)) return false
  return !wouldCreateCycle(objects, childId, parentId) // the engine's own rule: not onto itself or inside itself
}

/** Where a dragged row lands on another row: in its top edge, its bottom edge, or its middle. */
export type RowDropPlace = 'before' | 'inside' | 'after'

/**
 * Dropped between rows (the line), the dragged thing becomes a sibling of the row beside it:
 * same parent as that row (none = top level). That is how a child is dragged back out.
 * Not beside itself, and not beside anything inside itself (that parent would be inside it).
 */
export const canPlaceBeside = (objects: readonly SceneObject[], draggedId: string, rowId: string): boolean => {
  if (draggedId === rowId) return false
  const row = objects.find((object) => object.id === rowId)
  if (!row || !objects.some((object) => object.id === draggedId)) return false
  return row.parentId === undefined || !wouldCreateCycle(objects, draggedId, row.parentId)
}

/**
 * The room's things in their new order once the dragged one sits just before or after the row.
 * Only the dragged thing moves in the list; its children follow it on screen because the list is
 * drawn as a tree. Its parent is changed separately (reparentObject keeps it in place in the room).
 */
export const orderBeside = <T extends { id: string }>(objects: readonly T[], draggedId: string, rowId: string, place: 'before' | 'after'): T[] => {
  const dragged = objects.find((object) => object.id === draggedId)
  if (!dragged || draggedId === rowId) return [...objects]
  const rest = objects.filter((object) => object.id !== draggedId)
  const at = rest.findIndex((object) => object.id === rowId)
  if (at < 0) return [...objects]
  rest.splice(place === 'before' ? at : at + 1, 0, dragged)
  return rest
}

/**
 * Dragging a thing into a zone, out of one, or from one zone to another. Null when that is fine,
 * otherwise a short reason to show while dragging. `isLocked` says whether a zone is locked for
 * the person dragging (the teacher's lock, or its row padlock).
 */
export const zoneChangeBlocked = (
  objects: readonly SceneObject[],
  zones: readonly ZoneDefinition[],
  movedId: string,
  newZoneId: string | null,
  isLocked: (zone: ZoneDefinition) => boolean,
): string | null => {
  if (newZoneId !== null) {
    const target = zones.find((zone) => zone.id === newZoneId)
    if (!target?.objectIds) return 'That zone doesn\'t hold things'
  }
  const { leave, join } = zoneMoves(objects, zones, movedId, newZoneId)
  for (const old of leave) {
    if (isLocked(old)) return `${old.name} is locked`
    // only a zone that wraps this very thing (not just its parent) can be left with nothing
    if (old.objectIds?.length === 1 && old.objectIds[0] === movedId && !old.locked) return `${old.name} needs at least one thing in it. Delete the zone instead.`
  }
  for (const zone of join) {
    if (!zone.objectIds) return 'That zone doesn\'t hold things'
    if (isLocked(zone)) return `${zone.name} is locked`
  }
  return null
}
