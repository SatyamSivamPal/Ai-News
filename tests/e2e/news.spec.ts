import { test as base, expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { SOURCES } from '../../server/config.ts'
import type { RawStory } from '../../shared/types.ts'
import { startTestServer } from './server.ts'
import type { TestServer } from './server.ts'
import { sampleStories } from './stories.ts'

const HOUR = 3_600_000

/** Each test gets its own server and empty store. Anything outside that server is blocked. */
const test = base.extend<{ server: TestServer; problems: string[] }>({
  server: async ({ context }, use) => {
    const server = await startTestServer()
    await context.route((url) => url.origin !== server.url, (route) => route.abort())
    await use(server)
    await server.stop()
    server.store.close()
  },
  problems: async ({ page }, use) => {
    const problems: string[] = []
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()) })
    page.on('pageerror', (e) => problems.push(e.message))
    await use(problems)
  },
})

const story = (n: number, over: Partial<RawStory> = {}): RawStory => ({
  sourceId: 'openai', title: `GPT-${n} model released`, url: `https://news.example/s/${n}`,
  publishedAt: Date.now() - n * HOUR, ...over,
})

async function open(page: Page, server: TestServer, stories: RawStory[] = sampleStories(Date.now())) {
  server.stories = stories
  await server.refresh()
  await page.goto(server.url)
  await expect(page.getByRole('heading', { name: 'AI Models' })).toBeVisible()
}

const category = (page: Page, name: string) => page.getByRole('region', { name })
const topNow = (page: Page) => page.getByRole('region', { name: 'Top now' })
const card = (scope: Locator, title: string) =>
  scope.getByRole('article').filter({ has: scope.page().getByRole('link', { name: title }) })
const button = (scope: Locator, name: string) => scope.getByRole('button', { name })
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' })
/** Moves the pointer off the list, so held changes may appear. */
const leaveList = (page: Page) => page.mouse.move(5, 5)

test('shows stories under their categories, in the order of the API', async ({ page, server }) => {
  await open(page, server)
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    'Top now', 'AI Models', 'Coding Tools & Agents', 'Research', 'Robotics', 'Chips & Hardware', 'Startups & Funding', 'DSA & System Design',
  ])
  await expect(card(category(page, 'Robotics'), 'This humanoid robot learned')).toContainText('IEEE Spectrum Robotics')
  await expect(card(category(page, 'Robotics'), 'This humanoid robot learned')).toContainText('6h ago')
  await expect(topNow(page).getByRole('article')).toHaveCount(3)
  await expect(category(page, 'AI Models')).toContainText('8 of 10')
})

test('loads without console errors, policy violations or outside requests', async ({ page, server, problems }) => {
  const outside: string[] = []
  page.on('request', (r) => { if (!r.url().startsWith(server.url)) outside.push(r.url()) })
  await open(page, server)
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').length)).toBeGreaterThan(1)
  expect(problems).toEqual([])
  expect(outside).toEqual([])
})

test('says when a category is quiet, and leaves no gap for a missing description', async ({ page, server }) => {
  await open(page, server, [story(1)])
  await expect(category(page, 'Robotics')).toContainText('Quiet right now')
  await expect(category(page, 'AI Models')).not.toContainText('Quiet right now')
  await expect(card(category(page, 'AI Models'), 'GPT-1').locator('p')).toHaveCount(1) // only the source line
})

test('shows how many other sources carry a story', async ({ page, server }) => {
  const title = 'OpenAI launches a new reasoning model'
  await open(page, server, [story(5, { title }), story(4, { title, sourceId: 'verge-ai' }), story(3, { title, sourceId: 'ars' }), story(1)])
  await expect(card(category(page, 'AI Models'), title)).toContainText('+2 sources')
  await expect(card(category(page, 'AI Models'), 'GPT-1')).not.toContainText('+')
})

test('Save shows at once in both places and fills the Saved view; removing empties it', async ({ page, server }) => {
  await open(page, server, [story(1), story(2)])
  await button(card(category(page, 'AI Models'), 'GPT-1'), 'Save').click()
  await expect(button(card(category(page, 'AI Models'), 'GPT-1'), 'Saved')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(card(topNow(page), 'GPT-1'), 'Saved')).toHaveAttribute('aria-pressed', 'true')

  await page.reload()
  await page.getByRole('button', { name: /^Saved/ }).first().click()
  const saved = category(page, 'Saved')
  await expect(saved.getByRole('article')).toHaveCount(1)
  await button(card(saved, 'GPT-1'), 'Remove').click()
  await expect(saved).toContainText('Nothing saved yet')
  await page.getByRole('button', { name: 'Back to news' }).click()
  await expect(button(card(topNow(page), 'GPT-1'), 'Save:')).toHaveAttribute('aria-pressed', 'false')
  expect(server.store.saved()).toEqual([])
})

