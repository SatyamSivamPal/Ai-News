import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { createApi } from '../server/api.ts'
import { rewriteOrigin } from '../server/dev-proxy.ts'
import type { Refresher, RefreshStatus } from '../server/refresh.ts'
import { openStore } from '../server/store.ts'
import type { Store } from '../server/store.ts'
import type { RawStory } from '../shared/types.ts'

const NOW = 1_800_000_000_000
const HOUR = 3_600_000
const DAY = 24 * HOUR
const H = { host: '127.0.0.1:4310', 'x-dashboard': '1' }

let store: Store
let app: FastifyInstance
let status: RefreshStatus
let clock = NOW
let run: ReturnType<typeof vi.fn>

const story = (n: number, over: Partial<RawStory> = {}): RawStory => ({
  sourceId: 'openai', title: `GPT-${n} model released`, url: `https://example.com/s/${n}`,
  publishedAt: NOW - HOUR, ...over,
})

async function build(opts: { webRoot?: string; port?: number } = {}) {
  status = { refreshing: false, lastRefreshAt: null, lastFailedAt: null, failedSources: [] }
  run = vi.fn(async () => {})
  const refresher: Refresher = { run: run as unknown as Refresher['run'], status: () => status }
  app = createApi({ store, refresher, now: () => clock, ...opts })
  await app.ready()
}

const get = (url: string, headers: Record<string, string> = H) => app.inject({ method: 'GET', url, headers })
const send = (method: 'POST' | 'PUT', url: string, payload?: unknown, headers: Record<string, string> = H) =>
  app.inject({ method, url, headers, ...(payload === undefined ? {} : { payload: payload as object }) })

async function firstId(): Promise<string> {
  const body = (await get('/api/news')).json()
  return body.categories.find((c: { stories: unknown[] }) => c.stories.length).stories[0].id
}

beforeEach(async () => {
  clock = NOW
  store = openStore(':memory:')
  store.upsertStories([story(1)])
  await build()
})
afterEach(async () => {
  await app.close()
  store.close()
})

describe('news', () => {
  it('returns the view with refresh state and failed sources as id and name', async () => {
    status = { refreshing: true, lastRefreshAt: NOW - 5, lastFailedAt: null, failedSources: ['openai', 'gone'] }
    const res = await get('/api/news')
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.categories).toHaveLength(7)
    expect(body.categories[0].stories[0].title).toBe('GPT-1 model released')
    expect(body.top).toHaveLength(1)
    expect(body.refreshing).toBe(true)
    expect(body.lastRefreshAt).toBe(NOW - 5)
    expect(body.failedSources).toEqual([{ id: 'openai', name: 'OpenAI' }])
  })

  it('keeps a story hidden when another source republishes it after a week', async () => {
    const title = 'Database sharding strategies explained'
    store.upsertStories([story(5, { sourceId: 'infoq', title, url: 'https://example.com/shard' })])
    const systems = (await get('/api/news')).json().categories[6].stories
    expect(systems).toHaveLength(1)
    expect((await send('POST', `/api/stories/${systems[0].id}/hide`)).statusCode).toBe(204)
    clock = NOW + 8 * DAY
    store.upsertStories([story(6, { sourceId: 'cloudflare', title, url: 'https://example.org/shard', publishedAt: clock - 6.5 * DAY })])
    expect((await get('/api/news')).json().categories[6].stories).toEqual([])
  })
})

describe('refresh', () => {
  it('answers 202 at once without waiting', async () => {
    run.mockImplementation(() => new Promise(() => {}))
    const res = await send('POST', '/api/refresh')
    expect(res.statusCode).toBe(202)
    expect(run).toHaveBeenCalledOnce()
  })

  it('survives a failing refresh', async () => {
    run.mockRejectedValue(new Error('network down'))
    expect((await send('POST', '/api/refresh')).statusCode).toBe(202)
    await new Promise((r) => setImmediate(r))
    expect((await get('/api/news')).statusCode).toBe(200)
  })
})

