import { expect, test, type APIRequestContext } from '@playwright/test'

// Assignment analytics, end to end: a real browser opens a published museum on the real API, and
// the teacher's numbers move. Everything else in tests/e2e runs with no API, so this one runs only
// when E2E_API_URL names one; the dev server must be built against the same API:
//
//   apps/api/.venv/Scripts/python apps/api/postman/run_local_api.py          (one terminal)
//   $env:E2E_API_URL="http://127.0.0.1:8000"; $env:VITE_API_URL=$env:E2E_API_URL
//   npx playwright test analytics --project=chromium                          (another)
//
// The museum is made through the API the way a class makes one (assign, hand in public, approve),
// with the dev logins run_local_api.py seeds (AUTH_DEV_BYPASS: the token is "dev|<login>").

const API = process.env.E2E_API_URL
test.skip(!API, 'needs E2E_API_URL (and VITE_API_URL) pointing at a running API')

const ROOM = 'scene-1'
// a whole saved project, as app/seed.py writes one: the visit page opens it with the real serializer
const SCENE = {
  schemaVersion: 1,
  id: 'e2e-analytics',
  name: 'e2e analytics',
  activeSceneId: ROOM,
  scenes: [{
    id: ROOM,
    name: 'Hall',
    objects: [],
    environmentId: 'env-highlight-exhibit',
    startCamera: { position: [7, 5.5, 8], target: [0, 0.7, 0] },
    layout: { x: 0, z: 0 },
  }],
}
const as = (login: string) => ({ Authorization: `Bearer dev|${login}` })

async function call<T>(request: APIRequestContext, method: 'GET' | 'POST', path: string, login: string, data?: unknown): Promise<T> {
  const reply = await request.fetch(`${API}/api/v1${path}`, { method, headers: as(login), data })
  expect(reply.ok(), `${method} ${path} -> ${reply.status()} ${await reply.text()}`).toBeTruthy()
  return (await reply.json()) as T
}

// a published museum shared "Anyone with the link" (the send dialog's default), owned by student1, in a class the teacher teaches
async function publishedMuseum(request: APIRequestContext) {
  const teacher = await call<{ class_ids: string[] }>(request, 'GET', '/me', 'teacher')
  const student = await call<{ id: string; class_ids: string[] }>(request, 'GET', '/me', 'student1')
  const classId = student.class_ids.find((id) => teacher.class_ids.includes(id))
  expect(classId, 'the seeded student is in one of the teacher\'s classes').toBeTruthy()
  const source = await call<{ id: string }>(request, 'POST', '/projects', 'teacher', { name: `e2e analytics ${Date.now()}`, class_id: classId })
  await call(request, 'POST', `/projects/${source.id}/versions`, 'teacher', { base_revision: 0, data: SCENE })
  const copy = await call<{ id: string; slug: string }>(request, 'POST', `/projects/${source.id}/assign`, 'teacher', { student_id: student.id })
  await call(request, 'POST', `/projects/${copy.id}/submit`, 'student1', { share_with: 'unlisted' })
  await call(request, 'POST', `/projects/${copy.id}/approve`, 'teacher', { grade: 'A' })
  return copy
}

interface Summary { visits: number; sessions: number; total_seconds: number; rooms_reached: Record<string, number> }

test('a visit to a published museum shows up in the teacher\'s numbers', async ({ page, request }) => {
  test.setTimeout(120_000) // the 3D page is large on a cold dev server
  const museum = await publishedMuseum(request)
  const before = await call<Summary>(request, 'GET', `/projects/${museum.id}/analytics/summary`, 'teacher')

  // what the visitor's page sends, and what the API answered
  const sent: { type: string; status: number }[] = []
  page.on('response', async (reply) => {
    if (!reply.url().endsWith('/api/v1/analytics/events')) return
    const body = reply.request().postDataJSON() as { event_type: string }
    sent.push({ type: body.event_type, status: reply.status() })
  })

  // signed out (no school account): anyone with the link may open it, and gets a session id for its events
  const visit = page.waitForResponse((reply) => reply.url().includes(`/api/v1/visit/${museum.slug}`))
  await page.goto(`/#/visit/${museum.slug}`)
  const opened = (await (await visit).json()) as { session_id: string }
  expect(opened.session_id).toMatch(/^[0-9a-f-]{36}$/)

  // the room is reached once it has loaded (the play session's startedRoom)
  await expect.poll(() => sent.filter((item) => item.type === 'room_reached'), { timeout: 60_000 })
    .toEqual([{ type: 'room_reached', status: 202 }])

  // stay a little, then leave the page: pagehide sends the visible time (keepalive)
  await page.waitForTimeout(2_500)
  await page.goto('about:blank')

  await expect.poll(async () => {
    const after = await call<Summary>(request, 'GET', `/projects/${museum.id}/analytics/summary`, 'teacher')
    return { visits: after.visits - before.visits, room: after.rooms_reached[ROOM] ?? 0, timed: after.total_seconds >= 2 }
  }, { timeout: 15_000 }).toEqual({ visits: 1, room: 1, timed: true })
})

test('the owner looking at their own museum is not counted', async ({ page, request }) => {
  test.setTimeout(120_000)
  const museum = await publishedMuseum(request)
  let posted = 0
  page.on('request', (sent) => { if (sent.url().endsWith('/api/v1/analytics/events')) posted += 1 })

  // the owner, signed in with the dev login (src/session/session.tsx keeps the role and the
  // "dev|" token in sessionStorage when there is no Auth0)
  await page.addInitScript(() => {
    sessionStorage.setItem('vectorspace-session-role', 'student')
    sessionStorage.setItem('vectorspace-session-token', 'dev|student1')
  })
  const visit = page.waitForResponse((reply) => reply.url().includes(`/api/v1/visit/${museum.slug}`))
  await page.goto(`/#/visit/${museum.slug}`)
  const opened = (await (await visit).json()) as { session_id: string }
  expect(opened.session_id).toBe('')

  await page.waitForTimeout(3_000)
  await page.goto('about:blank')
  expect(posted).toBe(0)
  const summary = await call<Summary>(request, 'GET', `/projects/${museum.id}/analytics/summary`, 'teacher')
  expect(summary.visits).toBe(0)
})
