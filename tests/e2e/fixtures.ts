import { test as base, expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import type { RawStory } from '../../shared/types.ts'
import { startTestServer } from './server.ts'
import type { TestServer } from './server.ts'
import { sampleStories } from './stories.ts'

export const HOUR = 3_600_000

/** React Three Fiber still uses a part of Three.js that is being replaced. Nothing here can change that. */
const KNOWN_WARNING = 'THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.'

/** Each test gets its own server and empty store. Anything outside that server is blocked. */
export const test = base.extend<{ server: TestServer; problems: string[] }>({
  server: async ({ context }, use) => {
    const server = await startTestServer()
    await context.route((url) => url.origin !== server.url, (route) => route.abort())
    await use(server)
    await server.stop()
    server.store.close()
  },
  problems: async ({ page }, use) => {
    const problems: string[] = []
    page.on('console', (m) => {
      if ((m.type() === 'error' || m.type() === 'warning') && m.text() !== KNOWN_WARNING) problems.push(m.text())
    })
    page.on('pageerror', (e) => problems.push(e.message))
    await use(problems)
  },
})

export const story = (n: number, over: Partial<RawStory> = {}): RawStory => ({
  sourceId: 'openai', title: `GPT-${n} model released`, url: `https://news.example/s/${n}`,
  publishedAt: Date.now() - n * HOUR, ...over,
})

export async function open(page: Page, server: TestServer, stories: RawStory[] = sampleStories(Date.now()), hash = '') {
  server.stories = stories
  await server.refresh()
  await page.goto(server.url + hash)
  await expect(list(page).getByRole('heading', { level: 2 })).toBeVisible()
}

export const header = (page: Page) => page.getByRole('banner')
export const topics = (page: Page) => page.getByRole('navigation', { name: 'Topics' })
export const topicLink = (page: Page, name: string) => topics(page).getByRole('link', { name, exact: true })
/** The one list on screen: a topic, or the saved stories. */
export const list = (page: Page) => page.getByRole('main').getByRole('region')
export const title = (page: Page) => list(page).getByRole('heading', { level: 2 })
export const card = (page: Page, name: string) =>
  list(page).getByRole('article').filter({ has: page.getByRole('link', { name }) })
export const button = (scope: Locator, name: string) => scope.getByRole('button', { name })
export const openSaved = (page: Page) => button(header(page), 'Saved').click()
