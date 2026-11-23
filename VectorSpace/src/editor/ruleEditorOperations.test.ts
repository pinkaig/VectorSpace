import { describe, expect, it } from 'vitest'
import { defaultProject, makeObject } from '../project/model'
import { addEditorClickRule, addEditorRule, choiceFromAction, removeEditorRule, updateEditorRule, whenFromRule } from './ruleEditorOperations'

const setup = () => {
  const project = defaultProject()
  const scene = project.scenes[0]
  const object = makeObject('cube', 0)
  scene.objects.push(object)
  return { project, sceneId: scene.id, objectId: object.id }
}

describe('addEditorClickRule', () => {
  it('saves a message as a text asset and adds a rule that shows it', () => {
    const { project, sceneId, objectId } = setup()
    const { project: next } = addEditorClickRule(project, sceneId, objectId, { action: 'showText', message: 'Hello' })

    expect(next.textAssets).toHaveLength(1)
    expect(next.textAssets?.[0]).toMatchObject({ format: 'plain', content: 'Hello' })
    const [rule] = next.rules ?? []
    expect(rule.triggers).toEqual(['click'])
    expect(rule.actions).toEqual([{ kind: 'showPanel', params: { assetId: next.textAssets?.[0].assetId } }])
  })

  it('points a "show its info card" or "play its video" reaction at the attachment by id', () => {
    const { project, sceneId, objectId } = setup()
    const card = addEditorClickRule(project, sceneId, objectId, { action: 'showCard', attachmentId: 'att-card-1' }).project
    expect(card.rules?.[0].actions).toEqual([{ kind: 'showPanel', params: { attachmentId: 'att-card-1' } }])
    expect(card.textAssets ?? []).toHaveLength(0)
    const video = addEditorClickRule(project, sceneId, objectId, { action: 'playVideo', attachmentId: 'att-video-1' }).project
    expect(video.rules?.[0].actions).toEqual([{ kind: 'playMedia', params: { attachmentId: 'att-video-1' } }])
  })

  it('leaves the original project untouched so undo restores it', () => {
    const { project, sceneId, objectId } = setup()
    addEditorClickRule(project, sceneId, objectId, { action: 'showText', message: 'Hello' })
    expect(project.textAssets ?? []).toHaveLength(0)
    expect(project.rules ?? []).toHaveLength(0)
  })

  it('adds no text asset for other actions', () => {
    const { project, sceneId, objectId } = setup()
    const { project: next } = addEditorClickRule(project, sceneId, objectId, { action: 'changeColor', color: 0xff0000 })
    expect(next.textAssets ?? []).toHaveLength(0)
  })

  it('removing a message rule also removes its message', () => {
    const { project, sceneId, objectId } = setup()
    const added = addEditorClickRule(project, sceneId, objectId, { action: 'showText', message: 'Hello' })
    const next = removeEditorRule(added.project, added.ruleId).project
    expect(next.rules ?? []).toHaveLength(0)
    expect(next.textAssets ?? []).toHaveLength(0)
  })

  it('keeps a message another rule still shows, and hand-authored text', () => {
    const { project, sceneId, objectId } = setup()
    const first = addEditorClickRule(project, sceneId, objectId, { action: 'showText', message: 'Hello' })
    const [rule] = first.project.rules ?? []
    // a second rule opening the same message, and a hand-authored asset the editor did not make
    first.project.rules = [...(first.project.rules ?? []), { ...rule, id: 'second' }]
    first.project.textAssets = [...(first.project.textAssets ?? []), { assetId: 'intro', name: 'Intro', format: 'plain', lang: 'en', content: 'x' }]
    const afterFirst = removeEditorRule(first.project, first.ruleId).project
    expect(afterFirst.textAssets).toHaveLength(2)
    const afterBoth = removeEditorRule(afterFirst, 'second').project
    expect(afterBoth.textAssets?.map((asset) => asset.assetId)).toEqual(['intro'])
  })
})

describe('addEditorRule', () => {
  it('saves the chosen trigger and its follow-up answer', () => {
    const { project, sceneId, objectId } = setup()
    const { project: next } = addEditorRule(project, sceneId, objectId, { trigger: 'panelClosed', triggerParams: { cardId: 'att-card-1' } }, { action: 'playAudio', assetId: 'roar' })
    const [rule] = next.rules ?? []
    expect(rule.triggers).toEqual(['panelClosed']) // not click any more
    expect(rule.triggerParams).toEqual({ cardId: 'att-card-1' }) // which card's close fires it
  })

  it('leaves triggerParams out when the trigger has no follow-up', () => {
    const { project, sceneId, objectId } = setup()
    const { project: next } = addEditorRule(project, sceneId, objectId, { trigger: 'sceneStart' }, { action: 'showCard', attachmentId: 'att-card-1' })
    expect(next.rules?.[0]).not.toHaveProperty('triggerParams') // same shape as older saves
  })
})

