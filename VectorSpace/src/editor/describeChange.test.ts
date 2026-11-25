/**
 * @file        describeChange.test.ts
 * @project     Spatial Experience Builder
 * @author      Chloe Lau Rey En
 * @brief       The short lines shown above the bottom bar for each edit.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
import { describe, expect, it } from 'vitest'
import { cloneProject, defaultProject, makeObject, type ProjectData } from '../project/model'
import { describeChange } from './describeChange'

// a project whose active room holds one thing called Pedestal
const withPedestal = (): ProjectData => {
  const project = defaultProject()
  project.scenes[0].objects = [{ ...makeObject('cube', 0), id: 'p', name: 'Pedestal' }]
  return project
}
const pedestal = (project: ProjectData) => project.scenes[0].objects[0]

describe('describeChange', () => {
  it('says what happened to a thing', () => {
    const before = withPedestal()
    const moved = cloneProject(before)
    pedestal(moved).transform.position = [2, 0, 0]
    expect(describeChange(before, moved, 'x')).toBe('Moved Pedestal')
    const turned = cloneProject(before)
    pedestal(turned).transform.rotation = [0, Math.PI / 4, 0]
    expect(describeChange(before, turned, 'x')).toBe('Turned Pedestal right 45°')
    const resized = cloneProject(before)
    pedestal(resized).transform.scale = [2, 2, 2]
    expect(describeChange(before, resized, 'x')).toBe('Resized Pedestal')
  })

  it('says what was added or removed', () => {
    const before = withPedestal()
    const removed = cloneProject(before)
    removed.scenes[0].objects = []
    expect(describeChange(before, removed, 'x')).toBe('Removed Pedestal')
    expect(describeChange(removed, before, 'x')).toBe('Added Pedestal')
  })

  it('falls back to the edit name when nothing is spotted', () => {
    const project = withPedestal()
    expect(describeChange(project, cloneProject(project), 'Reorder scenes')).toBe('Reorder scenes')
  })
})