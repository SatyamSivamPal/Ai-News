import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { SOURCES } from '../../server/config.ts'
import { button, card, header, HOUR, list, open, openSaved, story, test, title, topicLink, topics } from './fixtures.ts'

const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' })
/** Moves the pointer off the list, so held changes may appear. */
const leaveList = (page: Page) => page.mouse.move(5, 5)
const scrollTop = (page: Page) => page.evaluate(() => window.scrollY)

test('opens on Top stories, with every topic one step away', async ({ page, server }) => {
  await open(page, server)
  await expect(title(page)).toHaveText('Top stories')
  await expect(list(page).getByRole('article')).toHaveCount(3)
  await expect(topics(page).getByRole('link')).toHaveText([
    'Top stories', 'AI Models', 'Coding Tools & Agents', 'Research', 'Robotics', 'Chips & Hardware', 'Startups & Funding', 'DSA & System Design',
  ])
  await expect(topics(page).locator('[aria-current]')).toHaveText(['Top stories'])
})

test('a topic shows only its stories, and survives a reload', async ({ page, server }) => {
  await open(page, server)
  await topicLink(page, 'Robotics').click()
  const check = async () => {
    await expect(title(page)).toHaveText('Robotics')
    await expect(topics(page).locator('[aria-current]')).toHaveText(['Robotics'])
    await expect(list(page).getByRole('article')).toHaveCount(2)
    await expect(card(page, 'This humanoid robot learned')).toContainText('IEEE Spectrum Robotics, 6h ago')
    await expect(card(page, 'Warehouse automation orders')).toBeVisible()
  }
  await check()
  await page.reload()
  await check()
})

test('Back returns to the topic before, also from Saved', async ({ page, server }) => {
  await open(page, server)
  await topicLink(page, 'Robotics').click()
  await topicLink(page, 'Research').click()
  await expect(title(page)).toHaveText('Research')
  await page.goBack()
  await expect(title(page)).toHaveText('Robotics')
  await openSaved(page)
  await expect(title(page)).toHaveText('Saved')
  await page.goBack()
  await expect(title(page)).toHaveText('Robotics')
  await page.goBack()
  await expect(title(page)).toHaveText('Top stories')
})

test('Saved survives a reload and leads back to the topic before it', async ({ page, server }) => {
  await open(page, server)
  await topicLink(page, 'Robotics').click()
  await button(card(page, 'This humanoid robot learned'), 'Save').click()
  await expect.poll(() => server.store.saved().length).toBe(1)
  await openSaved(page)
  await expect(title(page)).toHaveText('Saved')
  expect(new URL(page.url()).hash).toBe('#saved')

  let send = () => {}
  const held = new Promise<void>((ok) => { send = ok })
  await page.route('**/api/saved', async (route) => { await held; await route.continue() })
  await page.reload()
  await expect(button(header(page), 'Saved')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Nothing saved yet')).toHaveCount(0) // not known yet
  send()
  await expect(title(page)).toHaveText('Saved')
  await expect(list(page).getByRole('article')).toHaveCount(1)

  await page.getByRole('button', { name: 'Back to news' }).click()
  await expect(title(page)).toHaveText('Robotics')
  await expect(button(header(page), 'Saved')).toBeFocused()
  await page.goBack()
  await expect(title(page)).toHaveText('Top stories')
})

test('Saved opened from its own address leads to Top stories', async ({ page, server }) => {
  await open(page, server, undefined, '#saved')
  await expect(title(page)).toHaveText('Saved')
  await page.getByRole('button', { name: 'Back to news' }).click()
  await expect(title(page)).toHaveText('Top stories')
})

test('choosing a topic starts its list at the top and keeps keyboard focus on the topic', async ({ page, server }) => {
  await page.setViewportSize({ width: 1366, height: 400 })
  await open(page, server, undefined, '#models')
  for (const name of ['DSA & System Design', 'Top stories', 'AI Models']) {
    await page.evaluate(() => window.scrollTo(0, 500))
    await expect.poll(() => scrollTop(page)).toBeGreaterThan(0)
    await topicLink(page, name).evaluate((a) => (a as HTMLElement).focus({ preventScroll: true }))
    await page.keyboard.press('Enter')
    await expect(title(page)).toHaveText(name)
    await expect.poll(() => scrollTop(page)).toBe(0)
    await expect(topicLink(page, name)).toBeFocused()
  }
})

test('counts the stories beside the topic title', async ({ page, server }) => {
  await open(page, server, undefined, '#models')
  await expect(list(page)).toContainText('8 of 10')
  await topicLink(page, 'Robotics').click()
  await expect(list(page).getByText('2', { exact: true })).toBeVisible()
})

test('Save and Hide appear on hover and on keyboard focus, without moving anything', async ({ page, server }) => {
  await open(page, server, undefined, '#models')
  const first = list(page).getByRole('article').first()
  const second = list(page).getByRole('article').nth(1)
  const [save, hide] = [first.getByRole('button').first(), first.getByRole('button').last()]
  const boxes = () => Promise.all([first.getByRole('heading').boundingBox(), save.boundingBox(), hide.boundingBox(), second.boundingBox()])
  const before = await boxes()
  await expect(save).toHaveCSS('opacity', '0')
  await expect(hide).toHaveCSS('opacity', '0')

  await first.hover()
  await expect(save).toHaveCSS('opacity', '1')
  await expect(hide).toHaveCSS('opacity', '1')
  await expect(second.getByRole('button').first()).toHaveCSS('opacity', '0')
  expect(await boxes()).toEqual(before)

  await save.click()
  await expect(save).toHaveText('Saved')
  expect(await boxes()).toEqual(before)
  await leaveList(page)
  await expect(hide).toHaveCSS('opacity', '0')
  await expect(save).toHaveCSS('opacity', '1') // a saved story is marked without hover

  await topicLink(page, 'DSA & System Design').focus()
  await page.keyboard.press('Tab')
  await expect(first.getByRole('link')).toBeFocused()
  await expect(hide).toHaveCSS('opacity', '1')
  await page.keyboard.press('Tab')
  await expect(save).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(hide).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(hide).toHaveCSS('opacity', '0')
})

test.describe('on a touch screen', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 800, height: 900 } })
  test('Save and Hide are always visible', async ({ page, server }) => {
    await open(page, server)
    expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true)
    for (const b of await list(page).getByRole('button').all()) await expect(b).toHaveCSS('opacity', '1')
  })
})

