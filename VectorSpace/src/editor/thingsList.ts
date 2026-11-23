/**
 * @file        thingsList.ts
 * @brief       The rows of "Things in this room" (V3.07), and the padlock on each row.
 *
 * @responsibility
 * Puts a room's things and zones into one list: a zone takes the place of the first thing it
 * wraps, with everything it wraps nested under it; things nested under a parent stay nested.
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

export type ThingsRow =
  | { kind: 'object'; object: SceneObject; depth: number; zoneId?: string }
  | { kind: 'zone'; zone: ZoneDefinition; depth: 0; count: number; open: boolean }

/**
 * @param collapsedZoneIds zones folded shut: their row shows, the things inside don't
 */
export const buildThingsList = (
  objects: readonly SceneObject[],
  zones: readonly ZoneDefinition[],
  collapsedZoneIds: ReadonlySet<string> = new Set(),
): ThingsRow[] => {
  const tree = buildSceneTree(objects)
  // each top-level thing with the things nested under it, in list order
  const groups: { root: SceneObject; rows: typeof tree }[] = []
  for (const row of tree) {
    if (row.depth === 0) groups.push({ root: row.object, rows: [row] })
    else groups[groups.length - 1]?.rows.push(row)
  }
  // which zone a top-level thing sits in (the first zone that wraps it)
  const zoneOf = new Map<string, ZoneDefinition>()
  for (const zone of zones) for (const id of zone.objectIds ?? []) if (!zoneOf.has(id)) zoneOf.set(id, zone)

  const rows: ThingsRow[] = []
  const shown = new Set<string>()
  for (const group of groups) {
    const zone = zoneOf.get(group.root.id)
    if (!zone) {
      rows.push(...group.rows.map((row) => ({ kind: 'object' as const, object: row.object, depth: row.depth })))
      continue
    }
    if (shown.has(zone.id)) continue // already listed under its zone
    shown.add(zone.id)
    const open = !collapsedZoneIds.has(zone.id)
    rows.push({ kind: 'zone', zone, depth: 0, count: zone.objectIds?.length ?? 0, open })
    if (!open) continue
    for (const member of groups) {
      if (zoneOf.get(member.root.id)?.id !== zone.id) continue
      rows.push(...member.rows.map((row) => ({ kind: 'object' as const, object: row.object, depth: row.depth + 1, zoneId: zone.id })))
    }
  }
  // zones with nothing listed in them
  for (const zone of zones) {
    if (shown.has(zone.id)) continue
    rows.push({ kind: 'zone', zone, depth: 0, count: zone.objectIds?.length ?? 0, open: !collapsedZoneIds.has(zone.id) })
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

/** The zone a thing is in (the first one that wraps it), if any. */
export const zoneWrapping = (zones: readonly ZoneDefinition[], objectId: string): ZoneDefinition | undefined =>
  zones.find((zone) => zone.objectIds?.includes(objectId))

/**
 * Dragging a thing into a zone, out of one, or from one zone to another. Null when that is fine,
 * otherwise a short reason to show while dragging. `isLocked` says whether a zone is locked for
 * the person dragging (the teacher's lock, or its row padlock).
 */
export const zoneChangeBlocked = (
  zones: readonly ZoneDefinition[],
  movedId: string,
  newZoneId: string | null,
  isLocked: (zone: ZoneDefinition) => boolean,
): string | null => {
  const old = zoneWrapping(zones, movedId)
  if ((old?.id ?? null) === newZoneId) return null // staying where it is
  if (old && isLocked(old)) return `${old.name} is locked`
  if (old && old.objectIds?.length === 1 && !old.locked) return `${old.name} needs at least one thing in it. Delete the zone instead.`
  if (newZoneId === null) return null
  const target = zones.find((zone) => zone.id === newZoneId)
  if (!target?.objectIds) return 'That zone doesn\'t hold things'
  if (isLocked(target)) return `${target.name} is locked`
  return null
}
