import { describe, expect, it } from 'vitest'
import { createActionRegistry, createEffectRegistry, createRuntimeState } from '../../packages/interaction/src/index'
import { TextLibrary, TextSystem } from '../../packages/text/src/index'
import { makeObject, type SceneObject, type TextAttachment, type VideoAttachment } from '../project/model'
import { cardReactionId, clickPanelFor, defaultCardReaction, isUntouchedCardReaction, interactiveObjects, panelOwner, registerMediaActions, videoPopup } from './builtInInteractions'

const card: TextAttachment = { id: 'att-card', kind: 'text', assetId: 'card-text', presentation: { mode: 'card', title: 'T-rex' } }
const video: VideoAttachment = { id: 'att-video', kind: 'video', assetId: 'media-clip' }
const thing = (attachments: SceneObject['attachments'], overrides: Partial<SceneObject> = {}): SceneObject =>
  ({ ...makeObject('cube', 0), id: 'obj', name: 'Dino', attachments, ...overrides })

describe('clickPanelFor', () => {
  it('opens the info card when the thing has one, even if it also has a video', () => {
    expect(clickPanelFor(thing([video, card]))).toBe(card)
  })

  it('opens the video in a pop-up when there is no card', () => {
    expect(clickPanelFor(thing([video]))).toEqual({
      id: 'video:att-video', kind: 'text', assetId: '',
      presentation: { mode: 'card', title: 'Dino', media: { kind: 'video', assetId: 'media-clip' } },
    })
  })

  it('opens nothing for a plain message panel, a hidden thing, or a thing with nothing attached', () => {
    const panel: TextAttachment = { ...card, presentation: { mode: 'panel' } }
    expect(clickPanelFor(thing([panel]))).toBeUndefined()
    expect(clickPanelFor(thing([card], { visible: false }))).toBeUndefined()
    expect(clickPanelFor(thing(undefined))).toBeUndefined()
    expect(clickPanelFor(undefined)).toBeUndefined()
  })
})

describe("the card's own reaction", () => {
  const rule = (id: string) => ({ id, objectId: 'obj', triggers: ['click'], actions: [{ kind: 'showPanel', params: { attachmentId: 'att-card' } }] })

  it('takes over from the built-in click once edited; any other reaction runs beside it', () => {
    expect(clickPanelFor(thing([card]), [rule('rule-1')])).toBe(card)
    expect(clickPanelFor(thing([card]), [rule(cardReactionId('att-card'))])).toBeUndefined()
  })
  it("tells a card's own reaction the student has not changed from one they have", () => {
    const own = defaultCardReaction('obj', 'att-card')
    expect(isUntouchedCardReaction(own)).toBe(true)
    expect(isUntouchedCardReaction({ ...own, firstTimeOnly: true })).toBe(false)
    expect(isUntouchedCardReaction({ ...own, delaySeconds: 2 })).toBe(false)
    expect(isUntouchedCardReaction({ ...own, triggers: ['zoneEnter'] })).toBe(false)
    expect(isUntouchedCardReaction({ ...own, actions: [{ kind: 'showPanel', params: { attachmentId: 'att-card', autoCloseMs: 5000 } }] })).toBe(false)
    expect(isUntouchedCardReaction({ ...own, id: 'rule-1' })).toBe(false)
  })
})

describe('hotspots', () => {
  it('marks things with a card, a video or a reaction, and nothing else', () => {
    const plain = thing(undefined, { id: 'plain' })
    const reacts = thing(undefined, { id: 'reacts' })
    const starts = thing(undefined, { id: 'starts' })
    const rules = [
      { id: 'a', objectId: 'reacts', triggers: ['click'], actions: [] },
      { id: 'b', objectId: 'starts', triggers: ['sceneStart'], actions: [] },
    ]
    const marked = interactiveObjects([plain, reacts, starts, thing([card], { id: 'card' }), thing([video], { id: 'video' }), thing([card], { id: 'hidden', visible: false })], rules)
    expect(marked.map((object) => object.id)).toEqual(['reacts', 'card', 'video'])
  })

  it('finds the thing a card or a video pop-up belongs to', () => {
    const objects = [thing([card]), thing([video], { id: 'v' })]
    expect(panelOwner(objects, 'att-card')?.id).toBe('obj')
    expect(panelOwner(objects, 'video:att-video')?.id).toBe('v')
    expect(panelOwner(objects, 'other')).toBeUndefined()
  })
})

describe('video pop-up in the text system', () => {
  it('opens as a card with only the video, no text asset needed', () => {
    const text = new TextSystem({ library: new TextLibrary([]) })
    const handle = text.open(videoPopup({ name: 'Dino' }, video))
    expect(handle.state).toBe('open')
    expect(text.store.getSnapshot().panels[0]).toMatchObject({ mode: 'card', title: 'Dino', media: { kind: 'video', assetId: 'media-clip' } })
  })

  it('playMedia opens it and stopMedia closes it', async () => {
    const text = new TextSystem({ library: new TextLibrary([]) })
    const registry = createActionRegistry()
    registerMediaActions(registry, text, (id) => (id === 'att-video' ? { object: thing([video]), video } : undefined))
    const ctx = { state: createRuntimeState('scene'), effects: createEffectRegistry() }
    await registry.execute({ kind: 'playMedia', params: { attachmentId: 'att-video' } }, ctx)
    expect(text.store.isOpen('video:att-video')).toBe(true)
    await registry.execute({ kind: 'stopMedia', params: { attachmentId: 'att-video' } }, ctx)
    expect(text.store.isOpen('video:att-video')).toBe(false)
  })
})
