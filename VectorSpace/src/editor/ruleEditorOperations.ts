/**
 * @file        ruleEditorOperations.ts
 * @project     Spatial Experience Builder
 * @author      Chloe Lau Rey En
 * @brief       Editor adapters that build When-Do rules from the author's choices and add, update
 *              and remove them through the authoring engine
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import type { ActionSpec, InteractionRule, TriggerName } from '@vectorspace/project'
import { addObjectRule, ObjectOperationError, removeRule, updateRule, type RuleOperationResult } from '@vectorspace/authoring-engine'
import { playAudioAction } from '../../packages/audio/src/index'
import { cloneProject, type ProjectData } from '../project/model'
import { audioAssetCatalog } from '../content/audioAssets'
import { changeColorAction } from '../viewport/actions/changeColorActionBuilder'

// what the author picked in the "then" picker, together with the setting that action needs
export type ReactionChoice =
  | { action: 'changeColor'; color: number }
  | { action: 'playAudio'; assetId: string; loop?: boolean; volume?: number; whileThere?: boolean } // loop = "Play it: On repeat"; volume = Quiet/Normal/Loud; whileThere = "Play it: While there" (zone reactions)
  | { action: 'showText'; message: string }
  // an info card or a video is an attachment on the object; the rule points at it by id,
  // so editing the card later changes what the rule shows (Weian Ching)
  | { action: 'showCard'; attachmentId: string; autoCloseMs?: number } // autoCloseMs = "Card closes: After 5s"; absent = Tap X
  | { action: 'playVideo'; attachmentId: string; loop?: boolean; muted?: boolean } // loop = "Play it: On repeat"; muted = "Sound: Muted"

// old name kept so existing callers keep compiling; new code uses ReactionChoice
export type ClickRuleChoice = ReactionChoice

// what the author picked in the "when" picker: the trigger plus its follow-up answer, if it has one
export interface ReactionWhen {
  trigger: TriggerName // one name from the shared list in packages/project/src/triggers.ts
  triggerParams?: Record<string, unknown> // e.g. { cardId } for "someone closes a card"
  firstTimeOnly?: boolean // "How often": true = First time, absent/false = Every time
  delaySeconds?: number // "Wait first", in seconds; absent or 0 = straight away
  zoneId?: string // "Which zone?" for "Someone who walks into a zone"; saved as the rule's own zoneId, which the dispatcher already matches
}

// every text asset the editor creates starts with this, so clean-up can tell them from hand-authored ones
const MESSAGE_ASSET_PREFIX = 'message-'

// the most characters a message can hold, far below the 64 KB the project file allows per text asset
export const MAX_MESSAGE_LENGTH = 1000

// turns the author's choice into a real action with the typed builders, so params always match their executors
const buildAction = (objectId: string, choice: ReactionChoice, textAssetId: string): ActionSpec => {
  if (choice.action === 'changeColor') return changeColorAction(objectId, choice.color)
  // showPanel opens a panel straight from a text asset's id, so the rule needs no attachment
  if (choice.action === 'showText') return { kind: 'showPanel', params: { assetId: textAssetId } }
  if (choice.action === 'showCard') return { kind: 'showPanel', params: { attachmentId: choice.attachmentId, ...(choice.autoCloseMs ? { autoCloseMs: choice.autoCloseMs } : {}) } } // the text executor already reads autoCloseMs
  if (choice.action === 'playVideo') return { kind: 'playMedia', params: { attachmentId: choice.attachmentId, ...(choice.loop ? { loop: true } : {}), ...(choice.muted ? { muted: true } : {}) } } // playMedia reads both now; defaults left out
  // play the sound on the channel its catalog entry suggests, the same way the audio demo's rules do
  const asset = audioAssetCatalog.find((item) => item.assetId === choice.assetId)
  const action = playAudioAction(choice.assetId, {
    ...(asset ? { channel: asset.defaultChannel } : {}),
    ...(choice.loop ? { loop: true } : {}), // only written when On repeat, so Once rules keep their old shape
    ...(choice.volume !== undefined ? { volume: choice.volume } : {}), // the audio executor already reads volume
  })

  return choice.whileThere ? { ...action, params: { ...action.params, whileThere: true } } : action // the audio builder drops options it doesn't know, so whileThere is added after
}

// builds the rule itself, shared by add and update so both write exactly the same shape
const buildRule = (id: string, objectId: string, when: ReactionWhen, choice: ReactionChoice, textAssetId: string): InteractionRule => ({
  id,
  objectId,
  triggers: [when.trigger], // one trigger per reaction, as the WHEN picker allows one
  ...(when.triggerParams ? { triggerParams: when.triggerParams } : {}), // left out when there's no follow-up, so old saves look the same
  ...(when.firstTimeOnly ? { firstTimeOnly: true } : {}), // left out for Every time, the old behaviour
  ...(when.delaySeconds ? { delaySeconds: when.delaySeconds } : {}), // left out for 0s
  ...(when.zoneId ? { zoneId: when.zoneId } : {}), // only zone reactions have one, so other rules keep their old shape
  actions: [buildAction(objectId, choice, textAssetId)],
})

// a fresh message asset id; random so no two messages share one, because loading rejects duplicate text asset ids
const newMessageId = () => `${MESSAGE_ASSET_PREFIX}${crypto.randomUUID()}`

// builds a "when <trigger>, do the chosen action" rule for one object and adds it to a copy of the project
// a "show text" choice also saves its message as a new text asset in the same copy, so one undo removes both
export const addEditorRule = (project: ProjectData, sceneId: string, objectId: string, when: ReactionWhen, choice: ReactionChoice, ruleId: string = crypto.randomUUID()): RuleOperationResult => {
  const textAssetId = newMessageId()
  let base = project
  if (choice.action === 'showText') {
    base = cloneProject(project) // copy first, because the message asset is added before the rule
    base.textAssets = [...(base.textAssets ?? []), { assetId: textAssetId, name: 'Message', format: 'plain', lang: 'en', content: choice.message }]
  }
  // a random id so no two rules share one, because loading rejects duplicate ids; only a card's
  // own reaction passes one in (cardReactionId), which is unique to that card
  return addObjectRule(base, { sceneId, objectId, rule: buildRule(ruleId, objectId, when, choice, textAssetId) })
}

// the old click-only entry point, kept so current callers work until the Reactions tab moves to addEditorRule
export const addEditorClickRule = (project: ProjectData, sceneId: string, objectId: string, choice: ReactionChoice): RuleOperationResult =>
  addEditorRule(project, sceneId, objectId, { trigger: 'click' }, choice)

// the text asset ids a rule's showPanel actions open
const shownTextAssetIds = (rule: InteractionRule): string[] =>
  rule.actions.flatMap((action) => (action.kind === 'showPanel' && typeof action.params?.assetId === 'string' ? [action.params.assetId] : []))

// drops editor-made message assets that no rule in the project opens any more
const dropOrphanMessages = (result: RuleOperationResult, candidates: string[]): RuleOperationResult => {
  const stillShown = new Set((result.project.rules ?? []).flatMap(shownTextAssetIds))
  const orphans = new Set(candidates.filter((id) => id.startsWith(MESSAGE_ASSET_PREFIX) && !stillShown.has(id))) // only ours, only unused
  if (orphans.size > 0) result.project.textAssets = (result.project.textAssets ?? []).filter((asset) => !orphans.has(asset.assetId))
  return result
}

/**
 * Changes a saved reaction's WHEN and THEN in place, as one project copy so one undo restores it.
 * A message reaction keeps its own message asset (its text is updated); switching away from
 * "show text" removes the message it no longer shows. Same clean-up rule as removeEditorRule.
 */
