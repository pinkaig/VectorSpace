/**
 * @file        zoneOperations.ts
 * @project     Spatial Experience Builder
 * @author      Chloe Lau Rey En
 * @brief       Pure project operations for zones that wrap things: wrap, rename, resize,
 *              delete, and keep each zone over the middle of the things it wraps.
 * @responsibility
 *              Every function returns a new ProjectData, so the editor can pass it to
 *              commit(...) as one undo step. Floor measuring is passed in by the caller,
 *              since only the viewport knows how big a model really is.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */

import {
    ProjectData,
    WrapFootprint,
    ZONE_SIZES,
    ZoneDefinition,
    ZoneSize,
    domeFitAcross,
    cloneProject,
    smallestFittingSize,
    zoneRadius,
} from '@vectorspace/project'
import { ObjectOperationError, requireScene } from './objectAccess'

// what wrap/rename/resize hand back: the new project plus zone that changed
export interface ZoneOperationResult {
    project: ProjectData
    zone: ZoneDefinition
}

// true if both lists hold the same ids, in any order
const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  const wanted = new Set(b) // Set makes each lookup quick and ignores repeats
  return a.length === wanted.size && a.every((id) => wanted.has(id)) // same count and every id matches
}

// the zone that already wraps exactly these things (any order), if there is one
export const findZoneWrapping = (project: ProjectData, sceneId: string, objectIds: readonly string[]): ZoneDefinition | undefined =>
  (requireScene(project, sceneId).zones ?? []).find((zone) => zone.objectIds !== undefined && sameSet(zone.objectIds, objectIds)) // free zones never count as duplicates

// "Zone N" with the lowest N not already used in this room
export const nextZoneName = (zones: readonly ZoneDefinition[]): string => {
  const taken = new Set(zones.map((zone) => zone.name)) // names already in this room
  let n = 1
  while (taken.has(`Zone ${n}`)) n += 1 // skip numbers in use, so a deleted Zone 1 gets reused
  return `Zone ${n}`
}

// finds a zone by id, or throws so the editor can show an error instead of saving nonsense
const requireZone = (project: ProjectData, sceneId: string, zoneId: string): ZoneDefinition => {
  const zone = requireScene(project, sceneId).zones?.find((item) => item.id === zoneId)
  if (!zone) throw new ObjectOperationError(`Zone "${zoneId}" was not found`)
  return zone
}

export interface WrapZoneInput {
  sceneId: string // the room the things are in
  zoneId: string // new id, made by the caller like object ids are
  objectIds: string[] // the selected things, plus every thing inside the picked zones
  zoneIds?: string[] // picked zones that go inside the new one
  footprint: WrapFootprint // measured by the viewport with wrapFootprint
}

// a new zone around these things, at the smallest size that fits them all
export const wrapZone = (project: ProjectData, input: WrapZoneInput): ZoneOperationResult => {
  const objectIds = [...new Set(input.objectIds)] // drop repeats in case a thing was picked twice
  if (objectIds.length === 0) throw new ObjectOperationError('Pick something to wrap first')
  if (findZoneWrapping(project, input.sceneId, objectIds)) throw new ObjectOperationError('Those things already have a zone') // the editor checks this first and shows the toast
  const next = cloneProject(project) // never change the old project, so undo still has it
  const scene = requireScene(next, input.sceneId)
  const known = new Set(scene.objects.map((object) => object.id)) // ids of things in this room
  const missing = objectIds.find((id) => !known.has(id)) // any id that isn't in this room
  if (missing) throw new ObjectOperationError(`Object "${missing}" was not found`)
  const zoneIds = [...new Set(input.zoneIds ?? [])]
  const missingZone = zoneIds.find((id) => !(scene.zones ?? []).some((zone) => zone.id === id))
  if (missingZone) throw new ObjectOperationError(`Zone "${missingZone}" was not found`)
  const size = smallestFittingSize(domeFitAcross(input.footprint)) // the smallest round dome that covers them all, sides and top
  const zone: ZoneDefinition = {
    id: input.zoneId,
    name: nextZoneName(scene.zones ?? []),
    objectIds,
    size,
    shape: { kind: 'sphere', radius: zoneRadius(size) }, // kept so the Play runtime still reads a sphere
    position: input.footprint.centre, // sits over the middle of the things, on the floor
    ...(zoneIds.length > 0 ? { zoneIds } : {}), // the picked zones now sit inside this one
  }
  // a picked zone that was inside a bigger zone: the new zone takes its place there, so each zone has one zone around it
  for (const other of scene.zones ?? []) {
    if (!other.zoneIds?.some((id) => zoneIds.includes(id))) continue
    other.zoneIds = [...new Set([...other.zoneIds.filter((id) => !zoneIds.includes(id)), zone.id])]
  }
  // every zone around the new one now also wraps its things
  const around = (zoneId: string) => (scene.zones ?? []).filter((other) => other.zoneIds?.includes(zoneId))
  const waiting = around(zone.id)
  while (waiting.length > 0) {
    const outer = waiting.pop() as ZoneDefinition
    outer.objectIds = [...new Set([...(outer.objectIds ?? []), ...objectIds])]
    waiting.push(...around(outer.id))
  }
  scene.zones = [...(scene.zones ?? []), zone] // add to the end so it lists last
  return { project: next, zone }
}

