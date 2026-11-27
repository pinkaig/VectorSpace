/**
 * @file        describeChange.ts
 * @project     Spatial Experience Builder
 * @author      Chloe Lau Rey En
 * @brief       Turns one edit into a short line for the student ("Moved Pedestal", "Turned Pedestal
 *              right 45°", "Made Zone 2") by comparing the project before and after it.
 * @responsibility
 *              Pure: reads two projects, changes nothing. The editor shows the line above the bottom
 *              bar, and keeps it as the undo step's name so Undo and Redo can say what they undid.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import type { ProjectData, SceneObject, ZoneDefinition } from '../project/model'
import { zoneSizeInfo } from '../project/model'

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
const changed = (a: readonly number[], b: readonly number[]): boolean => a.some((value, index) => Math.abs(value - b[index]) > 1e-4)

// "Pedestal", or "2 things" when several changed at once
const names = (items: readonly { name: string }[]): string => (items.length === 1 ? items[0].name : `${items.length} things`)

/**
 * What a line is about, so the editor can colour it (or hold it back) without reading its words.
 * change: an ordinary edit. saved: something kept (an info card, a video).
 * reactionPick: a reaction saving as the student picks WHEN/THEN; the panel's Done announces it once instead.
 * warn: an edit that also did something the student may not have meant (a thing left its zone, too far away).
 */
export type ChangeKind = 'change' | 'saved' | 'reactionPick' | 'warn' // warn: something the student may not have meant, e.g. a thing dragged out of its zone
// subject: for a reactionPick, the thing whose reaction it is, so history can fold a run of picks into one undo step
export interface ChangeLine { text: string; kind: ChangeKind; subject?: string }
const line = (text: string, kind: ChangeKind = 'change', subject?: string): ChangeLine => (subject ? { text, kind, subject } : { text, kind })

// what happened to one thing that is in both projects, or null if nothing a student would notice
const describeThing = (before: SceneObject, after: SceneObject, objects: readonly SceneObject[]): ChangeLine | null => {
  if (before.name !== after.name) return line(`Renamed ${before.name} to ${after.name}`)
  if (before.visible !== after.visible) return line(`${after.visible ? 'Showed' : 'Hid'} ${after.name}`)
  if (before.parentId !== after.parentId) {
    const parent = objects.find((object) => object.id === after.parentId)
    return line(parent ? `Put ${after.name} under ${parent.name}` : `Took ${after.name} out`)
  }
  const [bx, by, bz] = before.transform.rotation
  const [ax, ay, az] = after.transform.rotation
  if (changed([bx, by, bz], [ax, ay, az])) {
    const turn = Math.round((((ay - by) * 180) / Math.PI + 540) % 360 - 180) // -180..180, + is the panel's "Rotate right"
    if (!changed([bx, bz], [ax, az]) && turn !== 0) return line(`Turned ${after.name} ${turn > 0 ? 'right' : 'left'} ${Math.abs(turn)}°`)
    return line(`Turned ${after.name}`)
  }
  if (changed(before.transform.scale, after.transform.scale)) return line(`Resized ${after.name}`)
  if (changed(before.transform.position, after.transform.position)) return line(`Moved ${after.name}`)
  if (!same(before.attachments, after.attachments)) {
    const cards = (object: SceneObject) => (object.attachments ?? []).filter((item) => item.kind === 'text')
    const videos = (object: SceneObject) => (object.attachments ?? []).filter((item) => item.kind === 'video')
    if (!same(videos(before), videos(after))) return videos(after).length < videos(before).length ? line(`Removed the video from ${after.name}`) : line(`Saved a video on ${after.name}`, 'saved')
    if (!same(cards(before), cards(after))) return cards(after).length < cards(before).length ? line(`Removed the info card from ${after.name}`) : line(`Saved the info card on ${after.name}`, 'saved')
    return line(`Changed ${after.name}'s info`)
  }
  if (before.color !== after.color) return line(`Changed ${after.name}'s colour`)
  if (before.locked !== after.locked) return line(`${after.locked ? 'Locked' : 'Unlocked'} ${after.name}`)
  if (!!before.ownLock !== !!after.ownLock) return line(`${after.ownLock ? 'Locked' : 'Unlocked'} ${after.name}`) // the row padlock
  return null
}

