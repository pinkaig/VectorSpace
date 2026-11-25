/**
 * Text-system dev surface (text-system.md build step 6), executable form.
 *
 * Seeds the browser draft with fixtures/text-demo-project.json — the same
 * file a human can load through the editor's Import JSON button — and
 * automates the design doc's manual checks: a rule-opened panel renders
 * markdown-lite as safe DOM, a deliberately hostile text (script tag, HTML,
 * javascript: link, deep nesting) renders as inert literal text with no
 * dialog and no link, a modal panel stacks on top, and Escape closes panels
 * one by one before it exits the simulation.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { openEditor } from '../openEditor'

const demoProject = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixtures/text-demo-project.json', import.meta.url)), 'utf8'),
) as Record<string, unknown>

test('rule-driven text panels render safely and close on Escape in order', async ({ page }) => {
  // fail loudly if the hostile text ever executes: no native dialog may open
  page.on('dialog', (dialog) => {
    throw new Error(`hostile text executed script: ${dialog.message()}`)
  })
  await page.addInitScript((project) => {
    localStorage.setItem('vectorspace-project-v1', JSON.stringify(project))
  }, demoProject)

  await openEditor(page)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.getByText('Playing · exactly what visitors will see')).toBeVisible()

  // sceneStart rule: the welcome panel opens with parsed markdown-lite
  const welcome = page.getByRole('dialog', { name: 'Welcome' })
  await expect(welcome).toBeVisible()
  await expect(welcome.locator('strong')).toHaveText('exhibition')
  const guideLink = welcome.getByRole('link', { name: 'guide' })
  await expect(guideLink).toHaveAttribute('href', 'https://example.org/guide')
  await expect(guideLink).toHaveAttribute('target', '_blank')
  await expect(guideLink).toHaveAttribute('rel', 'noopener noreferrer')

  // zoneEnter rule (componentId alias, modal: true): the hostile panel stacks on top
  const hostile = page.getByRole('dialog', { name: 'Hostile Input' })
  await expect(hostile).toBeVisible()
  await expect(hostile).toHaveAttribute('aria-modal', 'true')
  await expect(page.locator('.text-panel-backdrop')).toBeVisible()

  // the hostile content is literal text: markup visible as characters,
  // nothing parsed into elements, the javascript: link reduced to its label
  await expect(hostile.getByText("<script>alert('xss')</script>")).toBeVisible()
  await expect(hostile.getByText("<img src=x onerror=alert('xss')>")).toBeVisible()
  // the URL scan ends at the first ')' inside javascript:alert('xss'), so the
  // label plus the leftover paren render as plain text — the URL itself is gone
  await expect(hostile.getByText('click me) must stay inert')).toBeVisible()
  await expect(hostile.locator('script, img, a')).toHaveCount(0)

  // Escape closes panels top-down, then exits the simulation
  await page.keyboard.press('Escape')
  await expect(hostile).toBeHidden()
  await expect(welcome).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(welcome).toBeHidden()
  await expect(page.getByText('Playing · exactly what visitors will see')).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
})

test('an info card shows its media slot (unavailable offline), ignores clicks elsewhere, and closes on its X', async ({ page }) => {
  // the same demo project, with the welcome panel turned into a card and only its start rule kept
  const project = structuredClone(demoProject) as { rules: { id: string }[]; scenes: { objects: { attachments?: { id: string; presentation?: Record<string, unknown> }[] }[] }[] }
  project.rules = project.rules.filter((rule) => rule.id === 'rule-welcome-on-start')
  const welcomeAttachment = project.scenes[0].objects.flatMap((object) => object.attachments ?? []).find((item) => item.id === 'att-welcome')!
  welcomeAttachment.presentation = { mode: 'card', title: 'Welcome', media: { kind: 'image', assetId: 'media-hall', caption: 'The main hall', alt: 'The main hall of the museum' } }
  await page.addInitScript((value) => {
    localStorage.setItem('vectorspace-project-v1', JSON.stringify(value))
  }, project)

  await openEditor(page)
  await page.getByRole('button', { name: 'Play', exact: true }).click()

  const card = page.getByRole('dialog', { name: 'Welcome' })
  await expect(card).toBeVisible()
  await expect(card).toHaveClass(/text-card/)
  // no media server in this build, so the slot shows its fallback and still keeps the caption
  await expect(card.getByRole('status')).toHaveText('Image unavailable')
  await expect(card.getByText('The main hall', { exact: true })).toBeVisible()

  // a press anywhere else, or any key but Escape, no longer closes it
  await page.mouse.click(20, 300)
  await page.keyboard.press('Enter')
  await expect(card).toBeVisible()

  await card.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(card).toBeHidden()
  await expect(page.getByText('Playing · exactly what visitors will see')).toBeVisible()
})

test('an info card shows by itself when a tour reaches its exhibit, with no reaction set up', async ({ page }) => {
  const project = structuredClone(demoProject) as { rules: unknown[]; scenes: { objects: { attachments?: { id: string; presentation?: Record<string, unknown> }[] }[] }[] }
  project.rules = []
  const welcomeAttachment = project.scenes[0].objects.flatMap((object) => object.attachments ?? []).find((item) => item.id === 'att-welcome')!
  welcomeAttachment.presentation = { mode: 'card', title: 'Welcome' }
  await page.addInitScript((value) => {
    localStorage.setItem('vectorspace-project-v1', JSON.stringify(value))
  }, project)

  await openEditor(page)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.getByText('Playing · exactly what visitors will see')).toBeVisible()
  // nothing opens on its own: there is no rule
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: 'Tour spots' }).click()
  await page.getByRole('button', { name: 'Next spot' }).click()
  await expect(page.getByRole('dialog', { name: 'Welcome' })).toBeVisible({ timeout: 10_000 })
})

// The centre of the hotspot dot's red on the 3D canvas, in page pixels, or null when none is drawn.
const findHotspotDot = async (page: Page) => {
  const canvas = page.locator('.play-stage canvas').first()
  const box = await canvas.boundingBox()
  if (!box) return null
  const png = (await canvas.screenshot()).toString('base64')
  const found = await page.evaluate(async (data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const scratch = document.createElement('canvas')
    scratch.width = image.width
    scratch.height = image.height
    const ctx = scratch.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const pixels = ctx.getImageData(0, 0, image.width, image.height).data
    let sumX = 0, sumY = 0, count = 0
    for (let at = 0; at < pixels.length; at += 4) {
      // the dot's red, #E0436B
      if (Math.abs(pixels[at] - 0xe0) < 20 && Math.abs(pixels[at + 1] - 0x43) < 25 && Math.abs(pixels[at + 2] - 0x6b) < 25) {
        sumX += (at / 4) % image.width
        sumY += Math.floor(at / 4 / image.width)
        count++
      }
    }
    return count > 50 ? { x: sumX / count, y: sumY / count, width: image.width } : null
  }, png)
  if (!found) return null
  const ratio = box.width / found.width
  return { x: box.x + found.x * ratio, y: box.y + found.y * ratio }
}

test('a hotspot opens the card beside its thing, and the card is listed as an editable reaction', async ({ page }) => {
  const project = structuredClone(demoProject) as { rules: unknown[]; scenes: { zones: unknown[]; objects: { attachments?: { id: string; presentation?: Record<string, unknown> }[] }[] }[] }
  project.rules = []
  project.scenes[0].zones = []
  Object.assign(project.scenes[0], { startCamera: { position: [0, 1.6, 4], target: [0, 1.2, 0] } }) // facing the thing
  const thing = project.scenes[0].objects[0]
  Object.assign(thing, { transform: { position: [0, 0.55, -4], rotation: [0, 0, 0], scale: [1, 1, 1] } }) // Play starts in the middle of the room
  thing.attachments = thing.attachments!.filter((item) => item.id === 'att-welcome')
  thing.attachments[0].presentation = { mode: 'card', title: 'Meet the T-rex' }
  await page.addInitScript((value) => {
    localStorage.setItem('vectorspace-project-v1', JSON.stringify(value))
  }, project)

  await openEditor(page)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  // the hotspot is a dot drawn in the 3D room (playHotspots.ts): find it on the canvas and click it
  const hotspot = await findHotspotDot(page)
  expect(hotspot).not.toBeNull()
  await page.mouse.click(hotspot!.x, hotspot!.y)
  const card = page.getByRole('dialog', { name: 'Meet the T-rex' })
  await expect(card).toBeVisible()
  await expect(card).toHaveAttribute('data-side', /left|right/)
  expect(await findHotspotDot(page)).toBeNull() // the hint goes while its card is open
  await card.getByRole('button', { name: 'Look closer' }).click()
  await page.waitForTimeout(2500)
  await expect(card).toBeInViewport({ ratio: 1 })
  await card.getByRole('button', { name: 'Close', exact: true }).click()
  await expect.poll(async () => (await findHotspotDot(page)) !== null).toBe(true) // and comes back once it closes
  await page.keyboard.press('Escape')

  // editor: the card is reaction 1; changing it saves a rule that replaces the built-in click
  await page.locator('.Tutorial-steps button').nth(2).click()
  await page.getByRole('button', { name: /Reaction 1: when someone clicks it, then show a card/ }).click()
  await page.getByRole('button', { name: 'After 5s' }).click()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('vectorspace-project-v1')), { timeout: 10_000 }).toContain('card-click:att-welcome')
  await expect(page.getByRole('button', { name: 'Reset' })).toBeVisible()
})

test('rules switch a hotspot off and on (hideHotspot / showHotspot)', async ({ page }) => {
  const project = structuredClone(demoProject) as { rules: unknown[]; scenes: { zones: unknown[]; objects: { id: string; attachments?: { id: string; presentation?: Record<string, unknown> }[] }[] }[] }
  // off as the room starts, back on 3 seconds later
  project.rules = [
    { id: 'hide-on-start', triggers: ['sceneStart'], actions: [{ kind: 'hideHotspot', params: { objectId: 'sign-welcome' } }] },
    { id: 'show-later', triggers: ['sceneStart'], delaySeconds: 3, actions: [{ kind: 'showHotspot', params: { objectId: 'sign-welcome' } }] },
  ]
  project.scenes[0].zones = []
  Object.assign(project.scenes[0], { startCamera: { position: [0, 1.6, 4], target: [0, 1.2, 0] } })
  const thing = project.scenes[0].objects[0]
  Object.assign(thing, { transform: { position: [0, 0.55, -4], rotation: [0, 0, 0], scale: [1, 1, 1] } })
  thing.attachments = thing.attachments!.filter((item) => item.id === 'att-welcome')
  thing.attachments[0].presentation = { mode: 'card', title: 'Meet the T-rex' }
  await page.addInitScript((value) => {
    localStorage.setItem('vectorspace-project-v1', JSON.stringify(value))
  }, project)

  await openEditor(page)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await page.waitForTimeout(1200)
  expect(await findHotspotDot(page)).toBeNull()
  await expect.poll(async () => (await findHotspotDot(page)) !== null, { timeout: 8000 }).toBe(true)
})

test('a card a rule opens offers Look closer even when its thing is behind the visitor, and waits at the edge while it is out of sight', async ({ page }) => {
  const project = structuredClone(demoProject) as { rules: unknown[]; scenes: { zones: unknown[]; objects: { id: string; attachments?: { id: string; presentation?: Record<string, unknown> }[] }[] }[] }
  project.rules = [{ id: 'card-on-start', triggers: ['sceneStart'], actions: [{ kind: 'showPanel', params: { attachmentId: 'att-welcome' } }] }]
  project.scenes[0].zones = []
  Object.assign(project.scenes[0], { startCamera: { position: [0, 1.6, 4], target: [0, 1.2, 0] } })
  const thing = project.scenes[0].objects[0]
  Object.assign(thing, { transform: { position: [0, 0.55, 5], rotation: [0, 0, 0], scale: [1, 1, 1] } }) // behind the visitor
  thing.attachments = thing.attachments!.filter((item) => item.id === 'att-welcome')
  thing.attachments[0].presentation = { mode: 'card', title: 'Meet the T-rex' }
  await page.addInitScript((value) => {
    localStorage.setItem('vectorspace-project-v1', JSON.stringify(value))
  }, project)

  await openEditor(page)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  const card = page.getByRole('dialog', { name: 'Meet the T-rex' })
  await expect(card).toBeVisible()
  await expect(card).not.toHaveAttribute('data-side', /.+/) // its thing hasn't been seen: the usual place
  await card.getByRole('button', { name: 'Look closer' }).click()
  await expect(card).toHaveAttribute('data-side', /left|right/, { timeout: 8000 }) // walked round to face it
  await expect(card).not.toHaveAttribute('data-away', /.*/)

  // look the other way: the card waits at its screen edge, with no pointer
  await page.waitForTimeout(2500)
  const canvas = await page.locator('.play-stage canvas').first().boundingBox()
  const from = { x: canvas!.x + canvas!.width * 0.75, y: canvas!.y + canvas!.height * 0.5 } // clear of the card
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 30; step++) await page.mouse.move(from.x - step * 25, from.y)
  await page.mouse.up()
  await expect(card).toHaveAttribute('data-away', '')
  const side = await card.getAttribute('data-side')
  const box = (await card.boundingBox())!
  const width = page.viewportSize()!.width
  if (side === 'right') expect(width - (box.x + box.width)).toBeLessThan(30)
  else expect(box.x).toBeLessThan(30)
})
