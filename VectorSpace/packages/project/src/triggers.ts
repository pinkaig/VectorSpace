/**
 * @file        triggers.ts
 * @project     VectorSpace
 * @author      Chloe Lau Rey En
 * @brief       Shared list of reaction triggers (WHEN): the student-facing text from the updated
 *              prototype, each trigger's follow-up question, and whether it is built yet.
 *              The editor pickers and rule summaries read from here.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */

// 'ready' = students can pick it, 'soon' = shown greyed "coming soon", 'internal' = runtime only, never in the picker
export type TriggerStatus = 'ready'|'soon'|'internal'

export interface TriggerFollowUp {
    question: string
    // key string in rule.triggerParams; null = shown in the UI but not saved yet
    param: string | null
}

export interface TriggerInfo {
    label: string
    description: string
    status: TriggerStatus
    // true = fires for every rule whose owner is in the room
    roomWide: boolean
    followUp: TriggerFollowUp | null
}

// Labels and descriptions taken from latest prototype
export const TRIGGERS = {
  click: {
    label: 'someone clicks it',
    description: 'A visitor taps or clicks this object',
    status: 'ready',
    roomWide: false,
    followUp: null,
  },
  zoneEnter: {
    label: 'someone walks into a zone',
    description: 'Make zones with the Zone tool',
    status: 'ready',
    roomWide: true,
    followUp: { question: 'Which zone?', param: null }, // saved as the rule's own zoneId, not in triggerParams
  },
  sceneStart: {
    label: 'someone arrives in a room',
    description: 'As soon as a visitor walks into the room',
    status: 'ready',
    roomWide: true,
    followUp: { question: 'Which room?', param: null }, // only the object's own room for now, so nothing to save
  },
  timePassed: {
    label: 'some time passes',
    description: 'After a number of seconds you choose',
    status: 'soon',
    roomWide: true,
    followUp: { question: 'How long?', param: null },
  },
  lookAt: {
    label: 'someone looks at it',
    description: 'A visitor turns to face this object',
    status: 'soon',
    roomWide: false,
    followUp: { question: 'For how long?', param: null },
  },
  panelClosed: {
    label: 'someone closes a card',
    description: 'A visitor closes an info card',
    status: 'ready',
    roomWide: true,
    followUp: { question: 'Which card?', param: 'cardId' }, // dispatcher filters on triggerParams.cardId
  },
  zoneExit: {
    label: 'someone walks out of a zone',
    description: 'A visitor leaves a zone',
    status: 'internal', // not in the 3.05 picker, but the dispatcher supports it
    roomWide: true,
    followUp: null,
  },
  panelOpened: {
    label: 'someone opens a card',
    description: 'A visitor opens an info card',
    status: 'internal', // not in the 3.05 picker, but the dispatcher supports it
    roomWide: true,
    followUp: null,
  },
} as const satisfies Record<string, TriggerInfo>

export type TriggerName = keyof typeof TRIGGERS

// WHEN picker order
export const WHEN_PICKER: readonly TriggerName[] = [
    'click',
    'zoneEnter',
    'sceneStart',
    'timePassed',
    'lookAt',
    'panelClosed',
]


// lets old or unknown trigger strings in saved projects be checked safely
export function isTriggerName(value: string): value is TriggerName {
  return Object.prototype.hasOwnProperty.call(TRIGGERS, value)
}

// summary text for a saved rule; unknown triggers still get readable text instead of crashing
export function triggerLabel(value: string): string {
  return isTriggerName(value) ? TRIGGERS[value].label : 'something happens'
}