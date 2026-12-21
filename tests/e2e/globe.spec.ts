import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { facing } from '../../web/src/globe/motion.ts'
import { DOTS, placeStories, spherePoints } from '../../web/src/globe/points.ts'
import { button, card, header, list, open, openSaved, test, title, topicLink } from './fixtures.ts'
import type { TestServer } from './server.ts'

const slot = (page: Page) => page.locator('.globe-slot')
const canvas = (page: Page) => slot(page).locator('canvas')
const turn = async (page: Page) => Number(await canvas(page).getAttribute('data-turn'))

/** Counts what is really drawn, so the page itself does not have to. */
async function countDraws(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    const draw = WebGL2RenderingContext.prototype.drawArrays
    Object.assign(window, { draws: 0 })
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      (window as unknown as { draws: number }).draws++
      draw.apply(this, args)
    }
  })
  return () => page.evaluate(() => (window as unknown as { draws: number }).draws)
}

/** How much is drawn in the next half second. */
async function drawnSoon(page: Page, draws: () => Promise<number>): Promise<number> {
  const before = await draws()
  await page.waitForTimeout(500)
  return await draws() - before
}

/** Requests for the globe's code. */
function globeRequests(page: Page): string[] {
  const urls: string[] = []
  page.on('request', (r) => { if (/Globe.*\.js/.test(r.url())) urls.push(r.url()) })
  return urls
}

async function expectCentred(page: Page) {
  await expect(slot(page)).toHaveCount(0)
  const box = (await list(page).boundingBox())!
  const width = await page.evaluate(() => document.documentElement.clientWidth)
  expect(Math.abs(box.x - (width - box.x - box.width))).toBeLessThanOrEqual(1)
}

/** Full effects whatever this PC or Windows says, because the test browser draws without a graphics card. */
const fullEffects = (server: TestServer) => server.store.updateSettings({ reducedEffects: false })

/** The turn, in degrees, that has this story's dot at the front. */
async function expectedTurn(page: Page, name: string): Promise<number> {
  const { top } = await page.evaluate(async () => (await fetch('/api/news')).json()) as { top: { id: string; title: string }[] }
  const point = placeStories(top.map((s) => s.id), DOTS).get(top.find((s) => s.title === name)!.id)!
  const [x, y, z] = spherePoints(DOTS).slice(3 * point)
  return facing(x!, y!, z!).angle * 180 / Math.PI
}

/** Degrees between two turns, at most 180. */
const apart = (a: number, b: number) => Math.abs(((a - b) % 360 + 540) % 360 - 180)

test('appears beside the list after the list is there, without moving it', async ({ page, server, problems }) => {
  const requests = globeRequests(page)
  let send = () => {}
  const held = new Promise<void>((ok) => { send = ok })
  await page.route('**/api/news', async (route) => { await held; await route.continue() })
  await page.goto(server.url)
  await page.waitForTimeout(500)
  expect(requests).toEqual([])

  const codeHeld = Promise.withResolvers<void>()
  await page.route(/Globe.*\.js/, async (route) => { await codeHeld.promise; await route.continue() })
  send()
  await open(page, server)
  await expect(list(page).getByRole('article')).toHaveCount(3)
  const before = await list(page).boundingBox()
  await expect(canvas(page)).toHaveCount(0)
  codeHeld.resolve()
  await expect(canvas(page)).toHaveAttribute('data-dots', '3')
  expect(await list(page).boundingBox()).toEqual(before)

  const globe = (await canvas(page).boundingBox())!
  expect(globe.x + globe.width).toBeLessThan(before!.x)
  expect(Math.abs(globe.y + globe.height / 2 - 384)).toBeLessThanOrEqual(1)
  expect(problems).toEqual([])
})

test('is hidden from screen readers and lets the pointer through', async ({ page, server }) => {
  await page.setViewportSize({ width: 1366, height: 500 })
  await open(page, server, undefined, '#models')
  await expect(canvas(page)).toBeVisible()
  await expect(slot(page)).toHaveAttribute('aria-hidden', 'true')
  await expect(canvas(page)).toHaveCSS('pointer-events', 'none')
  await page.mouse.move(280, 250)
  await page.mouse.wheel(0, 300)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
})

