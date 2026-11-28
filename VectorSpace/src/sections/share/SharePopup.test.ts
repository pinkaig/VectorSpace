import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ShareWith } from '../../api/projects'
import { deserializeProject } from '../../project/serializer'
import { SharePopup } from './SharePopup'

const project = deserializeProject(JSON.stringify({
  schemaVersion: 1,
  id: 'share-test',
  name: 'My museum',
  activeSceneId: 'scene-1',
  scenes: [{ id: 'scene-1', name: 'Hall', objects: [] }],
}))

const render = (shareWith: ShareWith | null) =>
  renderToStaticMarkup(createElement(SharePopup, {
    project,
    status: 'draft',
    sharing: { reviewStatus: null, shareWith, reviewComment: null, reviewGrade: null, teacherName: null, slug: null },
    needsReview: true,
    busy: false,
    error: null,
    onSend: () => undefined,
    onSendUpdate: () => undefined,
    onWithdraw: () => undefined,
    onClose: () => undefined,
  }))

// the radio button that starts ticked
const ticked = (html: string) => html.match(/<input[^>]*name="share-visibility"[^>]*>/g)
  ?.find((input) => input.includes('checked'))?.match(/value="([a-z_]+)"/)?.[1]

describe('SharePopup: who can visit', () => {
  // the team's choice (28 Nov): class only unless the student opens it up; "Anyone with the link"
  // is one click away for a museum meant for family and friends
  it('starts on "My class only"', () => {
    expect(ticked(render(null))).toBe('sign_in_only')
  })

  it('keeps the choice the student made last time', () => {
    expect(ticked(render('unlisted'))).toBe('unlisted')
    expect(ticked(render('public'))).toBe('public')
  })
})