describe('story actions', () => {
  it('open, save and hide answer 204 and unsave removes a saved story', async () => {
    const id = await firstId()
    expect((await send('POST', `/api/stories/${id}/open`)).statusCode).toBe(204)
    expect((await send('POST', `/api/stories/${id}/save`)).statusCode).toBe(204)
    const saved = (await get('/api/saved')).json()
    expect(saved.map((s: { id: string }) => s.id)).toEqual([id])
    expect((await send('POST', `/api/stories/${id}/unsave`)).statusCode).toBe(204)
    expect((await get('/api/saved')).json()).toEqual([])
    expect((await send('POST', `/api/stories/${id}/unsave`)).statusCode).toBe(404)
    expect((await send('POST', `/api/stories/${id}/hide`)).statusCode).toBe(204)
    expect((await get('/api/news')).json().categories[0].stories).toEqual([])
    expect((await send('POST', `/api/stories/${id}/hide`)).statusCode).toBe(204) // a double click is harmless
    expect((await send('POST', `/api/stories/${id}/open`)).statusCode).toBe(404)
  })

  it('finds stories beyond the visible 8 per category', async () => {
    store.upsertStories(Array.from({ length: 12 }, (_, i) => story(100 + i, { publishedAt: NOW - (i + 2) * HOUR })))
    const cat = (await get('/api/news')).json().categories[0]
    expect(cat.stories).toHaveLength(8)
    expect(cat.total).toBe(13)
    const shown = new Set(cat.stories.map((s: { id: string }) => s.id))
    const hiddenOne = store.storiesSince(0).find((s) => !shown.has(s.id))!
    expect((await send('POST', `/api/stories/${hiddenOne.id}/open`)).statusCode).toBe(204)
  })

  it('answers 404 for unknown or malformed ids and unknown actions', async () => {
    expect((await send('POST', '/api/stories/0123456789abcdef/open')).statusCode).toBe(404)
    expect((await send('POST', '/api/stories/not-an-id/open')).statusCode).toBe(404)
    expect((await send('POST', `/api/stories/${await firstId()}/explode`)).statusCode).toBe(404)
  })

  it('still acts on a saved story that has left the news', async () => {
    const id = await firstId()
    await send('POST', `/api/stories/${id}/save`)
    store.updateSettings({ disabledSources: ['openai'] })
    expect((await get('/api/news')).json().categories[0].stories).toEqual([])
    expect((await send('POST', `/api/stories/${id}/open`)).statusCode).toBe(204)
    expect((await send('POST', `/api/stories/${id}/unsave`)).statusCode).toBe(204)
  })
})

describe('taste', () => {
  it('reset answers 204', async () => {
    const id = await firstId()
    await send('POST', `/api/stories/${id}/open`)
    expect(store.taste()).not.toEqual({})
    expect((await send('POST', '/api/taste/reset')).statusCode).toBe(204)
    expect(store.taste()).toEqual({})
  })
})