export const updateEditorRule = (project: ProjectData, ruleId: string, when: ReactionWhen, choice: ReactionChoice): RuleOperationResult => {
  const old = (project.rules ?? []).find((rule) => rule.id === ruleId)
  if (!old || !old.objectId) throw new ObjectOperationError(`Rule "${ruleId}" was not found`) // editor reactions always belong to an object
  const oldMessages = shownTextAssetIds(old).filter((id) => id.startsWith(MESSAGE_ASSET_PREFIX))
  const base = cloneProject(project)
  let textAssetId = oldMessages[0] ?? newMessageId() // reuse the reaction's own message, or make one
  if (choice.action === 'showText') {
    const existing = (base.textAssets ?? []).find((asset) => asset.assetId === textAssetId)
    if (existing) existing.content = choice.message // same asset, new words
    else base.textAssets = [...(base.textAssets ?? []), { assetId: textAssetId, name: 'Message', format: 'plain', lang: 'en', content: choice.message }]
  } else {
    textAssetId = '' // not used for other actions; the old message is cleaned up below
  }
  const result = updateRule(base, { ruleId, rule: buildRule(ruleId, old.objectId, when, choice, textAssetId) })
  return dropOrphanMessages(result, oldMessages)
}

/**
 * Removes a rule and the message it showed, as one project copy so one undo restores both.
 *
 * CURRENT-DESIGN CLEAN-UP, re-check when text changes: this only holds while a message is
 * owned by the one rule that shows it (the editor makes a fresh asset per rule). It deletes
 * only editor-made assets ('message-' ids) that no other rule opens. If messages become
 * reusable, are picked from a library, gain attachments, variants or other display modes,
 * or anything else starts to reference them, this must be reviewed or it may delete content
 * still in use (or leave orphans behind).
 */
