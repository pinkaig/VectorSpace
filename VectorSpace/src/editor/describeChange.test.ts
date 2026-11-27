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
import { cloneProject, defaultProject, makeObject, type InteractionRule, type ProjectData, type SceneObject } from '../project/model'
import { describeChange, describeEdit } from './describeChange'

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

  // the editor colours (or holds back) a line by its kind, never by its words
  it('tags each line with its kind', () => {
    const before = withPedestal()
    const moved = cloneProject(before)
    pedestal(moved).transform.position = [2, 0, 0]
    expect(describeEdit(before, moved, 'x')).toEqual({ text: 'Moved Pedestal', kind: 'change' })

    const carded = cloneProject(before)
    pedestal(carded).attachments = [{ id: 'c', kind: 'text' } as NonNullable<SceneObject['attachments']>[number]]
    expect(describeEdit(before, carded, 'x').kind).toBe('saved')
    expect(describeEdit(carded, before, 'x').kind).toBe('change') // removing the card is not a save

    const rule = { id: 'r', objectId: 'p' } as InteractionRule
    const reacted = cloneProject(before)
    reacted.rules = [rule]
    expect(describeEdit(before, reacted, 'x')).toEqual({ text: 'Added a reaction to Pedestal', kind: 'reactionPick', subject: 'p' }) // subject lets history fold the picks
    const edited = cloneProject(reacted)
    edited.rules = [{ ...rule, enabled: false } as InteractionRule]
    expect(describeEdit(reacted, edited, 'x').kind).toBe('reactionPick')
    expect(describeEdit(reacted, before, 'x')).toEqual({ text: 'Removed a reaction from Pedestal', kind: 'change' }) // deleting one still shows
  })

  it('counts several things that changed at once', () => {
    const before = withPedestal()
    before.scenes[0].objects.push({ ...makeObject('cube', 1), id: 'q', name: 'Vase' })
    const both = cloneProject(before)
    both.scenes[0].objects.forEach((object) => { object.transform.position = [5, 0, 5] })
    expect(describeChange(before, both, 'x')).toBe('Changed 2 things')
  })
})
