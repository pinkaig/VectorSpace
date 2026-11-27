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
 */
export type ChangeKind = 'change' | 'saved' | 'reactionPick'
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
  return null
}

// what happened to the room's zones, or null if nothing a student would notice (a zone sliding after its things is not news)
const describeZones = (before: readonly ZoneDefinition[], after: readonly ZoneDefinition[]): string | null => {
  const added = after.filter((zone) => !before.some((old) => old.id === zone.id))
  if (added.length > 0) return `Made ${names(added)}`
  const removed = before.filter((zone) => !after.some((now) => now.id === zone.id))
  if (removed.length > 0) return `Deleted ${names(removed)}`
  for (const zone of after) {
    const old = before.find((item) => item.id === zone.id)
    if (!old) continue
    if (old.name !== zone.name) return `Renamed ${old.name} to ${zone.name}`
    if (old.size !== zone.size && zone.size) return `Made ${zone.name} ${zoneSizeInfo(zone.size).label.toLowerCase()}`
  }
  return null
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
