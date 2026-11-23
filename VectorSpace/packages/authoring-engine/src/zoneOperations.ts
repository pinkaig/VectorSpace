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
  objectIds: string[] // the selected things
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
  const size = smallestFittingSize(domeFitAcross(input.footprint)) // the smallest round dome that covers them all, sides and top
  const zone: ZoneDefinition = {
    id: input.zoneId,
    name: nextZoneName(scene.zones ?? []),
    objectIds,
    size,
    shape: { kind: 'sphere', radius: zoneRadius(size) }, // kept so the Play runtime still reads a sphere
    position: input.footprint.centre, // sits over the middle of the things, on the floor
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

// deletes the zone and any reactions that point at it, so the save still validates
export const removeZone = (project: ProjectData, sceneId: string, zoneId: string): ProjectData => {
  const next = cloneProject(project)
  const scene = requireScene(next, sceneId)
  requireZone(next, sceneId, zoneId) // throws if it's already gone
  scene.zones = (scene.zones ?? []).filter((zone) => zone.id !== zoneId) // keep every other zone
  if (Array.isArray(next.rules)) next.rules = next.rules.filter((rule) => rule.zoneId !== zoneId) // drop reactions aimed at this zone
  return next
}

// moves every wrapping zone over the middle of its things; returns the same project when nothing moved
export const followWrappedObjects = (
  project: ProjectData,
  sceneId: string,
  footprintOf: (objectIds: readonly string[]) => WrapFootprint | null, // the viewport measures the things for us
): ProjectData => {
  const scene = requireScene(project, sceneId)
  const moves = new Map<string, [number, number, number]>() // zone id → new centre
  for (const zone of scene.zones ?? []) {
    if (!zone.objectIds) continue // free zones don't follow anything
    const footprint = footprintOf(zone.objectIds)
    if (footprint && footprint.centre.some((value, axis) => Math.abs(value - zone.position[axis]) > 1e-4)) moves.set(zone.id, footprint.centre) // only count real moves, not float noise
  }
  if (moves.size === 0) return project // same reference tells the editor nothing changed
  const next = cloneProject(project)
  for (const zone of requireScene(next, sceneId).zones ?? []) {
    const centre = moves.get(zone.id)
    if (centre) zone.position = centre
  }
  return next
}