export const removeEditorRule = (project: ProjectData, ruleId: string): RuleOperationResult => {
  const removed = (project.rules ?? []).find((rule) => rule.id === ruleId)
  const result = removeRule(project, { ruleId })
  if (!removed) return result
  return dropOrphanMessages(result, shownTextAssetIds(removed))
}

// reads a saved rule's WHEN, How often and Wait first back into the picker's terms, so Edit opens with them filled in
export const whenFromRule = (rule: InteractionRule): { trigger: string; triggerParams?: Record<string, unknown>; firstTimeOnly?: boolean; delaySeconds?: number; zoneId?: string } => ({
  trigger: rule.triggers[0] ?? '', // a string, because old or hand-made saves may hold a name the picker doesn't know
  ...(rule.triggerParams ? { triggerParams: rule.triggerParams } : {}),
  ...(rule.firstTimeOnly ? { firstTimeOnly: true } : {}), // so Edit shows First time again
  ...(rule.delaySeconds ? { delaySeconds: rule.delaySeconds } : {}), // so Edit shows the saved wait
  ...(rule.zoneId ? { zoneId: rule.zoneId } : {}), // so Edit shows the saved zone
})

// reads a saved action back into the THEN picker's terms; null for an action the picker can't show
export const choiceFromAction = (action: ActionSpec | undefined, project: Pick<ProjectData, 'textAssets'>): ReactionChoice | null => { // only the messages are read
  const params = action?.params ?? {}
  if (action?.kind === 'showPanel' && typeof params.attachmentId === 'string') {
    return { action: 'showCard', attachmentId: params.attachmentId, ...(typeof params.autoCloseMs === 'number' ? { autoCloseMs: params.autoCloseMs } : {}) } // so Edit shows After 5s again
  }
  if (action?.kind === 'showPanel' && typeof params.assetId === 'string') {
    const message = (project.textAssets ?? []).find((asset) => asset.assetId === params.assetId)?.content // the words live in the text asset
    return { action: 'showText', message: message ?? '' }
  }
  if (action?.kind === 'playMedia' && typeof params.attachmentId === 'string') {
    return { action: 'playVideo', attachmentId: params.attachmentId, ...(params.loop === true ? { loop: true } : {}), ...(params.muted === true ? { muted: true } : {}) } // so Edit shows the saved Play it / Sound
  }
  if (action?.kind === 'playAudio' && typeof params.assetId === 'string') {
    return {
      action: 'playAudio',
      assetId: params.assetId,
      ...(params.loop === true ? { loop: true } : {}), // so Edit shows On repeat again
      ...(typeof params.volume === 'number' ? { volume: params.volume } : {}), // so Edit shows the saved volume
      ...(params.whileThere === true ? { whileThere: true } : {}), // so Edit shows While there again
    }
  }
  if (action?.kind === 'changeColor' && typeof params.color === 'number') return { action: 'changeColor', color: params.color }
  return null // unknown or malformed: the editor shows its label but can't refill the picker
}