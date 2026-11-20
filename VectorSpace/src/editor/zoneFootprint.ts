/**
 * @file        zoneFootprint.ts
 * @project     Spatial Experience Builder
 * @author      Chloe Lau Rey En
 * @brief       Works out a zone's floor footprint from the things it wraps.
 * @responsibility
 *              Places each thing's shape (measured once by the viewport) with its saved
 *              move, turn and size, so a zone is always worked out from the project data,
 *              even for an edit the 3D view has not drawn yet.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */

import * as THREE from 'three'
import { composeWorldTransform, followWrappedObjects } from '@vectorspace/authoring-engine'
import { wrapFootprint, type FloorRect, type ProjectData, type WrapFootprint } from '../project/model'

// a thing's shape in its own space, from the viewport; null while it is still loading
export type LocalBounds = (objectId: string) => THREE.Box3 | null

// one thing's floor rectangle in world metres, from its shape and its saved transform
export const floorRectOf = (project: ProjectData, sceneId: string, objectId: string, localBounds: LocalBounds): FloorRect | null => {
  const scene = project.scenes.find((item) => item.id === sceneId)
  if (!scene || !scene.objects.some((object) => object.id === objectId)) return null
  const shape = localBounds(objectId)
  if (!shape) return null
  const world = composeWorldTransform(scene.objects, objectId) // includes any parent's move, turn and size
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(world.position.x, world.position.y, world.position.z),
    new THREE.Quaternion(world.quaternion.x, world.quaternion.y, world.quaternion.z, world.quaternion.w),
    new THREE.Vector3(world.scale.x, world.scale.y, world.scale.z),
  )
  const box = shape.clone().applyMatrix4(matrix) // a turned box still gives a level rectangle around it
  return { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, floorY: box.min.y, topY: box.max.y }
}

// the combined footprint of these things, or null if any of them can't be measured yet
export const footprintOf = (project: ProjectData, sceneId: string, objectIds: readonly string[], localBounds: LocalBounds): WrapFootprint | null => {
  const rects = objectIds.map((id) => floorRectOf(project, sceneId, id, localBounds))
  if (rects.some((rect) => rect === null)) return null
  return wrapFootprint(rects as FloorRect[])
}

// keeps every wrapping zone in the active room over its things; run on every edit
export const keepZonesOverThings = (project: ProjectData, localBounds: LocalBounds): ProjectData =>
  followWrappedObjects(project, project.activeSceneId, (ids) => footprintOf(project, project.activeSceneId, ids, localBounds))