describe('settings', () => {
  it('gets settings and the list of sources', async () => {
    const body = (await get('/api/settings')).json()
    expect(body.settings.blocked).toContain('crypto')
    expect(body.sources).toContainEqual({ id: 'openai', name: 'OpenAI' })
  })

  it('applies a partial patch and normalises lists', async () => {
    const res = await send('PUT', '/api/settings', {
      favourites: ['  Rust ', 'rust', 'Go'], disabledSources: ['ars'], reducedEffects: true,
    })
    expect(res.statusCode).toBe(200)
    const s = res.json().settings
    expect(s.favourites).toEqual(['Rust', 'Go'])
    expect(s.disabledSources).toEqual(['ars'])
    expect(s.reducedEffects).toBe(true)
    expect(s.blocked).toContain('crypto')
    expect((await send('PUT', '/api/settings', { reducedEffects: null })).json().settings.reducedEffects).toBeNull()
  })

  it.each([
    ['blank blocked keyword', { blocked: ['ok', '   '] }],
    ['blocked keyword over 60 characters', { blocked: ['x'.repeat(61)] }],
    ['more than 50 entries', { favourites: Array.from({ length: 51 }, (_, i) => `f${i}`) }],
    ['non-string entry', { favourites: [1] }],
    ['unknown key', { colour: 'red' }],
    ['unknown source id', { disabledSources: ['nope'] }],
    ['bad reducedEffects', { reducedEffects: 'yes' }],
    ['array body', ['x']],
  ])('rejects %s with 400', async (_name, body) => {
    const before = store.settings()
    const res = await send('PUT', '/api/settings', body)
    expect(res.statusCode).toBe(400)
    expect(typeof res.json().error).toBe('string')
    expect(store.settings()).toEqual(before)
  })

  it('accepts exactly 60 characters and 50 entries', async () => {
    const res = await send('PUT', '/api/settings', { blocked: Array.from({ length: 49 }, (_, i) => `b${i}`).concat('y'.repeat(60)) })
    expect(res.statusCode).toBe(200)
  })

  it('rejects a body over 64 KB', async () => {
    const res = await send('PUT', '/api/settings', { favourites: ['a'.repeat(70_000)] })
    expect(res.statusCode).toBe(413)
    expect(res.json()).toEqual({ error: expect.any(String) })
  })
})

describe('request checks', () => {
  it('rejects a wrong or missing Host on every route, static files included', async () => {
    for (const url of ['/api/news', '/', '/index.html', '/api/nothing']) {
      expect((await get(url, { host: 'evil.example:4310' })).statusCode).toBe(403)
      expect((await get(url, { host: '127.0.0.1:9999' })).statusCode).toBe(403)
    }
    expect((await get('/api/news', { host: 'localhost:4310' })).statusCode).toBe(200)
  })

  it('rejects a change without the X-Dashboard header or with a foreign Origin', async () => {
    expect((await send('POST', '/api/refresh', undefined, { host: '127.0.0.1:4310' })).statusCode).toBe(403)
    expect((await send('POST', '/api/refresh', undefined, { ...H, origin: 'http://evil.example' })).statusCode).toBe(403)
    expect((await send('POST', '/api/refresh', undefined, { ...H, origin: 'http://127.0.0.1:4311' })).statusCode).toBe(403)
    expect((await send('PUT', '/api/settings', {}, { host: '127.0.0.1:4310' })).statusCode).toBe(403)
    expect(run).not.toHaveBeenCalled()
  })

  it('requires X-Dashboard even when the Origin is ours', async () => {
    for (const origin of ['http://127.0.0.1:4310', 'http://localhost:4310']) {
      expect((await send('POST', '/api/refresh', undefined, { host: '127.0.0.1:4310', origin })).statusCode).toBe(403)
      expect((await send('POST', '/api/taste/reset', undefined, { host: '127.0.0.1:4310', origin })).statusCode).toBe(403)
      expect((await send('POST', '/api/refresh', undefined, { ...H, origin })).statusCode).toBe(202)
    }
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('rejects other methods such as OPTIONS and DELETE without the header', async () => {
    for (const method of ['OPTIONS', 'DELETE', 'PATCH'] as const) {
      const res = await app.inject({ method, url: '/api/settings', headers: { host: '127.0.0.1:4310', origin: 'http://127.0.0.1:4310' } })
      expect(res.statusCode).toBe(403)
      expect(res.headers['access-control-allow-origin']).toBeUndefined()
    }
  })

  it('uses the given port', async () => {
    await app.close()
    await build({ port: 5000 })
    expect((await get('/api/news', { host: '127.0.0.1:5000' })).statusCode).toBe(200)
    expect((await get('/api/news', { host: '127.0.0.1:4310' })).statusCode).toBe(403)
    expect((await send('POST', '/api/refresh', undefined, { ...H, host: '127.0.0.1:5000', origin: 'http://127.0.0.1:5000' })).statusCode).toBe(202)
  })

  it('never sends CORS headers and sets security headers', async () => {
    const res = await get('/api/news', { ...H, origin: 'http://127.0.0.1:4310' })
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['referrer-policy']).toBe('no-referrer')
    const csp = String(res.headers['content-security-policy'])
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/)
  })

  it('answers errors as JSON without internals', async () => {
    const res = await send('POST', '/api/refresh', undefined, { host: '127.0.0.1:4310' })
    expect(res.json()).toEqual({ error: expect.any(String) })
    const bad = await app.inject({ method: 'PUT', url: '/api/settings', headers: { ...H, 'content-type': 'application/json' }, payload: '{oops' })
    expect(bad.statusCode).toBe(400)
    expect(JSON.stringify(bad.json())).not.toMatch(/node_modules|\.ts|at /)
  })
})