test('unsaves a story whose group has a new lead since it was saved', async ({ page, server }) => {
  const title = 'OpenAI launches a new reasoning model'
  await open(page, server, [story(2, { title })])
  await button(card(topNow(page), title), 'Save').click()
  await expect.poll(() => server.store.saved().length).toBe(1)
  server.stories = [story(5, { title, sourceId: 'ars' })]
  await server.refresh()
  await page.reload()
  await button(card(topNow(page), title), 'Saved').click()
  await expect(button(card(topNow(page), title), 'Save:')).toBeVisible()
  await expect.poll(() => server.store.saved().length).toBe(0)
})

test('shows a saved story from a category the page does not know', async ({ page, server }) => {
  server.store.recordAction({
    id: 'a'.repeat(16), memberIds: ['a'.repeat(16)], title: 'Old save', url: 'https://news.example/old', sourceId: 'gone',
    sourceName: 'Gone', publishedAt: Date.now() - 40 * 24 * HOUR, description: null, category: 'quantum' as 'models',
    keywords: [], otherSources: 0, score: 1,
  }, 'save', Date.now())
  await open(page, server, [story(1)])
  await page.getByRole('button', { name: /^Saved/ }).first().click()
  await expect(card(category(page, 'Saved'), 'Old save')).toContainText('40d ago')
})

test('Hide removes the story everywhere at once, and it stays gone', async ({ page, server }) => {
  await open(page, server, [story(1), story(2)])
  await button(card(topNow(page), 'GPT-1'), 'Hide').click()
  await expect(page.getByRole('link', { name: 'GPT-1' })).toHaveCount(0)
  await expect.poll(() => server.store.hiddenIds().size).toBe(1)
  await page.reload()
  await expect(page.getByRole('link', { name: 'GPT-2' }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'GPT-1' })).toHaveCount(0)
})

test('puts the card back and says so when a request fails', async ({ page, server }) => {
  await open(page, server, [story(1), story(2)])
  let answer = () => {}
  const held = new Promise<void>((ok) => { answer = ok })
  await page.route('**/api/stories/*/*', async (route) => { await held; await route.fulfill({ status: 500, json: { error: 'Internal error' } }) })
  await button(card(topNow(page), 'GPT-1'), 'Hide').click()
  await expect(page.getByRole('link', { name: 'GPT-1' })).toHaveCount(0)
  answer()
  await expect(page.getByRole('link', { name: 'GPT-1' })).toHaveCount(2)
  await expect(page.getByText('Could not hide that story')).toBeVisible()

  await button(card(topNow(page), 'GPT-2'), 'Save').click()
  await expect(page.getByText('Could not save that story')).toBeVisible()
  await expect(button(card(topNow(page), 'GPT-2'), 'Save:')).toHaveAttribute('aria-pressed', 'false')
})

test('a headline is a safe normal link that records the visit without waiting for it', async ({ page, server, context }) => {
  await open(page, server, [story(1)])
  const link = topNow(page).getByRole('link', { name: 'GPT-1' })
  await expect(link).toHaveAttribute('href', 'https://news.example/s/1')
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  await page.route('**/api/stories/*/open', async (route) => { await tabOpened; await route.continue() })
  const tabOpened = context.waitForEvent('page')
  await link.click()
  await (await tabOpened).close()
  await expect.poll(() => server.store.taste()['source:openai']).toBe(1)
})

test('Refresh brings new stories and updates the time', async ({ page, server }) => {
  server.stories = [story(1)]
  await server.refresh()
  server.store.setMeta('lastRefreshAt', String(Date.now() - 12 * 60_000))
  await page.goto(server.url)
  await expect(page.getByText('Updated 12 min ago')).toBeVisible()
  server.stories = [story(1), story(2)]
  const release = server.holdRefresh()
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByRole('button', { name: 'Refreshing' })).toBeVisible()
  release()
  await expect(page.getByText('Updated just now')).toBeVisible()
  await expect(page.getByRole('link', { name: 'GPT-2' }).first()).toBeVisible()
})

