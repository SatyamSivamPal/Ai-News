import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApi, DEFAULT_PORT } from './api.ts'
import { createRefresher, startScheduler } from './refresh.ts'
import { ALL_SOURCES, createHttp } from './sources/index.ts'
import { openStore } from './store.ts'

const HOST = '127.0.0.1'
const PROBE_TIMEOUT_MS = 3000
const root = resolve(import.meta.dirname, '..')

/** <project root>/data unless DASHBOARD_DATA_DIR says otherwise. */
export function dataDir(env: Record<string, string | undefined>): string {
  const override = env.DASHBOARD_DATA_DIR
  return override ? resolve(override) : resolve(root, 'data')
}

/** Takes the port briefly to see whether it is free. Nothing else is touched before the port is ours. */
export function claimPort(port: number): Promise<'free' | 'busy'> {
  return new Promise((resolveClaim, reject) => {
    const probe = createServer()
    probe.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') resolveClaim('busy')
      else reject(err)
    })
    probe.listen(port, HOST, () => probe.close(() => resolveClaim('free')))
  })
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

/** Prints why the port is unavailable and returns the exit code. */
async function explainBusyPort(port: number): Promise<number> {
  const url = `http://${HOST}:${port}`
  const ours = await isDashboard(() => fetch(`${url}/api/news`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) }))
  if (ours) {
    console.log(`Dashboard is already running at ${url}`)
    return 0
  }
  console.error(`Port ${port} is used by another program, so the dashboard cannot start. Close that program and try again.`)
  return 1
}

async function main(): Promise<number> {
  const port = DEFAULT_PORT
  if (await claimPort(port) === 'busy') return explainBusyPort(port)

  const store = openStore(resolve(dataDir(process.env), 'news.db'))
  const refresher = createRefresher({ sources: ALL_SOURCES, store, http: createHttp(), now: Date.now })
  const app = createApi({ store, refresher, now: Date.now, port })
  try {
    await app.listen({ host: HOST, port })
  } catch (err) {
    store.close()
    if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') return explainBusyPort(port)
    throw err
  }
  const stopScheduler = startScheduler(refresher, Date.now)
  console.log(`Dashboard running at http://${HOST}:${port}`)

  return new Promise((done) => {
    let stopping = false
    const stop = () => {
      if (stopping) return
      stopping = true
      stopScheduler()
      void app.close().finally(() => { store.close(); done(0) })
    }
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