describe('static files', () => {
  let root: string
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'api-test-')) })
  afterEach(() => { rmSync(root, { recursive: true, force: true }) })

  it('says to run npm run build when there is no page, and keeps the API', async () => {
    await app.close()
    await build({ webRoot: join(root, 'missing') })
    const res = await get('/')
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('text/plain')
    expect(res.body).toContain('npm run build')
    expect((await get('/api/news')).statusCode).toBe(200)
  })

  it('serves dist files and never the page for unknown API paths', async () => {
    mkdirSync(join(root, 'assets'))
    writeFileSync(join(root, 'index.html'), '<html>page</html>')
    writeFileSync(join(root, 'assets', 'a.js'), 'x')
    await app.close()
    await build({ webRoot: root })
    expect((await get('/')).body).toBe('<html>page</html>')
    expect((await get('/assets/a.js')).statusCode).toBe(200)
    const miss = await get('/api/nothing')
    expect(miss.statusCode).toBe(404)
    expect(miss.json()).toEqual({ error: expect.any(String) })
    expect((await get('/assets/%2e%2e/%2e%2e/package.json')).statusCode).not.toBe(200)
  })
})

describe('dev proxy origin', () => {
  it('rewrites only the Vite server\'s own origins', () => {
    expect(rewriteOrigin('http://localhost:5173', 5173, 4310)).toBe('http://127.0.0.1:4310')
    expect(rewriteOrigin('http://127.0.0.1:5173', 5173, 4310)).toBe('http://127.0.0.1:4310')
  })
  it('passes any other origin through so the API rejects it', () => {
    for (const o of ['http://evil.example', 'http://localhost:5174', 'https://localhost:5173', 'null', 'http://localhost:5173.evil.example']) {
      expect(rewriteOrigin(o, 5173, 4310)).toBe(o)
    }
    expect(rewriteOrigin(undefined, 5173, 4310)).toBeUndefined()
  })
})

describe('news is worked out once per change', () => {
  it('reuses the result until something changes, and never serves stale news', async () => {
    const read = vi.spyOn(store, 'storiesSince')
    await get('/api/news')
    await get('/api/news')
    expect(read).toHaveBeenCalledTimes(1)

    const id = await firstId()
    expect((await send('POST', `/api/stories/${id}/hide`)).statusCode).toBe(204)
    expect(JSON.stringify((await get('/api/news')).json())).not.toContain(id)

    store.upsertStories([story(2)]) // as a refresh does
    expect(JSON.stringify((await get('/api/news')).json())).toContain('GPT-2')

    await send('PUT', '/api/settings', { blocked: ['gpt'] })
    expect((await get('/api/news')).json().categories.every((c: { stories: unknown[] }) => c.stories.length === 0)).toBe(true)

    const before = read.mock.calls.length
    clock += 61_000 // ages and time limits move on
    await get('/api/news')
    expect(read.mock.calls.length).toBe(before + 1)
  })
})