describe('updateEditorRule', () => {
  it('changes WHEN and THEN in place and keeps the rule id', () => {
    const { project, sceneId, objectId } = setup()
    const added = addEditorClickRule(project, sceneId, objectId, { action: 'showCard', attachmentId: 'att-card-1' })
    const { project: next } = updateEditorRule(added.project, added.ruleId, { trigger: 'sceneStart' }, { action: 'playVideo', attachmentId: 'att-video-1' })
    const [rule] = next.rules ?? []
    expect(rule.id).toBe(added.ruleId) // same reaction, just edited
    expect(rule.triggers).toEqual(['sceneStart'])
    expect(rule.actions).toEqual([{ kind: 'playMedia', params: { attachmentId: 'att-video-1' } }])
  })

  it('updates a message reaction\'s own text instead of making a new asset', () => {
    const { project, sceneId, objectId } = setup()
    const added = addEditorClickRule(project, sceneId, objectId, { action: 'showText', message: 'Hello' })
    const { project: next } = updateEditorRule(added.project, added.ruleId, { trigger: 'click' }, { action: 'showText', message: 'Hi again' })
    expect(next.textAssets).toHaveLength(1) // reused, not duplicated
    expect(next.textAssets?.[0].content).toBe('Hi again')
  })

  it('removes the message when the reaction stops showing text', () => {
    const { project, sceneId, objectId } = setup()
    const added = addEditorClickRule(project, sceneId, objectId, { action: 'showText', message: 'Hello' })
    const { project: next } = updateEditorRule(added.project, added.ruleId, { trigger: 'click' }, { action: 'playAudio', assetId: 'roar' })
    expect(next.textAssets ?? []).toHaveLength(0) // no orphan left behind
  })

  it('throws for a rule that does not exist', () => {
    const { project } = setup()
    expect(() => updateEditorRule(project, 'missing', { trigger: 'click' }, { action: 'playAudio', assetId: 'roar' })).toThrow(/not found/)
  })
})

describe('reading a rule back for Edit', () => {
  it('turns each saved action back into the picker choice', () => {
    const { project, sceneId, objectId } = setup()
    const added = addEditorClickRule(project, sceneId, objectId, { action: 'showText', message: 'Hello' })
    const rule = added.project.rules?.[0]
    expect(choiceFromAction(rule?.actions[0], added.project)).toEqual({ action: 'showText', message: 'Hello' }) // words read from the asset
    expect(choiceFromAction({ kind: 'showPanel', params: { attachmentId: 'c1' } }, project)).toEqual({ action: 'showCard', attachmentId: 'c1' })
    expect(choiceFromAction({ kind: 'playMedia', params: { attachmentId: 'v1' } }, project)).toEqual({ action: 'playVideo', attachmentId: 'v1' })
    expect(choiceFromAction({ kind: 'playAudio', params: { assetId: 'roar' } }, project)).toEqual({ action: 'playAudio', assetId: 'roar' })
    expect(choiceFromAction({ kind: 'teleport' }, project)).toBeNull() // unknown kinds don't crash
  })

  it('reads the trigger and its follow-up back', () => {
    expect(whenFromRule({ id: 'r', objectId: 'o', triggers: ['panelClosed'], triggerParams: { cardId: 'c1' }, actions: [] }))
      .toEqual({ trigger: 'panelClosed', triggerParams: { cardId: 'c1' } })
  })
})

