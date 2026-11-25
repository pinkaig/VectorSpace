/**
 * @file       tourStops.ts
 * @project    Spatial Experience Builder
 * @author     Goh Pin Kai
 * @brief      Manages exhibit tour stops, including their order,
 *             visibility, enabled status, and interactive content.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import type { ProjectData, SceneData, SceneObject, TourStopSetting } from '../project/model'
import { isExhibitAsset } from '../content/assets'

export interface TourStop {
  object: SceneObject
  on: boolean
  // has something to explore (an attachment or a rule)
  explore: boolean
}

export const tourStopsFor = (project: ProjectData, scene: SceneData, isExhibit: (object: SceneObject) => boolean = (object) => isExhibitAsset(object.assetId)): TourStop[] => {
  const rules = project.rules ?? []
  const exhibits = scene.objects.filter((object) => !object.parentId && object.visible && object.enabled && isExhibit(object))
  const explore = (object: SceneObject) => !!object.attachments?.length || rules.some((rule) => rule.objectId === object.id)
  const byId = new Map(exhibits.map((object) => [object.id, object]))
  const listed: TourStop[] = []
  const seen = new Set<string>()
  for (const setting of scene.tour ?? []) {
    const object = byId.get(setting.objectId)
    if (!object || seen.has(object.id)) continue
    seen.add(object.id)
    listed.push({ object, on: setting.on, explore: explore(object) })
  }
  const rest = exhibits
    .filter((object) => !seen.has(object.id))
    .map((object) => ({ object, on: true, explore: explore(object) }))
  return [...listed, ...rest]
}

/** What to save after the student changes the tour: every stop, in order. */
export const tourSettings = (stops: TourStop[]): TourStopSetting[] =>
  stops.map((stop) => ({ objectId: stop.object.id, on: stop.on }))

