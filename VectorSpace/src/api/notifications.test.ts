import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  bannerNotification,
  bannerText,
  dueLabel,
  getMyNotifications,
  markNotificationRead,
  markNotificationsSeen,
  notificationText,
  remindStudent,
  shareLink,
  toBellItems,
  whenLabel,
  type StudentNotification,
} from './notifications'

afterEach(() => vi.unstubAllGlobals())

// Wednesday 18 Nov 2026, 10:00 local time
const NOW = new Date(2026, 10, 18, 10, 0, 0)

const note = (kind: StudentNotification['kind'], extra: Partial<StudentNotification> = {}): StudentNotification => ({
  id: `${kind}-1`,
  kind,
  project_id: 'copy-1',
  submission_id: null,
  payload: { title: 'Dinosaur museum', teacher: 'Ms Tan', due: '2026-11-20' },
  created_at: new Date(2026, 10, 16, 9, 0).toISOString(), // Monday
  seen_at: null,
  read_at: null,
  ...extra,
})

describe('the words', () => {
  it('says when it happened', () => {
    expect(whenLabel(new Date(NOW.getTime() - 20_000).toISOString(), NOW)).toBe('Just now')
    expect(whenLabel(new Date(2026, 10, 18, 8, 0).toISOString(), NOW)).toBe('Today')
    expect(whenLabel(new Date(2026, 10, 16, 9, 0).toISOString(), NOW)).toBe('Monday')
    expect(whenLabel(new Date(2026, 10, 2, 9, 0).toISOString(), NOW)).toBe('2 Nov')
  })

  it('says when it is due', () => {
    expect(dueLabel('2026-11-20', NOW)).toBe('Friday')
    expect(dueLabel('2026-11-18', NOW)).toBe('today')
    expect(dueLabel('2026-12-01', NOW)).toBe('1 Dec')
  })

  it('words each kind like the prototype', () => {
    expect(notificationText(note('assigned'), NOW)).toEqual({
      title: 'Ms Tan gave you a new project: Dinosaur museum',
      meta: 'Monday · due Friday',
    })
    expect(notificationText(note('reminder'), NOW).title).toBe('Ms Tan sent you a reminder: Dinosaur museum (due Friday)')
    expect(notificationText(note('sent_back'), NOW)).toEqual({
      title: 'Ms Tan sent your Dinosaur museum back',
      meta: 'Monday · tap to see the comment',
    })
    const approved = note('approved', { payload: { title: 'Dinosaur museum', teacher: 'Ms Tan', grade: 'A' } })
    expect(notificationText(approved, NOW)).toEqual({
      title: 'Ms Tan approved your Dinosaur museum',
      meta: 'Monday · Grade A · tap to see feedback',
    })
  })

  it('still reads well with an empty payload', () => {
    expect(notificationText(note('assigned', { payload: {} }), NOW)).toEqual({
      title: 'Your teacher gave you a new project: project',
      meta: 'Monday',
    })
  })
})

describe('bell, banner and pop-up', () => {
  it('marks the rows not opened yet', () => {
    const items = toBellItems([note('assigned'), note('approved', { id: 'a2', read_at: '2026-11-18T00:00:00Z' })], NOW)
    expect(items.map((i) => [i.kind, i.unread])).toEqual([['assigned', true], ['approved', false]])
  })

  it('banners the newest review result not opened yet', () => {
    const opened = note('approved', { id: 'old', read_at: '2026-11-18T00:00:00Z' })
    const fresh = note('sent_back', { id: 'new' })
    expect(bannerNotification([note('assigned'), fresh, opened])?.id).toBe('new')
    expect(bannerNotification([note('reminder'), opened])).toBeNull()
  })

  it('does not bring back a send-back that a later approval replaced', () => {
    const approved = note('approved', { id: 'approved', read_at: '2026-11-18T00:00:00Z' })
    const sentBack = note('sent_back', { id: 'sent-back' })
    expect(bannerNotification([approved, sentBack])).toBeNull()
    // another project's unopened result still shows
    const other = note('sent_back', { id: 'other', project_id: 'copy-2' })
    expect(bannerNotification([approved, sentBack, other])?.id).toBe('other')
  })

  it('words the banner for each result', () => {
    expect(bannerText(note('sent_back'))).toEqual({
      text: 'Ms Tan sent your Dinosaur museum back with a comment.',
      button: 'See comment',
    })
    expect(bannerText(note('approved', { payload: { title: 'Dinosaur museum', teacher: 'Ms Tan', grade: 'A' } }))).toEqual({
      text: 'Ms Tan approved your Dinosaur museum. It is live!',
      button: 'See your grade',
    })
    expect(bannerText(note('approved')).button).toBe('See feedback')
  })

  it('builds the share link like the share pop-up', () => {
    expect(shareLink('dino-1a2b', { origin: 'https://vs.test', pathname: '/' })).toBe('https://vs.test/#/visit/dino-1a2b')
  })
})

describe('the routes', () => {
  const ok = (body: unknown, status = 200) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status })

  it('reads the feed, marks it seen, reads one and reminds', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ items: [], unseen: 0 }))
      .mockResolvedValueOnce(ok(undefined, 204))
      .mockResolvedValueOnce(ok(note('approved')))
      .mockResolvedValueOnce(ok({ already_sent: false }))
    vi.stubGlobal('fetch', fetchMock)
    const token = async () => 'token'

    expect(await getMyNotifications(token, 'http://api')).toEqual({ items: [], unseen: 0 })
    await markNotificationsSeen(token, 'http://api')
    await markNotificationRead(token, 'n-1', 'http://api')
    expect(await remindStudent(token, 'copy-1', 'http://api')).toEqual({ already_sent: false })

    const calls = fetchMock.mock.calls.map(([url, init]) => [url, (init as RequestInit).method ?? 'GET'])
    expect(calls).toEqual([
      ['http://api/api/v1/me/notifications', 'GET'],
      ['http://api/api/v1/me/notifications/seen', 'POST'],
      ['http://api/api/v1/me/notifications/n-1/read', 'POST'],
      ['http://api/api/v1/projects/copy-1/remind', 'POST'],
    ])
  })
})
