/**
 * @file        zoneFootprint.test.ts
 * @project     Spatial Experience Builder
 * @author      Chloe Lau Rey En
 * @brief       Tests for measuring a zone's footprint and keeping zones over their things.
 * @responsibility
 *              Checks a thing's floor rectangle uses its saved move and size, and that a
 *              zone moves over its thing after the thing moves.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { wrapZone } from '@vectorspace/authoring-engine'
import { defaultProject, makeObject, type ProjectData } from '../project/model'
import { floorRectOf, keepZonesOverThings } from './zoneFootprint'

// a 1 m cube standing on its base, as the viewport would measure it
const unitBox = () => new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5))

// a room with one thing, "a", standing at x
const room = (x: number): ProjectData => {
  const project = defaultProject()
  project.scenes[0].objects = [{ ...makeObject('cube', 0), id: 'a', transform: { position: [x, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] } }]
  return project
}

describe('floorRectOf', () => {
  it('places the shape with the saved move and size', () => {
    const project = room(2)
    project.scenes[0].objects[0].transform.scale = [2, 1, 2]
    expect(floorRectOf(project, 'scene-gallery', 'a', unitBox)).toEqual({ minX: 1, maxX: 3, minZ: -1, maxZ: 1, floorY: 0, topY: 1 })
  })

  it('returns null while the shape is still loading', () => {
    expect(floorRectOf(room(0), 'scene-gallery', 'a', () => null)).toBeNull()
  })
})

describe('keepZonesOverThings', () => {
  it('moves a zone over its thing after the thing moves', () => {
    const wrapped = wrapZone(room(0), { sceneId: 'scene-gallery', zoneId: 'z1', objectIds: ['a'], footprint: { centre: [0, 0, 0], across: 1.4, height: 1 } }).project
    wrapped.scenes[0].objects[0].transform.position = [3, 0, 0]
    expect(keepZonesOverThings(wrapped, unitBox).scenes[0].zones?.[0].position).toEqual([3, 0, 0])
  })
})