test('turns slowly, brings the active story to the front, then turns on from there', async ({ page, server }) => {
  fullEffects(server)
  await open(page, server)
  const start = await turn(page)
  await expect.poll(() => turn(page)).not.toBe(start)

  const names = await list(page).getByRole('article').getByRole('heading').allTextContents()
  for (const name of names) {
    const goal = await expectedTurn(page, name)
    await card(page, name).hover()
    await expect.poll(async () => apart(await turn(page), goal), { timeout: 3000 }).toBeLessThanOrEqual(1)
    await page.waitForTimeout(300)
    expect(apart(await turn(page), goal)).toBeLessThanOrEqual(1) // and stays there
  }
  const rest = await turn(page)
  await page.mouse.move(5, 5)
  await expect.poll(() => turn(page)).not.toBe(rest)
  expect(apart(await turn(page), rest)).toBeLessThan(30)
})

test('shows the stories of the chosen topic, or the saved ones, on one lasting canvas', async ({ page, server }) => {
  await open(page, server)
  await expect(canvas(page)).toHaveAttribute('data-dots', '3')
  const first = await canvas(page).elementHandle()
  await topicLink(page, 'AI Models').click()
  await expect(canvas(page)).toHaveAttribute('data-dots', '8')
  await topicLink(page, 'Robotics').click()
  await expect(canvas(page)).toHaveAttribute('data-dots', '2')
  await openSaved(page)
  await expect(canvas(page)).toHaveAttribute('data-dots', '0')
  await page.goBack()
  await list(page).getByRole('button', { name: /^Save:/ }).first().click()
  await openSaved(page)
  await expect(canvas(page)).toHaveAttribute('data-dots', '1')
  expect(await canvas(page).evaluate((now, then) => now === then, first)).toBe(true)
})

test('with reduced effects nothing moves, and frames are drawn only for a change', async ({ page, server }) => {
  server.store.updateSettings({ reducedEffects: true })
  const draws = await countDraws(page)
  await open(page, server)
  await expect.poll(draws).toBeGreaterThan(0)
  await page.waitForTimeout(500) // the page has settled
  const still = await turn(page)
  expect(await drawnSoon(page, draws)).toBe(0)

  const before = await draws()
  await list(page).getByRole('article').nth(1).hover()
  await expect.poll(draws).toBeGreaterThan(before)
  expect(await drawnSoon(page, draws)).toBe(0)
  expect(await draws() - before).toBeLessThanOrEqual(6) // two draws a frame
  expect(await turn(page)).toBe(still)
})

test('stops drawing while the tab is hidden', async ({ page, server }) => {
  fullEffects(server)
  const draws = await countDraws(page)
  await open(page, server)
  await expect.poll(() => drawnSoon(page, draws)).toBeGreaterThan(5)
  const setHidden = (hidden: boolean) => page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
  await setHidden(true)
  await page.waitForTimeout(500)
  expect(await drawnSoon(page, draws)).toBe(0)
  await setHidden(false)
  await expect.poll(() => drawnSoon(page, draws)).toBeGreaterThan(5)
})

test.describe('on a slow PC', () => {
  test.beforeEach(({ page }) => page.addInitScript(() => {
    window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(performance.now()), 100)
    window.cancelAnimationFrame = (id) => window.clearTimeout(id)
  }))

  test('effects are reduced until the page is loaded again', async ({ page, server }) => {
    await open(page, server)
    const root = page.locator('html')
    await expect(root).toHaveAttribute('data-effects', 'full')
    await expect(root).toHaveAttribute('data-effects', 'reduced', { timeout: 8000 })
    const still = await turn(page)
    await page.waitForTimeout(1000)
    expect(await turn(page)).toBe(still)
    await expect(root).toHaveAttribute('data-effects', 'reduced')
    await page.reload()
    await expect(root).toHaveAttribute('data-effects', 'full')
  })

  test('full effects stay when the user chose them', async ({ page, server }) => {
    fullEffects(server)
    await open(page, server)
    await expect(canvas(page)).toBeVisible()
    await page.waitForTimeout(6000)
    await expect(page.locator('html')).toHaveAttribute('data-effects', 'full')
  })
})

