/**
 * @file        triggers.test.ts
 * @project     VectorSpace
 * @author      Chloe Lau Rey En
 * @brief       Tests for the shared reaction trigger list.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
import { describe, expect, it } from 'vitest'
import { TRIGGERS, WHEN_PICKER, isTriggerName, triggerLabel } from './triggers'

describe('triggers', () => {
  it('lists the six V3.05 WHEN options in prototype order', () => {
    expect(WHEN_PICKER).toEqual(['click', 'zoneEnter', 'sceneStart', 'timePassed', 'lookAt', 'panelClosed']) // locks the 3.05 order
  })

  it('never puts internal triggers in the picker', () => {
    expect(WHEN_PICKER.some((name) => TRIGGERS[name].status === 'internal')).toBe(false) // zoneExit/panelOpened stay hidden
  })

  it('marks only the built triggers as ready', () => {
    const ready = WHEN_PICKER.filter((name) => TRIGGERS[name].status === 'ready') // what students can pick today
    expect(ready).toEqual(['click', 'zoneEnter', 'sceneStart', 'panelClosed']) // update when a trigger gets built
  })

  it('saves the card id for card-closed rules', () => {
    expect(TRIGGERS.panelClosed.followUp?.param).toBe('cardId') // must match what the dispatcher reads
  })

  it('recognises known trigger names only', () => {
    expect(isTriggerName('click')).toBe(true)
    expect(isTriggerName('toString')).toBe(false) // inherited keys must not count
    expect(isTriggerName('teleport')).toBe(false) // made-up names are rejected
  })

  it('gives readable text for unknown triggers', () => {
    expect(triggerLabel('sceneStart')).toBe('someone arrives in a room') // known trigger uses its 3.05 label
    expect(triggerLabel('teleport')).toBe('something happens') // unknown trigger still reads fine
  })
})