// a zone made or deleted, or null
const describeZoneSet = (before: readonly ZoneDefinition[], after: readonly ZoneDefinition[]): string | null => {
  const added = after.filter((zone) => !before.some((old) => old.id === zone.id))
  if (added.length > 0) return `Made ${names(added)}`
  const removed = before.filter((zone) => !after.some((now) => now.id === zone.id))
  if (removed.length > 0) return `Deleted ${names(removed)}`
  return null
}

// a zone renamed, resized or locked, or null if nothing a student would notice (a zone sliding after its things is not news)
const describeZones = (before: readonly ZoneDefinition[], after: readonly ZoneDefinition[]): string | null => {
  for (const zone of after) {
    const old = before.find((item) => item.id === zone.id)
    if (!old) continue
    if (old.name !== zone.name) return `Renamed ${old.name} to ${zone.name}`
    if (old.size !== zone.size && zone.size) return `Made ${zone.name} ${zoneSizeInfo(zone.size).label.toLowerCase()}`
    if (!!old.ownLock !== !!zone.ownLock || !!old.locked !== !!zone.locked) return `${zone.ownLock || zone.locked ? 'Locked' : 'Unlocked'} ${zone.name}`
  }
  return null
}

// the zone a thing is in most closely: of these, the one holding the fewest things (zones inside zones)
const innermost = (zones: readonly ZoneDefinition[]): ZoneDefinition => zones.reduce((best, zone) => ((zone.objectIds?.length ?? 0) < (best.objectIds?.length ?? 0) ? zone : best))

// whether the thing, or anything it sits under, moved, turned or resized in the room (not just moved in the list)
const movedInRoom = (id: string, before: readonly SceneObject[], after: readonly SceneObject[]): boolean => {
  const seen = new Set<string>()
  for (let now = after.find((item) => item.id === id); now && !seen.has(now.id); now = after.find((item) => item.id === now?.parentId)) {
    seen.add(now.id) // guards against a parent loop in a broken save
    const was = before.find((item) => item.id === now?.id)
    if (!was || was.parentId !== now.parentId) return false
    const a = was.transform, b = now.transform
    if (changed(a.position, b.position) || changed(a.rotation, b.rotation) || changed(a.scale, b.scale)) return true
  }
  return false
}

/**
 * Things that went into a zone, out of one, or from one zone to another ("Vase moved into Zone 2").
 * A thing that left only because it was dragged too far away is a warning, with how to get it back.
 * Null when no thing changed zones; a zone made or deleted is described before this.
 */
const describeZoneMoves = (beforeObjects: readonly SceneObject[], afterObjects: readonly SceneObject[], before: readonly ZoneDefinition[], after: readonly ZoneDefinition[]): ChangeLine | null => {
  const moves: { text: string; strayName?: string }[] = []
  for (const object of afterObjects) {
    if (!beforeObjects.some((item) => item.id === object.id)) continue
    const was = before.filter((zone) => zone.objectIds?.includes(object.id))
    const now = after.filter((zone) => zone.objectIds?.includes(object.id))
    const joined = now.filter((zone) => !was.some((old) => old.id === zone.id))
    const left = was.filter((zone) => !now.some((item) => item.id === zone.id) && after.some((item) => item.id === zone.id)) // a deleted zone isn't "left"
    if (joined.length > 0 && left.length > 0) moves.push({ text: `${object.name} moved from ${innermost(left).name} to ${innermost(joined).name}` })
    else if (joined.length > 0) moves.push({ text: `${object.name} moved into ${innermost(joined).name}` })
    else if (left.length > 0 && movedInRoom(object.id, beforeObjects, afterObjects)) moves.push({ text: `${object.name} left ${innermost(left).name}`, strayName: object.name })
    else if (left.length > 0) moves.push({ text: `${object.name} left ${innermost(left).name}` })
  }
  if (moves.length === 0) return null
  const strays = moves.filter((move) => move.strayName)
  if (strays.length === moves.length) {
    return strays.length === 1
      ? line(`${strays[0].text} (too far away). Undo to put it back.`, 'warn')
      : line(`${strays.map((move) => move.strayName).join(', ')} left their zones (too far away). Undo to put them back.`, 'warn')
  }
  return line(moves.length === 1 ? moves[0].text : `${moves.length} things moved zones`)
}