test('without WebGL the list is centred from the start and everything works', async ({ page, server, problems }) => {
  const requests = globeRequests(page)
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
    // Records every horizontal place the page content is ever laid out at.
    const places = new Set<number>()
    Object.assign(window, { places })
    const look = () => {
      const header = document.querySelector('header')
      if (header) places.add(header.getBoundingClientRect().x)
      requestAnimationFrame(look)
    }
    look()
  })
  await open(page, server)
  await expectCentred(page)
  await topicLink(page, 'Robotics').click()
  await button(card(page, 'This humanoid robot learned'), 'Save').click()
  await openSaved(page)
  await expect(list(page).getByRole('article')).toHaveCount(1)
  await expectCentred(page)
  // The scroll bar may shift the page by half its width.
  const places = await page.evaluate(() => [...(window as unknown as { places: Set<number> }).places])
  expect(Math.max(...places) - Math.min(...places)).toBeLessThanOrEqual(10)
  expect(requests).toEqual([])
  expect(problems).toEqual([])
})

test('a narrow window has no globe and does not load its code; a wider one gets it', async ({ page, server }) => {
  const requests = globeRequests(page)
  await page.setViewportSize({ width: 999, height: 768 })
  await open(page, server)
  await page.waitForTimeout(500)
  await expectCentred(page)
  expect(requests).toEqual([])
  await page.setViewportSize({ width: 1000, height: 768 })
  await expect(canvas(page)).toBeVisible()
  await page.setViewportSize({ width: 999, height: 768 })
  await expectCentred(page)
  await page.setViewportSize({ width: 1366, height: 768 })
  await expect(canvas(page)).toHaveAttribute('data-dots', '3')
})

test('when the globe code cannot be loaded the list is centred, without a message or another try', async ({ page, server }) => {
  const requests = globeRequests(page)
  await page.route(/Globe.*\.js/, (route) => route.abort())
  await open(page, server)
  await expect(slot(page)).toHaveCount(0)
  await expectCentred(page)
  await topicLink(page, 'Robotics').click()
  await expect(title(page)).toHaveText('Robotics')
  await page.waitForTimeout(500)
  expect(requests).toHaveLength(1)
  await expect(header(page).getByRole('status')).toHaveText('')
})

test.describe('when the graphics context is lost', () => {
  /** Loses the context, and returns a way to get it back. */
  const lose = (page: Page) => canvas(page).evaluateHandle((c) => {
    const extension = (c as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!
    extension.loseContext()
    return extension
  })

  test('the globe continues if it comes back', async ({ page, server }) => {
    server.store.updateSettings({ reducedEffects: true })
    const draws = await countDraws(page)
    await open(page, server)
    await expect.poll(draws).toBeGreaterThan(0)
    const extension = await lose(page)
    await page.waitForTimeout(200)
    const before = await draws()
    await extension.evaluate((e) => e.restoreContext())
    await expect.poll(draws).toBeGreaterThan(before)
    await page.waitForTimeout(4000)
    await expect(canvas(page)).toBeVisible()
  })

  test('a hidden tab waits: the globe is given up only after being visible a while without it', async ({ page, server }) => {
    await open(page, server)
    await expect(canvas(page)).toBeVisible()
    const setHidden = (hidden: boolean) => page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
    await setHidden(true)
    await lose(page)
    await page.waitForTimeout(4000) // as when a PC wakes and the graphics card is reset
    await expect(slot(page)).toHaveCount(1)
    await setHidden(false)
    await expect(slot(page)).toHaveCount(0, { timeout: 6000 })
    await expectCentred(page)
  })

  test('the list is centred if it does not', async ({ page, server }) => {
    await open(page, server)
    await expect(canvas(page)).toBeVisible()
    await lose(page)
    await expect(slot(page)).toHaveCount(0)
    await expectCentred(page)
  })
})