test('names unavailable sources quietly, and drops the note for a source that is turned off', async ({ page, server }) => {
  server.failing = ['openai', 'anthropic']
  await open(page, server)
  await expect(page.getByText('2 sources unavailable: OpenAI, Anthropic')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: 'Settings' }).click()
  await settings(page).getByRole('checkbox', { name: 'OpenAI' }).uncheck()
  await expect(page.getByText('1 source unavailable: Anthropic')).toBeVisible()
})

test('explains the first start, then fills in', async ({ page, server }) => {
  server.stories = [story(1)]
  const release = server.holdRefresh()
  const done = server.refresh()
  await page.goto(server.url)
  await expect(page.getByText('Collecting the first stories')).toBeVisible()
  release()
  await done
  await expect(page.getByRole('link', { name: 'GPT-1' }).first()).toBeVisible()
})

test('explains when no source can be reached', async ({ page, server }) => {
  server.failing = SOURCES.map((s) => s.id)
  await server.refresh()
  await page.goto(server.url)
  await expect(page.getByText('No news source could be reached')).toBeVisible()
})

test('keeps the stories when the dashboard stops', async ({ page, server }) => {
  await open(page, server, [story(1)])
  await server.stop()
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByText('Dashboard is not running')).toBeVisible()
  await expect(page.getByRole('link', { name: 'GPT-1' }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible()
})

test('says what went wrong when the server answers with an error', async ({ page, server }) => {
  await open(page, server, [story(1)])
  await page.route('**/api/news', (route) => route.fulfill({ status: 500, json: { error: 'Internal error' } }))
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByRole('banner')).toContainText('Internal error')
  await expect(page.getByText('Dashboard is not running')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'GPT-1' }).first()).toBeVisible()
})

test('shows markup in a title as plain text', async ({ page, server }) => {
  const title = 'GPT model <img src=x onerror="window.hacked=1"> released'
  await open(page, server, [story(1, { title })])
  await expect(topNow(page).getByRole('link')).toHaveText(title)
  await expect(page.locator('main img')).toHaveCount(0)
  expect(await page.evaluate(() => 'hacked' in window)).toBe(false)
})

test('cards stay put while the pointer is over the list or a card has keyboard focus', async ({ page, server }) => {
  await open(page, server, [story(1), story(20)])
  const titles = category(page, 'AI Models').getByRole('link')
  await expect(titles).toHaveText([/GPT-1 /, /GPT-20 /])
  server.store.upsertStories([story(3, { title: 'Claude model news' })])

  await button(card(category(page, 'AI Models'), 'GPT-20'), 'Save').click() // also asks for the new list
  await expect.poll(() => server.store.saved().length).toBe(1)
  await page.waitForTimeout(500) // time for a wrong jump to happen
  await expect(titles).toHaveText([/GPT-1 /, /GPT-20 /])
  await leaveList(page)
  await expect(titles).toHaveCount(3)

  await titles.first().focus()
  await page.keyboard.press('Tab') // keyboard focus on that card's Save
  server.store.upsertStories([story(4, { title: 'Gemini model news' })])
  await page.keyboard.press('Enter')
  await expect.poll(() => server.store.saved().length).toBe(2)
  await page.waitForTimeout(500)
  await expect(titles).toHaveCount(3)
  await page.getByRole('button', { name: 'Settings' }).focus()
  await expect(titles).toHaveCount(4)
})

test('a pointer left on the list does not keep old news there for long', async ({ page, server }) => {
  await page.clock.install()
  await open(page, server, [story(1)])
  await category(page, 'AI Models').getByRole('link').hover()
  server.store.upsertStories([story(3)])
  await page.clock.runFor(61_000)
  await expect(category(page, 'AI Models').getByRole('link')).toHaveCount(2)
})

