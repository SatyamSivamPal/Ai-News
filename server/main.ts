import { createServer } from 'node:http'
import type { Server } from 'node:http'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApi, DEFAULT_PORT } from './api.ts'
import { createRefresher, startScheduler } from './refresh.ts'
import { ALL_SOURCES, createHttp } from './sources/index.ts'
import type { Http, Source } from './sources/index.ts'
import { openStore } from './store.ts'

const HOST = '127.0.0.1'
const PROBE_TIMEOUT_MS = 3000
const PROBE_TRIES = 3
const PROBE_PAUSE_MS = 200
const root = resolve(import.meta.dirname, '..')

/** <project root>/data unless DASHBOARD_DATA_DIR says otherwise. */
/** The port: 4310, or DASHBOARD_PORT when it is a valid port of 1024 or more (used by tests). */
export function portFrom(env: Record<string, string | undefined>): number {
  const port = Number(env.DASHBOARD_PORT)
  return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_PORT
}

export function dataDir(env: Record<string, string | undefined>): string {
  const override = env.DASHBOARD_DATA_DIR
  return override ? resolve(override) : resolve(root, 'data')
}

/** Does the given fetch answer like this dashboard's /api/news? */
export async function isDashboard(fetchNews: () => Promise<Response>): Promise<boolean> {
  try {
    const res = await fetchNews()
    if (!res.ok) return false
    const body: unknown = await res.json()
    return typeof body === 'object' && body !== null && Array.isArray((body as { categories?: unknown }).categories)
      && 'refreshing' in body && 'failedSources' in body
  } catch {
    return false
  }
}

export interface ShutdownParts {
  stopScheduler: () => void
  closeServer: () => Promise<void>
  closeStore: () => void
  report?: (message: string) => void
}

/** One shutdown for all callers: every step runs, a failing step is reported, and the result never rejects. */
export function createShutdown(parts: ShutdownParts): () => Promise<void> {
  const report = parts.report ?? console.error
  let done: Promise<void> | null = null
  async function step(name: string, fn: () => void | Promise<void>): Promise<void> {
    try { await fn() } catch (err) { report(`shutdown: ${name} failed: ${err instanceof Error ? err.message : String(err)}`) }
  }
  return () => {
    done ??= (async () => {
      await step('scheduler', parts.stopScheduler)
      await step('server', parts.closeServer)
      await step('store', parts.closeStore)
    })()
    return done
  }
}

export interface StartOptions {
  port: number
  dataDir: string
  sources?: Source[]
  http?: Http
  now?: () => number
  log?: (message: string) => void
  error?: (message: string) => void
}

export type StartResult = { code: number } | { stop: () => Promise<void> }

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Holds the port for good before anything else happens; the API takes over the same server once it is ready. */
export async function startDashboard(opts: StartOptions): Promise<StartResult> {
  const { port } = opts
  const now = opts.now ?? Date.now
  const log = opts.log ?? console.log
  const error = opts.error ?? console.error
  const url = `http://${HOST}:${port}`

  let handler: Parameters<typeof createServer>[1] = (_req, res) => { res.statusCode = 503; res.end('Starting') }
  const server: Server = createServer((req, res) => handler!(req, res))

  try {
    await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(port, HOST, ok) })
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err
    for (let i = 0; i < PROBE_TRIES; i++) {
      if (i > 0) await pause(PROBE_PAUSE_MS) // the other copy may still be starting
      if (await isDashboard(() => fetch(`${url}/api/news`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) }))) {
        log(`Dashboard is already running at ${url}`)
        return { code: 0 }
      }
    }
    error(`Port ${port} is used by another program, so the dashboard cannot start. Close that program and try again.`)
    return { code: 1 }
  }

  const release = () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections() })
  let store: ReturnType<typeof openStore>
  try {
    store = openStore(resolve(opts.dataDir, 'news.db'))
  } catch (err) {
    await release()
    error(`Could not open the database in ${opts.dataDir}: ${err instanceof Error ? err.message : String(err)}`)
    return { code: 1 }
  }
  try {
    const refresher = createRefresher({ sources: opts.sources ?? ALL_SOURCES, store, http: opts.http ?? createHttp(), now })
    const app = createApi({ store, refresher, now, port })
    await app.ready()
    handler = (req, res) => app.routing(req, res)
    const stopScheduler = startScheduler(refresher, now)
    log(`Dashboard running at ${url}`)
    return {
      stop: createShutdown({
        stopScheduler,
        closeServer: async () => { await release(); await app.close() },
        closeStore: () => store.close(),
        report: error,
      }),
    }
  } catch (err) {
    await release()
    store.close()
    throw err
  }
}

async function main(): Promise<number> {
  const started = await startDashboard({ port: portFrom(process.env), dataDir: dataDir(process.env) })
  if ('code' in started) return started.code
  return new Promise((done) => {
    const stop = () => { void started.stop().then(() => done(0)) }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code), (err: unknown) => {
    console.error('Dashboard failed to start:', err instanceof Error ? err.message : String(err))
    process.exit(1)
  })
}
