/**
 * @file        zoneOperations.test.ts
 * @project     Spatial Experience Builder
 * @author      Chloe Lau Rey En
 * @brief       Tests for wrapping, renaming, resizing, deleting and following zones.
 * @responsibility
 *              Checks zone names, auto size, no duplicates, rule clean-up, and that
 *              deleting a thing keeps its zones in step.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
import { describe, expect, it } from 'vitest'
import { InteractionRule, ProjectData, WrapFootprint, defaultProject, makeObject } from '@vectorspace/project'
import { removeObject } from './index'
import { dropStrays, findZoneWrapping, followWrappedObjects, removeZone, renameZone, resizeZone, wrapZone } from './zoneOperations'

const SCENE = 'scene-gallery' // defaultProject's only room

// a project whose only room holds cubes with these ids
const projectWith = (...ids: string[]): ProjectData => {
  const project = defaultProject()
  project.scenes[0].objects = ids.map((id, index) => ({ ...makeObject('cube', index), id }))
  return project
}

// a measured footprint, as the viewport would pass in
const footprint = (across: number, centre: [number, number, number] = [0, 0, 0], height = 0): WrapFootprint => ({ centre, across, height })

// wraps and returns just the new project, to keep the tests short
const wrap = (project: ProjectData, zoneId: string, objectIds: string[], across = 1): ProjectData =>
  wrapZone(project, { sceneId: SCENE, zoneId, objectIds, footprint: footprint(across) }).project

const zonesOf = (project: ProjectData) => project.scenes[0].zones ?? []

describe('wrapZone', () => {
  it('names zones Zone 1, Zone 2 and reuses a freed number', () => {
    let project = wrap(projectWith('a', 'b', 'c'), 'z1', ['a'])
    project = wrap(project, 'z2', ['b'])
    expect(zonesOf(project).map((zone) => zone.name)).toEqual(['Zone 1', 'Zone 2'])
    project = removeZone(project, SCENE, 'z1')
    project = wrap(project, 'z3', ['c'])
    expect(zonesOf(project).find((zone) => zone.id === 'z3')?.name).toBe('Zone 1')
  })

  it('picks the smallest size that fits and sits over the things', () => {
    const { zone } = wrapZone(projectWith('a'), { sceneId: SCENE, zoneId: 'z1', objectIds: ['a'], footprint: footprint(2, [1, 0, 2]) })
    expect(zone.size).toBe('medium')
    expect(zone.shape).toEqual({ kind: 'sphere', radius: 1.25 })
    expect(zone.position).toEqual([1, 0, 2])
  })

  it('uses Extra big when nothing fits', () => {
    const { zone } = wrapZone(projectWith('a'), { sceneId: SCENE, zoneId: 'z1', objectIds: ['a'], footprint: footprint(7) })
    expect(zone.size).toBe('extraBig')
  })

  it('wraps zones inside a new zone, which takes their place in any zone around them', () => {
    let project = wrap(projectWith('a', 'b', 'c'), 'z1', ['a'])
    project = wrap(project, 'z2', ['b'])
    project = wrapZone(project, { sceneId: SCENE, zoneId: 'big', objectIds: ['a', 'b'], zoneIds: ['z1', 'z2'], footprint: footprint(3) }).project
    expect(zonesOf(project).find((zone) => zone.id === 'big')).toMatchObject({ objectIds: ['a', 'b'], zoneIds: ['z1', 'z2'] })
    project = wrapZone(project, { sceneId: SCENE, zoneId: 'mid', objectIds: ['a', 'c'], zoneIds: ['z1'], footprint: footprint(3) }).project
    expect(zonesOf(project).find((zone) => zone.id === 'big')).toMatchObject({ zoneIds: ['z2', 'mid'], objectIds: ['a', 'b', 'c'] })
  })

  it('deleting a zone inside another hands its zones to the one around it', () => {
    let project = wrap(projectWith('a', 'b', 'c'), 'z1', ['a'])
    project = wrapZone(project, { sceneId: SCENE, zoneId: 'mid', objectIds: ['a', 'b'], zoneIds: ['z1'], footprint: footprint(2) }).project
    project = wrapZone(project, { sceneId: SCENE, zoneId: 'big', objectIds: ['a', 'b', 'c'], zoneIds: ['mid'], footprint: footprint(3) }).project
    project = removeZone(project, SCENE, 'mid')
    expect(zonesOf(project).find((zone) => zone.id === 'big')?.zoneIds).toEqual(['z1'])
    project = removeZone(project, SCENE, 'z1')
    expect(zonesOf(project).find((zone) => zone.id === 'big')?.zoneIds).toBeUndefined()
  })

  it('refuses a zone that is not in the room', () => {
    expect(() => wrapZone(projectWith('a'), { sceneId: SCENE, zoneId: 'z1', objectIds: ['a'], zoneIds: ['ghost'], footprint: footprint(1) })).toThrow(/not found/)
  })

  it('refuses the same set of things in a different order', () => {
    const project = wrap(projectWith('a', 'b'), 'z1', ['a', 'b'])
    expect(findZoneWrapping(project, SCENE, ['b', 'a'])?.id).toBe('z1')
    expect(() => wrap(project, 'z2', ['b', 'a'])).toThrow()
  })

  it('refuses a thing that is not in the room', () => {
    expect(() => wrap(projectWith('a'), 'z1', ['missing'])).toThrow()
  })

  it('refuses an empty selection', () => {
    expect(() => wrap(projectWith('a'), 'z1', [])).toThrow()
  })

  it('leaves the old project untouched, so undo still has it', () => {
    const before = projectWith('a')
    wrap(before, 'z1', ['a'])
    expect(before.scenes[0].zones).toBeUndefined()
  })

  it('picks a bigger size for a tall thing so its dome covers it', () => {
    const { zone } = wrapZone(projectWith('a'), { sceneId: SCENE, zoneId: 'z1', objectIds: ['a'], footprint: footprint(1, [0, 0, 0], 1.6) })
    expect(zone.size).toBe('big') // 3.5 m needed, Big is 4 m
  })
})

describe('renameZone', () => {
  it('trims the new name', () => {
    const project = wrap(projectWith('a'), 'z1', ['a'])
    expect(renameZone(project, SCENE, 'z1', '  Dino corner ').zone.name).toBe('Dino corner')
  })

  it('refuses an empty name', () => {
    const project = wrap(projectWith('a'), 'z1', ['a'])
    expect(() => renameZone(project, SCENE, 'z1', '   ')).toThrow()
  })
})

describe('resizeZone', () => {
  it('keeps the runtime sphere in step with the size', () => {
    const project = wrap(projectWith('a'), 'z1', ['a'])
    const { zone } = resizeZone(project, SCENE, 'z1', 'big')
    expect(zone.size).toBe('big')
    expect(zone.shape).toEqual({ kind: 'sphere', radius: 2 })
  })
})

describe('removeZone', () => {
  it('drops reactions aimed at the zone and keeps the rest', () => {
    const project = wrap(projectWith('a'), 'z1', ['a'])
    const rules: InteractionRule[] = [
      { id: 'r1', zoneId: 'z1', triggers: ['zoneEnter'], actions: [] },
      { id: 'r2', objectId: 'a', triggers: ['click'], actions: [] },
    ]
    project.rules = rules
    const next = removeZone(project, SCENE, 'z1')
    expect(zonesOf(next)).toEqual([])
    expect(next.rules?.map((rule) => rule.id)).toEqual(['r2'])
  })
})

describe('followWrappedObjects', () => {
  it('returns the same project when nothing moved', () => {
    const project = wrap(projectWith('a'), 'z1', ['a'])
    expect(followWrappedObjects(project, SCENE, () => footprint(1))).toBe(project)
  })

  it('moves the zone over its things', () => {
    const project = wrap(projectWith('a'), 'z1', ['a'])
    const next = followWrappedObjects(project, SCENE, () => footprint(1, [2, 0, 3]))
    expect(zonesOf(next)[0].position).toEqual([2, 0, 3])
    expect(zonesOf(project)[0].position).toEqual([0, 0, 0]) // old project unchanged
  })


  it('grows a zone when its things spread out, but never shrinks it', () => {
    const project = wrap(projectWith('a'), 'z1', ['a'], 1) // small
    const grown = followWrappedObjects(project, SCENE, () => footprint(3)) // its things now need Big
    expect(zonesOf(grown)[0]).toMatchObject({ size: 'big', shape: { kind: 'sphere', radius: 2 } })
    expect(followWrappedObjects(grown, SCENE, () => footprint(1))).toBe(grown) // back together: stays Big
  })
})

describe('removeObject with zones', () => {
  it('deleting the last thing in an inner zone also takes that zone out of the zone around it', () => {
    let project = wrap(projectWith('a', 'b', 'c'), 'z1', ['a'])
    project = wrap(project, 'z2', ['b'])
    project = wrapZone(project, { sceneId: SCENE, zoneId: 'big', objectIds: ['a', 'b', 'c'], zoneIds: ['z1', 'z2'], footprint: footprint(3) }).project
    const next = removeObject(project, { sceneId: SCENE, objectId: 'a' }).project
    expect(zonesOf(next).map((zone) => zone.id)).toEqual(['z2', 'big'])
    expect(zonesOf(next).find((zone) => zone.id === 'big')).toMatchObject({ objectIds: ['b', 'c'], zoneIds: ['z2'] })
    const ids = new Set(zonesOf(next).map((zone) => zone.id))
    expect(zonesOf(next).every((zone) => (zone.zoneIds ?? []).every((id) => ids.has(id)))).toBe(true) // no zone lists a zone that's gone, so it still opens
  })

  it('keeps a zone that still wraps something', () => {
    const project = wrap(projectWith('a', 'b'), 'z1', ['a', 'b'])
    const next = removeObject(project, { sceneId: SCENE, objectId: 'a' }).project
    expect(zonesOf(next)[0].objectIds).toEqual(['b'])
  })

  it('removes a zone left wrapping nothing, with its reactions', () => {
    const project = wrap(projectWith('a'), 'z1', ['a'])
    project.rules = [{ id: 'r1', zoneId: 'z1', triggers: ['zoneEnter'], actions: [] }]
    const next = removeObject(project, { sceneId: SCENE, objectId: 'a' }).project
    expect(zonesOf(next)).toEqual([])
    expect(next.rules).toEqual([])
  })

  it("keeps a teacher's locked zone even when empty", () => {
    const project = wrap(projectWith('a'), 'z1', ['a'])
    zonesOf(project)[0].locked = true
    const next = removeObject(project, { sceneId: SCENE, objectId: 'a' }).project
    expect(zonesOf(next)[0].objectIds).toEqual([])
  })
})

describe('dropStrays', () => {
  // things stand along a line at these x positions; a footprint is just how far apart they are
  const along = (xs: Record<string, number>) => (ids: readonly string[]): WrapFootprint => {
    const values = ids.map((id) => xs[id])
    return footprint(Math.max(...values) - Math.min(...values) + 1)
  }

  it('leaves the zone alone while Extra big still fits', () => {
    const project = wrap(projectWith('a', 'b'), 'z1', ['a', 'b'])
    expect(dropStrays(project, SCENE, along({ a: 0, b: 4 }))).toBe(project)
  })

  it('takes out the thing dragged too far', () => {
    const project = wrap(projectWith('a', 'b', 'c'), 'z1', ['a', 'b', 'c'])
    const next = dropStrays(project, SCENE, along({ a: 0, b: 1, c: 20 }))
    expect(zonesOf(next)[0].objectIds).toEqual(['a', 'b'])
  })

  it('with two things, the one dragged away from the zone is the one that leaves', () => {
    const project = wrap(projectWith('a', 'b'), 'z1', ['a', 'b']) // the zone sits at x = 0
    const xs: Record<string, number> = { a: 0, b: 20 } // b was dragged far
    const next = dropStrays(project, SCENE, (ids) => ({ ...along(xs)(ids), centre: [ids.reduce((sum, id) => sum + xs[id], 0) / ids.length, 0, 0] }))
    expect(zonesOf(next)[0].objectIds).toEqual(['a'])
  })

  it('moves an inner zone dragged too far up into the zone around', () => {
    let project = wrap(projectWith('a', 'b', 'c'), 'z1', ['a'])
    project = wrapZone(project, { sceneId: SCENE, zoneId: 'mid', objectIds: ['a', 'b'], zoneIds: ['z1'], footprint: footprint(2) }).project
    project = wrapZone(project, { sceneId: SCENE, zoneId: 'big', objectIds: ['a', 'b', 'c'], zoneIds: ['mid'], footprint: footprint(3) }).project
    const next = dropStrays(project, SCENE, along({ a: 20, b: 0, c: 1 })) // z1's thing dragged far: mid can't hold it, big can't either
    const zone = (id: string) => zonesOf(next).find((item) => item.id === id)
    expect(zone('mid')).toMatchObject({ objectIds: ['b'] })
    expect(zone('mid')?.zoneIds).toBeUndefined()
    expect(zone('big')?.objectIds).toEqual(['b', 'c'])
  })
})