import { describe, expect, it } from 'vitest'
import type { ProjectData } from '../project/model'
import { cardOwners } from './useVisitTracker'

// only the fields cardOwners reads
const project = {
  scenes: [
    { id: 'hall', objects: [
      { id: 'trex', name: 'T. rex', attachments: [
        { id: 'card-1', kind: 'text', assetId: 'text-1', presentation: { mode: 'card' } },
        { id: 'sign-1', kind: 'text', assetId: 'text-2', presentation: { mode: 'sign' } },
      ] },
      { id: 'wall', name: 'Wall' },
    ] },
    { id: 'gallery', objects: [
      { id: 'tv', name: 'TV', attachments: [{ id: 'clip-1', kind: 'video', assetId: 'video-1' }] },
    ] },
  ],
} as unknown as ProjectData

describe('cardOwners', () => {
  it('maps every card and video pop-up to its object, by the id its panel opens under, in every room', () => {
    expect(Object.fromEntries(cardOwners(project))).toEqual({ 'card-1': 'trex', 'video:clip-1': 'tv' })
  })
})