test('leaves room for the globe in wide windows and centres the list in narrow ones', async ({ page, server }) => {
  await open(page, server, undefined, '#models')
  const slot = page.locator('.globe-slot')
  await expect(slot).toHaveAttribute('aria-hidden', 'true')
  await page.evaluate(() => window.scrollTo(0, 300))
  await expect.poll(() => scrollTop(page)).toBe(300)
  expect(await slot.boundingBox()).toMatchObject({ x: 0, y: 0, height: 768 })

  await page.setViewportSize({ width: 999, height: 768 })
  await expect(slot).toBeHidden()
  const box = (await list(page).boundingBox())!
  const width = await page.evaluate(() => document.documentElement.clientWidth)
  expect(Math.abs(box.x - (width - box.x - box.width))).toBeLessThanOrEqual(1)
})

test('tells the globe which story is pointed at or focused', async ({ page, server }) => {
  await open(page, server, [story(1), story(2)])
  const slot = page.locator('.globe-slot')
  const [one, two] = await page.evaluate(async () => (await (await fetch('/api/news')).json()).top.map((s: { id: string }) => s.id))
  await expect(slot).not.toHaveAttribute('data-active-story')
  await card(page, 'GPT-1').getByRole('link').focus()
  await expect(slot).toHaveAttribute('data-active-story', one)
  await card(page, 'GPT-2').hover()
  await expect(slot).toHaveAttribute('data-active-story', two)
  await leaveList(page)
  await expect(slot).toHaveAttribute('data-active-story', one)
  await button(card(page, 'GPT-1'), 'Hide').press('Enter')
  await expect(slot).toHaveAttribute('data-active-story', two) // focus moved on
  await topicLink(page, 'Research').click()
  await expect(slot).not.toHaveAttribute('data-active-story')

  await topicLink(page, 'AI Models').click()
  await button(card(page, 'GPT-2'), 'Save').click()
  await openSaved(page)
  await card(page, 'GPT-2').hover()
  await expect(slot).toHaveAttribute('data-active-story', two)
})