test('hiding with the keyboard moves focus to the next story', async ({ page, server }) => {
  await open(page, server, [story(1), story(2)])
  const models = category(page, 'AI Models')
  await button(card(models, 'GPT-1'), 'Hide').focus()
  await page.keyboard.press('Enter')
  await expect(models.getByRole('link', { name: 'GPT-2' })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(models.getByRole('heading', { name: 'AI Models' })).toBeFocused()
})

test('category links jump to their section', async ({ page, server }) => {
  await open(page, server)
  await page.getByRole('navigation', { name: 'Categories' }).getByRole('link', { name: /DSA & System Design/ }).click()
  await expect(category(page, 'DSA & System Design').getByRole('heading', { level: 2 })).toBeInViewport()
})

test.describe('settings', () => {
  test('blocking a word removes matching stories, and unblocking brings them back', async ({ page, server }) => {
    await open(page, server, [story(1), story(2, { title: 'Claude model news' })])
    await page.getByRole('button', { name: 'Settings' }).click()
    await settings(page).getByLabel('Add a blocked word').fill('claude')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('link', { name: 'Claude model news', includeHidden: true })).toHaveCount(0)
    await settings(page).getByRole('button', { name: 'Remove claude' }).click()
    await expect(page.getByRole('link', { name: 'Claude model news', includeHidden: true })).toHaveCount(2)
  })

  test('shows why the server refused an entry and keeps the text', async ({ page, server }) => {
    await open(page, server, [story(1)])
    await page.getByRole('button', { name: 'Settings' }).click()
    const field = settings(page).getByLabel('Add a favourite')
    await field.fill('x'.repeat(61))
    await page.keyboard.press('Enter')
    await expect(settings(page).getByText('favourites entries must be 1 to 60 characters')).toBeVisible()
    await expect(field).toHaveValue('x'.repeat(61))
  })

  test('turns sources off and on', async ({ page, server }) => {
    await open(page, server, [story(1), story(2, { sourceId: 'ars', title: 'Claude model news' })])
    await page.getByRole('button', { name: 'Settings' }).click()
    await settings(page).getByRole('checkbox', { name: 'Ars Technica' }).uncheck()
    await expect(page.getByRole('link', { name: 'Claude model news', includeHidden: true })).toHaveCount(0)
    expect(server.store.settings().disabledSources).toEqual(['ars'])
    await settings(page).getByRole('checkbox', { name: 'Ars Technica' }).check()
    await expect(page.getByRole('link', { name: 'Claude model news', includeHidden: true })).toHaveCount(2)
  })

  test('a switch goes back and says why when saving fails', async ({ page, server }) => {
    await open(page, server, [story(1)])
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.route('**/api/settings', (route) => route.fulfill({ status: 500, json: { error: 'Internal error' } }))
    const openai = settings(page).getByRole('checkbox', { name: 'OpenAI' })
    await openai.click()
    await expect(settings(page).getByText('Internal error')).toBeVisible()
    await expect(openai).toBeChecked()
  })

  test('reduced effects follow Windows until set by hand', async ({ page, server }) => {
    const root = page.locator('html')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await open(page, server, [story(1)])
    await expect(root).toHaveAttribute('data-effects', 'full')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(root).toHaveAttribute('data-effects', 'reduced')
    await page.getByRole('button', { name: 'Settings' }).click()
    await settings(page).getByRole('radio', { name: 'Off' }).check()
    await expect(root).toHaveAttribute('data-effects', 'full')
    await settings(page).getByRole('radio', { name: 'On' }).check()
    await expect(root).toHaveAttribute('data-effects', 'reduced')
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
    await page.reload()
    await expect(root).toHaveAttribute('data-effects', 'reduced')
  })

  test('works by keyboard alone: focus stays inside, Escape returns it, reset asks first', async ({ page, server }) => {
    await open(page, server, [story(1)])
    for (const name of ['Refresh', 'Saved', 'Settings']) {
      await page.keyboard.press('Tab')
      await expect(page.getByRole('banner').getByRole('button', { name })).toBeFocused()
    }
    await page.keyboard.press('Enter')
    const panel = settings(page)
    await expect(panel).toBeVisible()
    const inside = () => panel.evaluate((d) => d.contains(document.activeElement))
    const close = panel.getByRole('button', { name: 'Close settings' })
    await expect(close).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(panel.getByRole('button', { name: 'Reset taste' })).toBeFocused()

    const { top } = await page.evaluate(async () => (await fetch('/api/news')).json())
    server.store.recordAction(top[0], 'open', Date.now())
    await page.keyboard.press('Enter')
    await expect(panel.getByRole('button', { name: 'Keep it' })).toBeFocused()
    expect(Object.keys(server.store.taste()).length).toBeGreaterThan(0)
    await page.keyboard.press('Shift+Tab')
    await expect(panel.getByRole('button', { name: 'Yes, reset taste' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(panel.getByText('Taste was reset')).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Reset taste' })).toBeFocused()
    expect(server.store.taste()).toEqual({})

    await page.keyboard.press('Tab') // wraps to the start
    await expect(close).toBeFocused()
    for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); expect(await inside()).toBe(true) }
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused()
  })
})