// one more thing in a zone that already wraps things (dragged onto it in Things in this room).
// The zone grows if it no longer covers them all, never shrinks, and moves over their middle.
export const addToZone = (project: ProjectData, sceneId: string, zoneId: string, objectId: string, footprint: WrapFootprint): ZoneOperationResult => {
  const next = cloneProject(project)
  const zone = requireZone(next, sceneId, zoneId)
  if (!zone.objectIds) throw new ObjectOperationError(`Zone "${zoneId}" does not wrap things`) // a free zone stays free
  if (!requireScene(next, sceneId).objects.some((object) => object.id === objectId)) throw new ObjectOperationError(`Object "${objectId}" was not found`)
  if (zone.objectIds.includes(objectId)) return { project, zone } // already in it: nothing to do
  zone.objectIds = [...zone.objectIds, objectId]
  const fits = smallestFittingSize(domeFitAcross(footprint)) // the size the things now need
  const order = (size: ZoneSize) => ZONE_SIZES.findIndex((item) => item.id === size)
  if (!zone.size || order(fits) > order(zone.size)) {
    zone.size = fits
    zone.shape = { kind: 'sphere', radius: zoneRadius(fits) }
  }
  zone.position = footprint.centre
  return { project: next, zone }
}

// a thing dragged out of its zone. The last thing can't leave an unlocked zone: a zone wrapping
// nothing is not a valid save (delete the zone instead).
export const takeOutOfZone = (project: ProjectData, sceneId: string, zoneId: string, objectId: string): ZoneOperationResult => {
  const next = cloneProject(project)
  const zone = requireZone(next, sceneId, zoneId)
  if (!zone.objectIds?.includes(objectId)) return { project, zone } // not in it: nothing to do
  if (zone.objectIds.length === 1 && !zone.locked) throw new ObjectOperationError(`"${zone.name}" needs at least one thing in it`)
  zone.objectIds = zone.objectIds.filter((id) => id !== objectId) // its position follows what is left (followWrappedObjects)
  return { project: next, zone }
}

// new name for a zone; empty names are refused so the panel keeps the old one
export const renameZone = (project: ProjectData, sceneId: string, zoneId: string, name: string): ZoneOperationResult => {
  const trimmed = name.trim() // "  " counts as empty
  if (!trimmed) throw new ObjectOperationError('A zone needs a name')
  const next = cloneProject(project)
  const zone = requireZone(next, sceneId, zoneId)
  zone.name = trimmed
  return { project: next, zone }
}

// sets Small / Medium / Big / Extra big; the panel decides which steps are allowed
export const resizeZone = (project: ProjectData, sceneId: string, zoneId: string, size: ZoneSize): ZoneOperationResult => {
  const next = cloneProject(project)
  const zone = requireZone(next, sceneId, zoneId)
  zone.size = size
  zone.shape = { kind: 'sphere', radius: zoneRadius(size) } // keeps the runtime's sphere in step with the size
  return { project: next, zone }
}

// takes these zones out of the room; a zone that held one of them now holds that zone's inner zones instead
// (shared by deleting a zone and deleting the last thing in a zone, so no zone is left listing a zone that's gone)
export const dropZones = (scene: { zones?: ZoneDefinition[] }, gone: ReadonlySet<string>): void => {
  const removed = (scene.zones ?? []).filter((zone) => gone.has(zone.id))
  const handedUp = (id: string): string[] => { // a removed zone's inner zones, or theirs if those went too
    const zone = removed.find((item) => item.id === id)
    return zone ? (zone.zoneIds ?? []).flatMap((inner) => (gone.has(inner) ? handedUp(inner) : [inner])) : []
  }
  scene.zones = (scene.zones ?? []).filter((zone) => !gone.has(zone.id)) // keep every other zone
  for (const zone of scene.zones) {
    if (!zone.zoneIds?.some((id) => gone.has(id))) continue
    const zoneIds = [...new Set(zone.zoneIds.flatMap((id) => (gone.has(id) ? handedUp(id) : [id])))]
    if (zoneIds.length > 0) zone.zoneIds = zoneIds
    else delete zone.zoneIds
  }
}

// deletes the zone and any reactions that point at it, so the save still validates
export const removeZone = (project: ProjectData, sceneId: string, zoneId: string): ProjectData => {
  const next = cloneProject(project)
  const scene = requireScene(next, sceneId)
  requireZone(next, sceneId, zoneId) // throws if it's already gone
  dropZones(scene, new Set([zoneId]))
  if (Array.isArray(next.rules)) next.rules = next.rules.filter((rule) => rule.zoneId !== zoneId) // drop reactions aimed at this zone
  return next
}

