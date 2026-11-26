/**
 * @file        ruleOperations.test.ts
 * @project     VectorSpace
 * @author      Chloe Lau Rey En
 * @brief       Tests for updating a When-Do rule in place.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
import { describe, expect, it } from 'vitest'
import { defaultProject, type InteractionRule, type ProjectData } from '@vectorspace/project'
import { ObjectOperationError, updateRule } from './index'

// two rules on the same object, so we can check the edited one keeps its place
const clickRule: InteractionRule = { id: 'rule-click', objectId: 'obj-1', triggers: ['click'], actions: [{ kind: 'playAudio' }] }
const startRule: InteractionRule = { id: 'rule-start', objectId: 'obj-1', triggers: ['sceneStart'], actions: [{ kind: 'showPanel' }] }

// fresh project per test so one test's changes never leak into another
const projectWithRules = (): ProjectData => ({ ...defaultProject(), rules: [clickRule, startRule] })

describe('updateRule', () => {
  it('replaces the rule in the same place and leaves the original project untouched', () => {
    const project = projectWithRules()
    const edited: InteractionRule = { ...clickRule, triggers: ['panelClosed'], triggerParams: { cardId: 'card-1' } } // WHEN changed to "closes a card"
    const result = updateRule(project, { ruleId: 'rule-click', rule: edited })

    expect(result.ruleId).toBe('rule-click') // tells the editor which rule changed
    expect(result.project.rules?.[0]).toEqual(edited) // same position, so its reaction number stays
    expect(result.project.rules?.[1]).toEqual(startRule) // other rules untouched
    expect(project.rules?.[0].triggers).toEqual(['click']) // original kept for undo
  })

  it('throws when the rule does not exist', () => {
    expect(() => updateRule(projectWithRules(), { ruleId: 'missing', rule: { ...clickRule, id: 'missing' } }))
      .toThrow(ObjectOperationError) // a stale editor must not silently do nothing
  })

  it('refuses to change the rule id', () => {
    expect(() => updateRule(projectWithRules(), { ruleId: 'rule-click', rule: { ...clickRule, id: 'rule-other' } }))
      .toThrow(/cannot be renamed/) // undo and the editor find rules by id
  })

  it('refuses to move the rule to another object', () => {
    expect(() => updateRule(projectWithRules(), { ruleId: 'rule-click', rule: { ...clickRule, objectId: 'obj-2' } }))
      .toThrow(/cannot move/) // it would fire for the wrong exhibit
  })
})