/** A short line for this edit and its kind; `fallback` (the edit's own name) when nothing is spotted. */
export const describeEdit = (before: ProjectData, after: ProjectData, fallback: string): ChangeLine => {
  // rooms
  const addedRooms = after.scenes.filter((scene) => !before.scenes.some((old) => old.id === scene.id))
  if (addedRooms.length > 0) return line(`Added ${names(addedRooms)}`)
  const removedRooms = before.scenes.filter((scene) => !after.scenes.some((now) => now.id === scene.id))
  if (removedRooms.length > 0) return line(`Deleted ${names(removedRooms)}`)
  if (before.activeSceneId !== after.activeSceneId) {
    const room = after.scenes.find((scene) => scene.id === after.activeSceneId)
    if (room) return line(`Went to ${room.name}`)
  }
  const scene = after.scenes.find((item) => item.id === after.activeSceneId)
  const old = before.scenes.find((item) => item.id === after.activeSceneId)
  if (scene && old) {
    if (old.name !== scene.name) return line(`Renamed ${old.name} to ${scene.name}`)
    if (old.environmentId !== scene.environmentId) return line(`Changed ${scene.name}'s room`)
    if (!same(old.surfaces, scene.surfaces)) return line(`Changed ${scene.name}'s walls and floor`)
    if (!same(old.startCamera, scene.startCamera)) return line('Set the start view')

    // things
    const addedThings = scene.objects.filter((object) => !old.objects.some((item) => item.id === object.id))
    if (addedThings.length > 0) return line(`Added ${names(addedThings)}`)
    const removedThings = old.objects.filter((object) => !scene.objects.some((item) => item.id === object.id))
    if (removedThings.length > 0) return line(`Removed ${names(removedThings)}`)
    // zones made or deleted, then things changing zones: both say more than the moves that came with them
    const zoneSet = describeZoneSet(old.zones ?? [], scene.zones ?? [])
    if (zoneSet) return line(zoneSet)
    const zoneMove = describeZoneMoves(old.objects, scene.objects, old.zones ?? [], scene.zones ?? [])
    if (zoneMove) return zoneMove
    // every thing that changed: one is named ("Moved Pedestal"), several are counted ("Changed 3 things")
    const thingLines = scene.objects
      .map((object) => {
        const was = old.objects.find((item) => item.id === object.id)
        return was ? describeThing(was, object, scene.objects) : null
      })
      .filter((item) => item !== null)
    if (thingLines.length > 1) return line(`Changed ${thingLines.length} things`)
    if (thingLines.length === 1) return thingLines[0]

    const zoneLine = describeZones(old.zones ?? [], scene.zones ?? [])
    if (zoneLine) return line(zoneLine)
  }

  // reactions
  const rulesBefore = before.rules ?? []
  const rulesAfter = after.rules ?? []
  const objectName = (id?: string) => after.scenes.flatMap((item) => item.objects).find((object) => object.id === id)?.name
    ?? before.scenes.flatMap((item) => item.objects).find((object) => object.id === id)?.name
  const addedRule = rulesAfter.find((rule) => !rulesBefore.some((item) => item.id === rule.id))
  if (addedRule) return line(objectName(addedRule.objectId) ? `Added a reaction to ${objectName(addedRule.objectId)}` : 'Added a reaction', 'reactionPick', addedRule.objectId)
  const removedRule = rulesBefore.find((rule) => !rulesAfter.some((item) => item.id === rule.id))
  if (removedRule) return line(objectName(removedRule.objectId) ? `Removed a reaction from ${objectName(removedRule.objectId)}` : 'Removed a reaction')
  const editedRule = rulesAfter.find((rule) => !same(rule, rulesBefore.find((item) => item.id === rule.id)))
  if (editedRule) return line(objectName(editedRule.objectId) ? `Changed ${objectName(editedRule.objectId)}'s reaction` : 'Changed a reaction', 'reactionPick', editedRule.objectId)

  return line(fallback)
}

/** Just the words of describeEdit. */
export const describeChange = (before: ProjectData, after: ProjectData, fallback: string): string => describeEdit(before, after, fallback).text