// moves every wrapping zone over the middle of its things, and grows it to the next size up when its things no longer fit
// (never shrinks it, so a size the student picked stays); returns the same project when nothing changed
export const followWrappedObjects = (
  project: ProjectData,
  sceneId: string,
  footprintOf: (objectIds: readonly string[]) => WrapFootprint | null, // the viewport measures the things for us
): ProjectData => {
  project = dropStrays(project, sceneId, footprintOf) // first, anything dragged too far for even Extra big leaves its zone
  const scene = requireScene(project, sceneId)
  const sizeOrder = (size: ZoneSize) => ZONE_SIZES.findIndex((item) => item.id === size)
  const changes = new Map<string, { centre: [number, number, number]; size?: ZoneSize }>() // zone id → where it goes, and its new size if it grew
  for (const zone of scene.zones ?? []) {
    if (!zone.objectIds) continue // free zones don't follow anything
    const footprint = footprintOf(zone.objectIds)
    if (!footprint) continue
    const moved = footprint.centre.some((value, axis) => Math.abs(value - zone.position[axis]) > 1e-4) // only count real moves, not float noise
    const needed = smallestFittingSize(domeFitAcross(footprint))
    const grows = zone.size !== undefined && sizeOrder(needed) > sizeOrder(zone.size) // its things spread out past its edge
    if (moved || grows) changes.set(zone.id, { centre: footprint.centre, size: grows ? needed : undefined })
  }
  if (changes.size === 0) return project // same reference tells the editor nothing changed
  const next = cloneProject(project)
  for (const zone of requireScene(next, sceneId).zones ?? []) {
    const change = changes.get(zone.id)
    if (!change) continue
    zone.position = change.centre
    if (change.size) {
      zone.size = change.size
      zone.shape = { kind: 'sphere', radius: zoneRadius(change.size) } // keeps the runtime's sphere in step with the size
    }
  }
  return next
}

// how far apart a zone's things may be: the biggest size's width
const BIGGEST_ACROSS = ZONE_SIZES[ZONE_SIZES.length - 1].across

// when a zone's things are spread wider than even Extra big, the one (or the inner zone) furthest out leaves it,
// innermost zones first; an inner zone that leaves moves up into the zone around this one. Same project back when nothing left.
export const dropStrays = (
  project: ProjectData,
  sceneId: string,
  footprintOf: (objectIds: readonly string[]) => WrapFootprint | null,
): ProjectData => {
  const tooWide = (ids: readonly string[]) => (footprintOf(ids)?.across ?? 0) > BIGGEST_ACROSS
  if (!(requireScene(project, sceneId).zones ?? []).some((zone) => zone.objectIds && zone.objectIds.length > 1 && tooWide(zone.objectIds))) return project
  const next = cloneProject(project)
  const zones = requireScene(next, sceneId).zones ?? []
  const byId = new Map(zones.map((zone) => [zone.id, zone]))
  const ordered = [...zones].sort((a, b) => (a.objectIds?.length ?? 0) - (b.objectIds?.length ?? 0)) // smallest (innermost) first
  for (const zone of ordered) {
    while (zone.objectIds && zone.objectIds.length > 1 && tooWide(zone.objectIds)) {
      // what's directly inside: each inner zone as one group, and each thing not in an inner zone
      const inner = (zone.zoneIds ?? []).flatMap((id) => byId.get(id) ?? [])
      const inInner = new Set(inner.flatMap((item) => item.objectIds ?? []))
      const groups = [
        ...inner.map((item) => ({ zoneId: item.id as string | undefined, ids: item.objectIds ?? [] })),
        ...zone.objectIds.filter((id) => !inInner.has(id)).map((id) => ({ zoneId: undefined as string | undefined, ids: [id] })),
      ]
      // the group whose leaving lets the rest sit closest together; on a tie, the one furthest from where the zone was (the one just dragged)
      const [zoneX, , zoneZ] = zone.position // still where it was before this move
      const awayFromZone = (ids: readonly string[]) => {
        const centre = footprintOf(ids)?.centre
        return centre ? Math.hypot(centre[0] - zoneX, centre[2] - zoneZ) : 0
      }
      let leaving: (typeof groups)[number] | undefined
      let best = Infinity
      let bestAway = -1
      for (const group of groups) {
        const rest = zone.objectIds.filter((id) => !group.ids.includes(id))
        const across = rest.length > 0 ? footprintOf(rest)?.across ?? Infinity : Infinity
        const away = awayFromZone(group.ids)
        if (across < best - 1e-3 || (Math.abs(across - best) <= 1e-3 && away > bestAway)) { best = across; bestAway = away; leaving = group }
      }
      if (!leaving) break
      const gone = leaving
      zone.objectIds = zone.objectIds.filter((id) => !gone.ids.includes(id))
      if (gone.zoneId) {
        zone.zoneIds = (zone.zoneIds ?? []).filter((id) => id !== gone.zoneId)
        if (zone.zoneIds.length === 0) delete zone.zoneIds
        const outer = zones.find((item) => item.zoneIds?.includes(zone.id)) // the zone around this one takes it in, if there is one
        if (outer) outer.zoneIds = [...new Set([...(outer.zoneIds ?? []), gone.zoneId])]
      }
    }
  }
  return next
}