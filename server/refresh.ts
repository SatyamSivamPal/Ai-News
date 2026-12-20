import { MAX_WINDOW_MS, REFRESH_MS } from './config.ts'
import type { Http, Source } from './sources/index.ts'
import type { Store } from './store.ts'

export interface RefreshStatus {
  refreshing: boolean
  lastRefreshAt: number | null
  /** Finish time of the last attempt if it was unsuccessful, else null. Memory only. */
  lastFailedAt: number | null
  failedSources: string[]
}

export interface Refresher {
  run(): Promise<void>
  status(): RefreshStatus
}

export const CHECK_MS = 60_000
export const RETRY_MS = 10 * 60_000
const CONCURRENCY = 4
const LOG_MESSAGE_MAX = 200
const META_LAST = 'lastRefreshAt'
const META_FAILED = 'failedSources'

export interface RefresherDeps {
  sources: Source[]
  store: Store
  http: Http
  now: () => number
  log?: (message: string) => void
}

function readLast(store: Store): number | null {
  const raw = store.getMeta(META_LAST)
  if (raw === null || raw.trim() === '') return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

function readFailed(store: Store): string[] {
  const raw = store.getMeta(META_FAILED)
  if (raw === null) return []
  try {
    const v: unknown = JSON.parse(raw)
    return Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : []
  } catch (err) {
    if (err instanceof SyntaxError) return []
    throw err
  }
}

function shortMessage(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err)
  return text.replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim().slice(0, LOG_MESSAGE_MAX)
}

export function createRefresher(deps: RefresherDeps): Refresher {
  const { sources, store, http, now } = deps
  const log = deps.log ?? console.error
  let current: Promise<void> | null = null
  let lastFailedAt: number | null = null

  async function refresh(): Promise<void> {
    const startedAt = now()
    const since = startedAt - MAX_WINDOW_MS
    const disabled = new Set(store.settings().disabledSources)
    const active = sources.filter((s) => !disabled.has(s.id))
    const failed = new Set<string>()
    let succeeded = active.length === 0
    let storageError: { error: unknown } | null = null
    let next = 0

    async function worker(): Promise<void> {
      while (storageError === null && next < active.length) {
        const source = active[next++]
        let stories
        try {
          stories = await source.fetch({ since, now: startedAt, http })
        } catch (err) {
          failed.add(source.id)
          log(`source ${source.id} failed: ${shortMessage(err)}`)
          continue
        }
        try {
          store.upsertStories(stories
            .filter((s) => s.publishedAt >= since)
            .map((s) => (s.publishedAt > startedAt ? { ...s, publishedAt: startedAt } : s)))
          succeeded = true
        } catch (err) {
          storageError = { error: err }
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, active.length) }, worker))
    if (storageError !== null) throw (storageError as { error: unknown }).error

    store.setMeta(META_FAILED, JSON.stringify(active.filter((s) => failed.has(s.id)).map((s) => s.id)))
    if (succeeded) {
      const finishedAt = now()
      store.setMeta(META_LAST, String(finishedAt))
      store.prune(finishedAt)
      lastFailedAt = null
    } else {
      lastFailedAt = now()
    }
  }

  return {
    run() {
      if (current) return current
      const p = refresh().catch((err: unknown) => {
        lastFailedAt = now()
        log(`refresh failed: ${shortMessage(err)}`)
        throw err
      }).finally(() => { current = null })
      current = p
      return p
    },
    status() {
      return { refreshing: current !== null, lastRefreshAt: readLast(store), lastFailedAt, failedSources: readFailed(store) }
    },
  }
}

/** Refreshes at start, then checks every minute whether a refresh is due, using only the refresher's status. */
export function startScheduler(refresher: Refresher, now: () => number): () => void {
  let busy = false

  function due(t: number): boolean {
    const { lastRefreshAt, lastFailedAt } = refresher.status()
    if (lastFailedAt !== null) return t < lastFailedAt || t - lastFailedAt >= RETRY_MS
    return lastRefreshAt === null || t < lastRefreshAt || t - lastRefreshAt >= REFRESH_MS
  }

  async function tick(force: boolean): Promise<void> {
    if (busy) return
    busy = true
    try {
      if (force || due(now())) await refresher.run()
    } catch {
      // run() records its own failure in status(); the next due check decides when to retry
    } finally {
      busy = false
    }
  }

  void tick(true) // startup always refreshes
  const timer = setInterval(() => void tick(false), CHECK_MS)
  return () => clearInterval(timer)
}
