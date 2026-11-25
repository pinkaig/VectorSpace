/**
 * @file        builtInInteractions.ts
 * @author      Weian Ching
 * @brief       What an exhibit does in Play with no reaction set up: its info card
 *              (or, with no card, its video) shows when a visitor clicks it or
 *              reaches it on a tour. Also the "play its video" action.
 *
 * @responsibility
 * The viewport turns every click on a thing into a 'click' runtime event, in
 * Tap to go, Walk and Tour spots alike; arriving at a tour spot counts as a
 * click too. clickPanelFor() names the panel that click opens, so an info card
 * works as a hotspot as soon as it exists, without the student writing a rule.
 * Reactions the student adds still run as well (a rule that also opens the
 * card does not open it twice: panels are kept one per attachment).
 * registerMediaActions() adds the playMedia / stopMedia executors the
 * "play its video" reaction uses; the video opens in a pop-up card.
 *
 * @documentation
 * packages/project/src/capabilities.ts (video: playMedia, stopMedia).
 */
import type { ActionRegistry } from '../../packages/interaction/src/index'
import type { TextSystem } from '../../packages/text/src/index'
import type { CardMedia, InteractionRule, SceneObject, TextAttachment, VideoAttachment } from '../project/model'

const isCard = (item: NonNullable<SceneObject['attachments']>[number]): item is TextAttachment =>
  item.kind === 'text' && item.presentation.mode === 'card'

/** A video shown on its own: a card with the thing's name and only the video in it. */
export const videoPopup = (object: Pick<SceneObject, 'name'>, video: VideoAttachment, play?: CardMedia['play']): TextAttachment => ({
  id: `video:${video.id}`,
  kind: 'text',
  assetId: '',
  presentation: { mode: 'card', title: object.name, media: { kind: 'video', assetId: video.assetId, ...(play ? { play } : {}) } }, // a reaction's video starts playing; a plain click still waits for the visitor
})

/**
 * The id a card's own reaction, "someone clicks it, show its card", is saved under.
 * A new fact card saves that rule with it (saveObjectInfoCard); a card from an older save has none
 * until the student edits it, and until then the built-in click below shows the card.
 */
export const cardReactionId = (cardId: string): string => `card-click:${cardId}`

/** The card's own reaction once the student edited it: that rule, not the built-in click, shows the card. */
export const cardReaction = (rules: readonly InteractionRule[], cardId: string): InteractionRule | undefined =>
  rules.find((rule) => rule.id === cardReactionId(cardId))

/** A card's own reaction as it starts: "WHEN someone clicks it, THEN show this card". */
export const defaultCardReaction = (objectId: string, cardId: string): InteractionRule => ({
  id: cardReactionId(cardId),
  objectId,
  triggers: ['click'],
  actions: [{ kind: 'showPanel', params: { attachmentId: cardId } }],
})

/**
 * A card's own reaction the student has not changed. The card made it, not the student,
 * so mission to-dos about reactions don't count it, and Reset has nothing to undo.
 */
export const isUntouchedCardReaction = (rule: InteractionRule): boolean => {
  if (!rule.id.startsWith(cardReactionId(''))) return false
  const [action, ...more] = rule.actions
  const params = action?.params ?? {}
  return rule.triggers.length === 1 && rule.triggers[0] === 'click' && !rule.triggerParams && !rule.zoneId
    && !rule.firstTimeOnly && !rule.delaySeconds && rule.priority === undefined
    && more.length === 0 && action.kind === 'showPanel'
    && Object.keys(params).length === 1 && params.attachmentId === rule.id.slice(cardReactionId('').length)
}

/** The panel a click on this thing opens: its info card, else its video, else nothing. */
export const clickPanelFor = (object: SceneObject | undefined, rules: readonly InteractionRule[] = []): TextAttachment | undefined => {
  if (!object || object.visible === false || object.enabled === false) return undefined
  const card = object.attachments?.find(isCard)
  if (card) return cardReaction(rules, card.id) ? undefined : card
  const video = object.attachments?.find((item): item is VideoAttachment => item.kind === 'video')
  return video ? videoPopup(object, video) : undefined
}

/** The things in a room a visitor can interact with: a card, a video, or a reaction. Each gets a hotspot in Play. */
export const interactiveObjects = (objects: readonly SceneObject[], rules: readonly InteractionRule[]): SceneObject[] => {
  // "arrives in a room" and "closes a card" reactions start by themselves, so they give a thing no hotspot
  const reacts = new Set(rules.filter((rule) => rule.triggers.some((trigger) => trigger !== 'sceneStart' && trigger !== 'panelClosed')).map((rule) => rule.objectId))
  return objects.filter((object) => object.visible !== false && object.enabled !== false
    && (object.attachments?.some((item) => isCard(item) || item.kind === 'video') || reacts.has(object.id)))
}

/** The thing a pop-up belongs to: the one carrying its card, or its video. */
export const panelOwner = (objects: readonly SceneObject[], attachmentId: string): SceneObject | undefined =>
  objects.find((object) => object.attachments?.some((item) => item.id === attachmentId || `video:${item.id}` === attachmentId))

/**
 * playMedia opens the named video attachment in a pop-up; stopMedia closes it.
 * findVideo looks the attachment up in the live scene, as registerTextActions does.
 */
export const registerMediaActions = (
  registry: ActionRegistry,
  text: TextSystem,
  findVideo: (attachmentId: string) => { object: SceneObject; video: VideoAttachment } | undefined,
): void => {
  const target = (params: Record<string, unknown> | undefined) =>
    typeof params?.attachmentId === 'string' ? params.attachmentId : undefined

  registry.register('playMedia', (action, ctx) => {
    const attachmentId = target(action.params)
    const found = attachmentId ? findVideo(attachmentId) : undefined
    if (!found) {
      console.warn('[media] playMedia needs attachmentId naming a video attachment', action)
      return ctx.state
    }
    text.close({ attachmentId: `video:${found.video.id}` }) // the built-in click may have opened this video already, without the reaction's loop/sound
    const handle = text.open(videoPopup(found.object, found.video, { loop: action.params?.loop === true, muted: action.params?.muted === true })) // "Play it" and "Sound" from the reaction
    ctx.effects.add(() => handle.close())
    return ctx.state
  })

  registry.register('stopMedia', (action, ctx) => {
    const attachmentId = target(action.params)
    if (attachmentId) text.close({ attachmentId: `video:${attachmentId}` })
    return ctx.state
  })
}