test('forgets a story that left the screen under the pointer', async ({ page, server }) => {
  // Popular enough to rank above GPT-2, whose source is a favourite
  const robot = story(1, { sourceId: 'ieee-robotics', title: 'Humanoid robot climbs a ladder', popularity: 5000 })
  await open(page, server, [robot, story(2)])
  const slot = page.locator('.globe-slot')
  await expect(list(page).getByRole('link')).toHaveText([/robot/, /GPT-2/])
  await card(page, 'GPT-2').hover()
  await expect(slot).toHaveAttribute('data-active-story', /./)
  for (const name of ['Robotics', 'AI Models']) { // GPT-2 goes away, then returns at the top, away from the pointer
    await topicLink(page, name).focus()
    await page.keyboard.press('Enter')
    await expect(title(page)).toHaveText(name)
  }
  await expect(card(page, 'GPT-2')).toBeVisible()
  await page.waitForTimeout(200) // time for the browser to notice what the pointer is on
  await expect(slot).not.toHaveAttribute('data-active-story')
})

test('loads without console errors, policy violations or outside requests', async ({ page, server, problems }) => {
  const outside: string[] = []
  page.on('request', (r) => { if (!r.url().startsWith(server.url)) outside.push(r.url()) })
  await open(page, server)
  await page.evaluate(() => document.fonts.ready)
  const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family))
  expect(loaded.length).toBeGreaterThan(0)
  expect(loaded.every((family) => family.includes('Schibsted Grotesk'))).toBe(true)
  expect(problems).toEqual([])
  expect(outside).toEqual([])
})

test('says when a topic is quiet, and leaves no gap for a missing description', async ({ page, server }) => {
  await open(page, server, [story(1)], '#robotics')
  await expect(list(page)).toContainText('Quiet right now')
  await topicLink(page, 'AI Models').click()
  await expect(list(page)).not.toContainText('Quiet right now')
  await expect(card(page, 'GPT-1').locator('p')).toHaveCount(1) // only the source line
})

test('shows how many other sources carry a story', async ({ page, server }) => {
  const name = 'OpenAI launches a new reasoning model'
  await open(page, server, [story(5, { title: name }), story(4, { title: name, sourceId: 'verge-ai' }), story(3, { title: name, sourceId: 'ars' }), story(1)])
  await expect(card(page, name)).toContainText('5h ago, +2 sources')
  await expect(card(page, 'GPT-1')).not.toContainText('+')
})

test('Save shows at once in every topic and fills the Saved view; removing empties it', async ({ page, server }) => {
  await open(page, server, [story(1), story(2)])
  await button(card(page, 'GPT-1'), 'Save').click()
  await expect(button(card(page, 'GPT-1'), 'Saved')).toHaveAttribute('aria-pressed', 'true')
  await topicLink(page, 'AI Models').click()
  await expect(button(card(page, 'GPT-1'), 'Saved')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => server.store.saved().length).toBe(1)

  await page.reload()
  await openSaved(page)
  await expect(title(page)).toHaveText('Saved')
  await expect(list(page).getByRole('article')).toHaveCount(1)
  await button(card(page, 'GPT-1'), 'Remove').click()
  await expect(list(page)).toContainText('Nothing saved yet')
  await page.getByRole('button', { name: 'Back to news' }).click()
  await expect(title(page)).toHaveText('AI Models')
  await expect(button(card(page, 'GPT-1'), 'Save:')).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => server.store.saved()).toEqual([])
})

test('unsaves a story whose group has a new lead since it was saved', async ({ page, server }) => {
  const name = 'OpenAI launches a new reasoning model'
  await open(page, server, [story(2, { title: name })])
  await button(card(page, name), 'Save').click()
  await expect.poll(() => server.store.saved().length).toBe(1)
  server.stories = [story(5, { title: name, sourceId: 'ars' })]
  await server.refresh()
  await page.reload()
  await button(card(page, name), 'Saved').click()
  await expect(button(card(page, name), 'Save:')).toBeVisible()
  await expect.poll(() => server.store.saved().length).toBe(0)
})

test('shows a saved story from a category the page does not know', async ({ page, server, problems }) => {
  server.store.recordAction({
    id: 'a'.repeat(16), memberIds: ['a'.repeat(16)], title: 'Old save', url: 'https://news.example/old', sourceId: 'gone',
    sourceName: 'Gone', publishedAt: Date.now() - 40 * 24 * HOUR, description: null, category: 'quantum' as 'models',
    keywords: [], otherSources: 0, score: 1,
  }, 'save', Date.now())
  await open(page, server, [story(1)])
  await openSaved(page)
  await expect(card(page, 'Old save')).toContainText('Gone, 40d ago')
  expect(problems).toEqual([])
})

