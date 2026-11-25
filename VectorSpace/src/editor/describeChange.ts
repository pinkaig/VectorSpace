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

// what happened to one thing that is in both projects, or null if nothing a student would notice
const describeThing = (before: SceneObject, after: SceneObject, objects: readonly SceneObject[]): string | null => {
  if (before.name !== after.name) return `Renamed ${before.name} to ${after.name}`
  if (before.visible !== after.visible) return `${after.visible ? 'Showed' : 'Hid'} ${after.name}`
  if (before.parentId !== after.parentId) {
    const parent = objects.find((object) => object.id === after.parentId)
    return parent ? `Put ${after.name} under ${parent.name}` : `Took ${after.name} out`
  }
  const [bx, by, bz] = before.transform.rotation
  const [ax, ay, az] = after.transform.rotation
  if (changed([bx, by, bz], [ax, ay, az])) {
    const turn = Math.round((((ay - by) * 180) / Math.PI + 540) % 360 - 180) // -180..180, + is the panel's "Rotate right"
    if (!changed([bx, bz], [ax, az]) && turn !== 0) return `Turned ${after.name} ${turn > 0 ? 'right' : 'left'} ${Math.abs(turn)}°`
    return `Turned ${after.name}`
  }
  if (changed(before.transform.scale, after.transform.scale)) return `Resized ${after.name}`
  if (changed(before.transform.position, after.transform.position)) return `Moved ${after.name}`
  if (!same(before.attachments, after.attachments)) {
    const cards = (object: SceneObject) => (object.attachments ?? []).filter((item) => item.kind === 'text')
    const videos = (object: SceneObject) => (object.attachments ?? []).filter((item) => item.kind === 'video')
    if (!same(videos(before), videos(after))) return videos(after).length < videos(before).length ? `Removed the video from ${after.name}` : `Saved a video on ${after.name}`
    if (!same(cards(before), cards(after))) return cards(after).length < cards(before).length ? `Removed the info card from ${after.name}` : `Saved the info card on ${after.name}`
    return `Changed ${after.name}'s info`
  }
  if (before.color !== after.color) return `Changed ${after.name}'s colour`
  if (before.locked !== after.locked) return `${after.locked ? 'Locked' : 'Unlocked'} ${after.name}`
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

/** A short line for this edit; `fallback` (the edit's own name) when nothing is spotted. */
export const describeChange = (before: ProjectData, after: ProjectData, fallback: string): string => {
  // rooms
  const addedRooms = after.scenes.filter((scene) => !before.scenes.some((old) => old.id === scene.id))
  if (addedRooms.length > 0) return `Added ${names(addedRooms)}`
  const removedRooms = before.scenes.filter((scene) => !after.scenes.some((now) => now.id === scene.id))
  if (removedRooms.length > 0) return `Deleted ${names(removedRooms)}`
  if (before.activeSceneId !== after.activeSceneId) {
    const room = after.scenes.find((scene) => scene.id === after.activeSceneId)
    if (room) return `Went to ${room.name}`
  }
  const scene = after.scenes.find((item) => item.id === after.activeSceneId)
  const old = before.scenes.find((item) => item.id === after.activeSceneId)
  if (scene && old) {
    if (old.name !== scene.name) return `Renamed ${old.name} to ${scene.name}`
    if (old.environmentId !== scene.environmentId) return `Changed ${scene.name}'s room`
    if (!same(old.surfaces, scene.surfaces)) return `Changed ${scene.name}'s walls and floor`
    if (!same(old.startCamera, scene.startCamera)) return 'Set the start view'

    // things
    const addedThings = scene.objects.filter((object) => !old.objects.some((item) => item.id === object.id))
    if (addedThings.length > 0) return `Added ${names(addedThings)}`
    const removedThings = old.objects.filter((object) => !scene.objects.some((item) => item.id === object.id))
    if (removedThings.length > 0) return `Removed ${names(removedThings)}`
    for (const object of scene.objects) {
      const was = old.objects.find((item) => item.id === object.id)
      const line = was ? describeThing(was, object, scene.objects) : null
      if (line) return line
    }

    const zoneLine = describeZones(old.zones ?? [], scene.zones ?? [])
    if (zoneLine) return zoneLine
  }

  // reactions
  const rulesBefore = before.rules ?? []
  const rulesAfter = after.rules ?? []
  const objectName = (id?: string) => after.scenes.flatMap((item) => item.objects).find((object) => object.id === id)?.name
    ?? before.scenes.flatMap((item) => item.objects).find((object) => object.id === id)?.name
  const addedRule = rulesAfter.find((rule) => !rulesBefore.some((item) => item.id === rule.id))
  if (addedRule) return objectName(addedRule.objectId) ? `Added a reaction to ${objectName(addedRule.objectId)}` : 'Added a reaction'
  const removedRule = rulesBefore.find((rule) => !rulesAfter.some((item) => item.id === rule.id))
  if (removedRule) return objectName(removedRule.objectId) ? `Removed a reaction from ${objectName(removedRule.objectId)}` : 'Removed a reaction'
  const editedRule = rulesAfter.find((rule) => !same(rule, rulesBefore.find((item) => item.id === rule.id)))
  if (editedRule) return objectName(editedRule.objectId) ? `Changed ${objectName(editedRule.objectId)}'s reaction` : 'Changed a reaction'

  return fallback
}