describe('reaction options', () => {
  it('saves How often and Wait first on the rule', () => {
    const { project, sceneId, objectId } = setup()
    const { project: next } = addEditorRule(project, sceneId, objectId, { trigger: 'click', firstTimeOnly: true, delaySeconds: 3 }, { action: 'showCard', attachmentId: 'c1' })
    expect(next.rules?.[0]).toMatchObject({ firstTimeOnly: true, delaySeconds: 3 })
  })

  // Every time and 0s are the old behaviour, so those rules must look exactly like older saves
  it('leaves the defaults out', () => {
    const { project, sceneId, objectId } = setup()
    const { project: next } = addEditorRule(project, sceneId, objectId, { trigger: 'click', firstTimeOnly: false, delaySeconds: 0 }, { action: 'showCard', attachmentId: 'c1' })
    expect(next.rules?.[0]).not.toHaveProperty('firstTimeOnly')
    expect(next.rules?.[0]).not.toHaveProperty('delaySeconds')
  })

  it('saves Card closes, Play it and Volume as the params the executors already read', () => {
    const { project, sceneId, objectId } = setup()
    const card = addEditorRule(project, sceneId, objectId, { trigger: 'click' }, { action: 'showCard', attachmentId: 'c1', autoCloseMs: 5000 }).project
    expect(card.rules?.[0].actions).toEqual([{ kind: 'showPanel', params: { attachmentId: 'c1', autoCloseMs: 5000 } }])
    const sound = addEditorRule(project, sceneId, objectId, { trigger: 'click' }, { action: 'playAudio', assetId: 'roar', loop: true, volume: 0.35 }).project
    expect(sound.rules?.[0].actions[0].params).toMatchObject({ assetId: 'roar', loop: true, volume: 0.35 })
  })

  it('keeps the options when a reaction is changed', () => {
    const { project, sceneId, objectId } = setup()
    const added = addEditorRule(project, sceneId, objectId, { trigger: 'click' }, { action: 'showCard', attachmentId: 'c1' })
    const next = updateEditorRule(added.project, added.ruleId, { trigger: 'click', firstTimeOnly: true, delaySeconds: 5 }, { action: 'playAudio', assetId: 'roar', loop: true }).project
    expect(next.rules?.[0]).toMatchObject({ id: added.ruleId, firstTimeOnly: true, delaySeconds: 5 })
    expect(next.rules?.[0].actions[0].params).toMatchObject({ loop: true })
  })

  it('reads every option back for Edit', () => {
    const { project } = setup()
    expect(whenFromRule({ id: 'r', objectId: 'o', triggers: ['click'], firstTimeOnly: true, delaySeconds: 3, actions: [] }))
      .toEqual({ trigger: 'click', firstTimeOnly: true, delaySeconds: 3 })
    expect(choiceFromAction({ kind: 'showPanel', params: { attachmentId: 'c1', autoCloseMs: 5000 } }, project))
      .toEqual({ action: 'showCard', attachmentId: 'c1', autoCloseMs: 5000 })
    expect(choiceFromAction({ kind: 'playAudio', params: { assetId: 'roar', loop: true, volume: 0.35 } }, project))
      .toEqual({ action: 'playAudio', assetId: 'roar', loop: true, volume: 0.35 })
  })

  it('saves and reads back the video Play it and Sound', () => {
    const { project, sceneId, objectId } = setup()
    const next = addEditorRule(project, sceneId, objectId, { trigger: 'click' }, { action: 'playVideo', attachmentId: 'v1', loop: true, muted: true }).project
    expect(next.rules?.[0].actions).toEqual([{ kind: 'playMedia', params: { attachmentId: 'v1', loop: true, muted: true } }])
    expect(choiceFromAction(next.rules?.[0].actions[0], project)).toEqual({ action: 'playVideo', attachmentId: 'v1', loop: true, muted: true })
  })

  it('saves and reads back which zone a "walks into a zone" reaction listens to', () => {
    const { project, sceneId, objectId } = setup()
    const next = addEditorRule(project, sceneId, objectId, { trigger: 'zoneEnter', zoneId: 'z1' }, { action: 'showCard', attachmentId: 'c1' }).project
    const rule = next.rules?.[0]
    expect(rule).toMatchObject({ triggers: ['zoneEnter'], zoneId: 'z1' })
    expect(rule && whenFromRule(rule)).toMatchObject({ trigger: 'zoneEnter', zoneId: 'z1' })
  })

  it('saves and reads back a "While there" sound', () => {
    const { project, sceneId, objectId } = setup()
    const next = addEditorRule(project, sceneId, objectId, { trigger: 'zoneEnter', zoneId: 'z1' }, { action: 'playAudio', assetId: 'roar', loop: true, whileThere: true }).project
    expect(next.rules?.[0].actions[0].params).toMatchObject({ loop: true, whileThere: true })
    expect(choiceFromAction(next.rules?.[0].actions[0], project)).toMatchObject({ action: 'playAudio', loop: true, whileThere: true })
  })
})