test('Hide removes the story everywhere at once, and it stays gone', async ({ page, server }) => {
  await open(page, server, [story(1), story(2)])
  await button(card(page, 'GPT-1'), 'Hide').click()
  await expect(page.getByRole('link', { name: 'GPT-1' })).toHaveCount(0)
  await topicLink(page, 'AI Models').click()
  await expect(list(page).getByRole('link')).toHaveText([/GPT-2 /])
  await expect.poll(() => server.store.hiddenIds().size).toBe(1)
  await page.reload()
  await expect(list(page).getByRole('link')).toHaveText([/GPT-2 /])
})

test('puts the story back and says so when a request fails', async ({ page, server }) => {
  await open(page, server, [story(1), story(2)])
  let answer = () => {}
  const held = new Promise<void>((ok) => { answer = ok })
  await page.route('**/api/stories/*/*', async (route) => { await held; await route.fulfill({ status: 500, json: { error: 'Internal error' } }) })
  await button(card(page, 'GPT-1'), 'Hide').click()
  await expect(page.getByRole('link', { name: 'GPT-1' })).toHaveCount(0)
  answer()
  await expect(card(page, 'GPT-1')).toBeVisible()
  await expect(page.getByText('Could not hide that story')).toBeVisible()

  await button(card(page, 'GPT-2'), 'Save').click()
  await expect(page.getByText('Could not save that story')).toBeVisible()
  await expect(button(card(page, 'GPT-2'), 'Save:')).toHaveAttribute('aria-pressed', 'false')
})

test('a headline is a safe normal link that records the visit without waiting for it', async ({ page, server, context }) => {
  await open(page, server, [story(1)])
  const link = list(page).getByRole('link', { name: 'GPT-1' })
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
  await expect(card(page, 'GPT-2')).toBeVisible()
})

test('names unavailable sources after the list, and drops the note for a source that is turned off', async ({ page, server }) => {
  server.failing = ['openai', 'anthropic']
  await open(page, server)
  const note = page.getByText('2 sources unavailable: OpenAI, Anthropic')
  await expect(note).toBeVisible()
  const last = (await list(page).getByRole('article').last().boundingBox())!
  expect((await note.boundingBox())!.y).toBeGreaterThanOrEqual(last.y + last.height)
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
  await expect(card(page, 'GPT-1')).toBeVisible()
})

test('explains when no source can be reached', async ({ page, server }) => {
  server.failing = SOURCES.map((s) => s.id)
  await server.refresh()
  await page.goto(server.url)
  await expect(page.getByText('No news source could be reached')).toBeVisible()
})

test('keeps the stories in place when the dashboard stops, and says so', async ({ page, server }) => {
  await open(page, server, [story(1)])
  const before = await card(page, 'GPT-1').boundingBox()
  await server.stop()
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(header(page).getByText('Dashboard is not running')).toBeVisible()
  expect(await card(page, 'GPT-1').boundingBox()).toEqual(before)
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible()
})

test('says what went wrong when the server answers with an error', async ({ page, server }) => {
  await open(page, server, [story(1)])
  await page.route('**/api/news', (route) => route.fulfill({ status: 500, json: { error: 'Internal error' } }))
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(header(page)).toContainText('Internal error')
  await expect(page.getByText('Dashboard is not running')).toHaveCount(0)
  await expect(card(page, 'GPT-1')).toBeVisible()
})

test('shows markup in a title as plain text', async ({ page, server }) => {
  const name = 'GPT model <img src=x onerror="window.hacked=1"> released'
  await open(page, server, [story(1, { title: name })])
  await expect(list(page).getByRole('link')).toHaveText(name)
  await expect(page.locator('main img')).toHaveCount(0)
  expect(await page.evaluate(() => 'hacked' in window)).toBe(false)
})

