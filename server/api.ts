import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import fastifyStatic from '@fastify/static'
import Fastify from 'fastify'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { Settings, Story } from '../shared/types.ts'
import { RETENTION_MS, SOURCES } from './config.ts'
import { newsFromRanked, rankedStories } from './pipeline/index.ts'
import type { NewsInput, NewsView } from './pipeline/index.ts'
import type { Refresher } from './refresh.ts'
import type { Action, Store } from './store.ts'

export interface ApiDeps {
  store: Store
  refresher: Refresher
  now: () => number
  /** Folder with the built page. Defaults to <project root>/dist. */
  webRoot?: string
  /** The port the server listens on, used for the Host and Origin checks. */
  port?: number
}

export const DEFAULT_PORT = 4870
const BODY_LIMIT = 64 * 1024
const MINUTE = 60_000
const MAX_ENTRIES = 50
const MAX_ENTRY_LENGTH = 60
const STORY_ID = /^[0-9a-f]{16}$/
const ACTIONS = new Set(['open', 'save', 'hide', 'unsave'])
const SOURCE_IDS = new Set(SOURCES.map((s) => s.id))
const SOURCE_LIST = SOURCES.map(({ id, name }) => ({ id, name }))
const SOURCE_NAMES = new Map(SOURCES.map((s) => [s.id, s.name]))
const DEFAULT_WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')

const CSP = ["default-src 'self'", "img-src 'self' data:", "style-src 'self' 'unsafe-inline'",
  "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ')

/** Validates a partial settings patch. Returns the cleaned patch, or an error message. */
export function parseSettingsPatch(body: unknown): { patch: Partial<Settings> } | { error: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { error: 'Body must be an object' }
  const patch: Partial<Settings> = {}
  for (const [key, value] of Object.entries(body)) {
    if (key === 'favourites' || key === 'blocked') {
      if (!Array.isArray(value) || value.length > MAX_ENTRIES) return { error: `${key} must be a list of at most ${MAX_ENTRIES} entries` }
      const seen = new Set<string>()
      const clean: string[] = []
      for (const item of value) {
        if (typeof item !== 'string') return { error: `${key} entries must be text` }
        const text = item.trim()
        if (text === '' || text.length > MAX_ENTRY_LENGTH) return { error: `${key} entries must be 1 to ${MAX_ENTRY_LENGTH} characters` }
        if (!seen.has(text.toLowerCase())) { seen.add(text.toLowerCase()); clean.push(text) }
      }
      patch[key] = clean
    } else if (key === 'disabledSources') {
      if (!Array.isArray(value) || !value.every((v) => typeof v === 'string' && SOURCE_IDS.has(v))) return { error: 'disabledSources must be a list of known source ids' }
      patch.disabledSources = [...new Set(value as string[])]
    } else if (key === 'reducedEffects') {
      if (value !== true && value !== false && value !== null) return { error: 'reducedEffects must be true, false or null' }
      patch.reducedEffects = value
    } else {
      return { error: `Unknown setting: ${key.slice(0, 40)}` }
    }
  }
  return { patch }
}

export function createApi(deps: ApiDeps): FastifyInstance {
  const { store, refresher, now } = deps
  const port = deps.port ?? DEFAULT_PORT
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`])
  const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`])
  const webRoot = deps.webRoot ?? DEFAULT_WEB_ROOT
  const app = Fastify({ bodyLimit: BODY_LIMIT })

  const fail = (reply: FastifyReply, code: number, error: string) => reply.code(code).send({ error })
  /**
   * Ranking every stored story takes up to a second once a week of news has built up, and the page asks every minute.
   * So the result is kept until the store changes or a minute passes, which is when ages and time limits move on.
   */
  let worked: { key: string; ranked: Story[][]; news: NewsView } | null = null
  const ranked = () => {
    const at = now()
    const key = `${store.version()}:${Math.floor(at / MINUTE)}`
    if (worked?.key !== key) {
      const input: NewsInput = {
        stories: store.storiesSince(at - RETENTION_MS),
        hiddenIds: store.hiddenIds(), taste: store.taste(), settings: store.settings(), now: at,
      }
      const sorted = rankedStories(input)
      worked = { key, ranked: sorted, news: newsFromRanked(sorted, at) }
    }
    return worked
  }
  const settingsView = () => ({ settings: store.settings(), sources: SOURCE_LIST })

  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Referrer-Policy', 'no-referrer')
    reply.header('Content-Security-Policy', CSP)
    if (req.url.startsWith('/api')) reply.header('Cache-Control', 'no-store')
    if (!hosts.has((req.headers.host ?? '').toLowerCase())) return fail(reply, 403, 'Forbidden host')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const origin = req.headers.origin
      if (req.headers['x-dashboard'] !== '1' || (origin !== undefined && !origins.has(origin))) {
        return fail(reply, 403, 'Forbidden request')
      }
    }
  })

  app.setErrorHandler((err: { statusCode?: number }, _req, reply) => {
    const code = err.statusCode !== undefined && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500
    if (code === 500) console.error('request failed:', err instanceof Error ? err.message : String(err))
    return fail(reply, code, code === 413 ? 'Request body too large' : code === 500 ? 'Internal error' : 'Invalid request')
  })
  app.setNotFoundHandler((_req, reply) => fail(reply, 404, 'Not found'))

  app.get('/api/news', async () => {
    const status = refresher.status()
    return {
      ...ranked().news,
      lastRefreshAt: status.lastRefreshAt,
      refreshing: status.refreshing,
      failedSources: status.failedSources.flatMap((id) => (SOURCE_NAMES.has(id) ? [{ id, name: SOURCE_NAMES.get(id)! }] : [])),
    }
  })

  app.post('/api/refresh', async (_req, reply) => {
    refresher.run().catch(() => {}) // the refresher logs its own failures
    return reply.code(202).send({ started: true })
  })

  app.post<{ Params: { id: string; action: string } }>('/api/stories/:id/:action', async (req, reply) => {
    const { id, action } = req.params
    if (!STORY_ID.test(id) || !ACTIONS.has(action)) return fail(reply, 404, 'Not found')
    const saved = store.saved().find((s) => s.id === id || s.memberIds.includes(id))
    if (action === 'unsave') {
      if (!saved) return fail(reply, 404, 'Not found')
      store.unsave(saved.id)
      return reply.code(204).send()
    }
    const found: Story | undefined = ranked().ranked.flat().find((s) => s.id === id || s.memberIds.includes(id)) ?? saved
    if (!found) {
      if (action === 'hide' && store.hiddenIds().has(id)) return reply.code(204).send()
      return fail(reply, 404, 'Not found')
    }
    store.recordAction(found, action as Action, now())
    return reply.code(204).send()
  })

  app.get('/api/saved', async () => store.saved())
  app.post('/api/taste/reset', async (_req, reply) => {
    store.resetTaste()
    return reply.code(204).send()
  })
  app.get('/api/settings', async () => settingsView())
  app.put('/api/settings', async (req, reply) => {
    const parsed = parseSettingsPatch(req.body)
    if ('error' in parsed) return fail(reply, 400, parsed.error)
    store.updateSettings(parsed.patch)
    return settingsView()
  })

  if (existsSync(join(webRoot, 'index.html'))) {
    void app.register(fastifyStatic, { root: webRoot })
  } else {
    app.get('/', async (_req, reply) =>
      reply.type('text/plain; charset=utf-8').send('The page is not built yet. Run `npm run build`, then reload.\n'))
  }
  return app
}