test('stories stay put while the pointer is over the list or a story has keyboard focus', async ({ page, server }) => {
  await open(page, server, [story(1), story(20)], '#models')
  const titles = list(page).getByRole('link')
  await expect(titles).toHaveText([/GPT-1 /, /GPT-20 /])
  server.store.upsertStories([story(3, { title: 'Claude model news' })])

  await button(card(page, 'GPT-20'), 'Save').click() // also asks for the new list
  await expect.poll(() => server.store.saved().length).toBe(1)
  await page.waitForTimeout(500) // time for a wrong jump to happen
  await expect(titles).toHaveText([/GPT-1 /, /GPT-20 /])
  await leaveList(page)
  await expect(titles).toHaveCount(3)

  await titles.first().focus()
  await page.keyboard.press('Tab') // keyboard focus on that story's Save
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
  await list(page).getByRole('link').hover()
  server.store.upsertStories([story(3)])
  await page.clock.runFor(61_000)
  await expect(list(page).getByRole('link')).toHaveCount(2)
})

test('hiding with the keyboard moves focus to the next story', async ({ page, server }) => {
  await open(page, server, [story(1), story(2)])
  await button(card(page, 'GPT-1'), 'Hide').focus()
  await page.keyboard.press('Enter')
  await expect(list(page).getByRole('link', { name: 'GPT-2' })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(title(page)).toBeFocused()
})

test.describe('settings', () => {
  /** Holds both first requests of the page, and fails only the first one for settings. */
  async function holdFirstLoads(page: Page) {
    await page.emulateMedia({ reducedMotion: 'no-preference' }) // so effects are full once settings are known
    let sendNews = () => {}
    let failSettings = () => {}
    const newsHeld = new Promise<void>((ok) => { sendNews = ok })
    const settingsHeld = new Promise<void>((ok) => { failSettings = ok })
    await page.route('**/api/news', async (route) => { await newsHeld; await route.continue() })
    await page.route('**/api/settings', async (route) => {
      await settingsHeld
      await route.fulfill({ status: 500, json: { error: 'Internal error' } })
    }, { times: 1 })
    return {
      sendNews,
      async failSettings() {
        const failed = page.waitForEvent('requestfinished', (r) => r.url().endsWith('/api/settings'))
        failSettings()
        await failed
        await page.waitForTimeout(100) // lets the page handle the answer
      },
    }
  }

  test('load again with the first news when they failed before it', async ({ page, server }) => {
    const first = await holdFirstLoads(page)
    server.stories = [story(1)]
    await server.refresh()
    await page.goto(server.url)
    await first.failSettings()
    await expect(page.locator('html')).toHaveAttribute('data-effects', 'reduced')
    first.sendNews()
    await expect(page.locator('html')).toHaveAttribute('data-effects', 'full')
  })

  test('load again with the next news when they failed after the first', async ({ page, server }) => {
    const first = await holdFirstLoads(page)
    first.sendNews()
    await open(page, server, [story(1)])
    await first.failSettings()
    await expect(page.locator('html')).toHaveAttribute('data-effects', 'reduced')
    await page.getByRole('button', { name: 'Refresh' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-effects', 'full')
  })

  test('blocking a word removes matching stories, and unblocking brings them back', async ({ page, server }) => {
    await open(page, server, [story(1), story(2, { title: 'Claude model news' })])
    await page.getByRole('button', { name: 'Settings' }).click()
    await settings(page).getByLabel('Add a blocked word').fill('claude')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('link', { name: 'Claude model news', includeHidden: true })).toHaveCount(0)
    await settings(page).getByRole('button', { name: 'Remove claude' }).click()
    await expect(page.getByRole('link', { name: 'Claude model news', includeHidden: true })).toHaveCount(1)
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
    await expect(page.getByRole('link', { name: 'Claude model news', includeHidden: true })).toHaveCount(1)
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

test('does not ask for news while the tab is hidden, and catches up when it is shown', async ({ page, server }) => {
  await open(page, server)
  const asked: number[] = []
  page.on('request', (r) => { if (r.url().endsWith('/api/news')) asked.push(Date.now()) })
  const setHidden = (hidden: boolean) => page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
  const release = server.holdRefresh()
  void server.refresh()
  await button(header(page), 'Refresh').click() // while refreshing, the page asks every 2 seconds
  await expect.poll(() => asked.length).toBeGreaterThan(1)
  await setHidden(true)
  await page.waitForTimeout(500)
  const whileHidden = asked.length
  await page.waitForTimeout(4500)
  expect(asked.length).toBe(whileHidden)
  await setHidden(false)
  await expect.poll(() => asked.length).toBeGreaterThan(whileHidden)
  release()
})
