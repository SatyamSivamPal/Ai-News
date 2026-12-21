import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_WINDOW_MS, REFRESH_MS } from '../server/config.ts'
import { createRefresher, RETRY_MS, startScheduler } from '../server/refresh.ts'
import type { Refresher } from '../server/refresh.ts'
import type { Http, Source } from '../server/sources/index.ts'
import { openStore } from '../server/store.ts'
import type { Store } from '../server/store.ts'
import type { RawStory } from '../shared/types.ts'

const START = 1_800_000_000_000
const HOUR = 3_600_000
const MINUTE = 60_000
const http: Http = async () => ''
const now = () => Date.now()
const silent = () => {}

const story = (sourceId: string, n: number, publishedAt = START): RawStory => ({
  sourceId, title: `Story ${n}`, url: `https://example.com/${sourceId}/${n}`, publishedAt,
})
const okSource = (id: string, stories: RawStory[] = [story(id, 1)]): Source => ({ id, fetch: async () => stories })
const failSource = (id: string): Source => ({ id, fetch: async () => { throw new Error('boom') } })

let store: Store
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(START)
  store = openStore(':memory:')
})
afterEach(() => {
  vi.useRealTimers()
  store.close()
})

const make = (sources: Source[], log = silent) => createRefresher({ sources, store, http, now, log })
const stored = () => store.storiesSince(0).map((s) => s.url).sort()

describe('run', () => {
  it('shares one refresh between simultaneous calls', async () => {
    const fetch = vi.fn(async () => [story('a', 1)])
    const r = make([{ id: 'a', fetch }])
    const p1 = r.run()
    const p2 = r.run()
    expect(p2).toBe(p1)
    await Promise.all([p1, p2])
    expect(fetch).toHaveBeenCalledTimes(1)
    await r.run()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('lists a failing source and stores the others', async () => {
    const log = vi.fn()
    const r = make([okSource('a'), failSource('b'), okSource('c')], log)
    await r.run()
    expect(r.status().failedSources).toEqual(['b'])
    expect(stored()).toEqual(['https://example.com/a/1', 'https://example.com/c/1'])
    expect(log).toHaveBeenCalledTimes(1)
    expect(log.mock.calls[0][0]).toContain('b')
  })

  it('logs one short line for a long multi-line error and for a non-Error throw', async () => {
    const log = vi.fn()
    const noisy: Source = { id: 'noisy', fetch: async () => { throw new Error('line one\n\tline two\r\n' + 'x'.repeat(5000)) } }
    const weird: Source = { id: 'weird', fetch: async () => { throw 'plain\nstring' } }
    await make([noisy, weird, okSource('a')], log).run()
    expect(log).toHaveBeenCalledTimes(2)
    const [a, b] = log.mock.calls.map((c) => c[0] as string)
    expect(a).not.toMatch(/[\x00-\x1f]/)
    expect(a.startsWith('source noisy failed: line one line two xxx')).toBe(true)
    expect(a.length).toBeLessThanOrEqual('source noisy failed: '.length + 200)
    expect(b).toBe('source weird failed: plain string')
  })

  it('counts a synchronous throw as that source failing', async () => {
    const bad: Source = { id: 'bad', fetch: () => { throw new Error('sync') } }
    const r = make([bad, okSource('a')])
    await r.run()
    expect(r.status().failedSources).toEqual(['bad'])
    expect(stored()).toHaveLength(1)
  })

  it('gives every source the same now and since', async () => {
    const seen: { since: number; now: number }[] = []
    const spy = (id: string): Source => ({
      id,
      fetch: async (ctx) => {
        seen.push({ since: ctx.since, now: ctx.now })
        vi.setSystemTime(Date.now() + 1000)
        return []
      },
    })
    await make([spy('a'), spy('b')]).run()
    expect(seen).toEqual([
      { since: START - MAX_WINDOW_MS, now: START },
      { since: START - MAX_WINDOW_MS, now: START },
    ])
  })

  it('fetches at most 4 sources at once', async () => {
    let active = 0
    let peak = 0
    const slow = (id: string): Source => ({
      id,
      fetch: async () => {
        active++
        peak = Math.max(peak, active)
        await new Promise((res) => setTimeout(res, 10))
        active--
        return []
      },
    })
    const p = make(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(slow)).run()
    await vi.advanceTimersByTimeAsync(100)
    await p
    expect(peak).toBe(4)
  })

  it('skips disabled sources and succeeds when all are disabled', async () => {
    const fetch = vi.fn(async () => [])
    store.updateSettings({ disabledSources: ['a', 'b'] })
    const r = make([{ id: 'a', fetch }, { id: 'b', fetch }])
    await r.run()
    expect(fetch).not.toHaveBeenCalled()
    expect(r.status()).toEqual({ refreshing: false, lastRefreshAt: START, lastFailedAt: null, failedSources: [] })
  })

  it('stores each source as soon as it finishes', async () => {
    let release!: () => void
    const slow: Source = {
      id: 'slow',
      fetch: () => new Promise((res) => { release = () => res([story('slow', 1)]) }),
    }
    const r = make([okSource('fast'), slow])
    const p = r.run()
    await vi.advanceTimersByTimeAsync(0)
    expect(stored()).toEqual(['https://example.com/fast/1'])
    expect(r.status().refreshing).toBe(true)
    release()
    await p
    expect(stored()).toHaveLength(2)
    expect(r.status().refreshing).toBe(false)
  })

  it('drops stories older than the window and clamps future dates to now', async () => {
    const r = make([okSource('a', [
      story('a', 1, START - MAX_WINDOW_MS - 1),
      story('a', 2, START - MAX_WINDOW_MS),
      story('a', 3, START + HOUR),
    ])])
    await r.run()
    const rows = store.storiesSince(0)
    expect(rows.map((s) => [s.url.slice(-1), s.publishedAt]).sort()).toEqual([
      ['2', START - MAX_WINDOW_MS],
      ['3', START],
    ])
  })

  it('succeeds when one source succeeds with no stories', async () => {
    const r = make([okSource('a', []), failSource('b')])
    await r.run()
    expect(r.status().lastRefreshAt).toBe(START)
  })

  it('does not change lastRefreshAt when every source fails', async () => {
    const r = make([okSource('a')])
    await r.run()
    vi.setSystemTime(START + HOUR)
    const r2 = make([failSource('a'), failSource('b')])
    await r2.run()
    expect(r2.status()).toEqual({ refreshing: false, lastRefreshAt: START, lastFailedAt: START + HOUR, failedSources: ['a', 'b'] })
  })

  it('records the time the run finished and prunes old stories', async () => {
    store.upsertStories([story('a', 99, START - 15 * 24 * HOUR)])
    const slow: Source = {
      id: 'a',
      fetch: async () => { await new Promise((res) => setTimeout(res, 5000)); return [] },
    }
    const p = make([slow]).run()
    await vi.advanceTimersByTimeAsync(5000)
    await p
    expect(make([]).status().lastRefreshAt).toBe(START + 5000)
    expect(stored()).toEqual([])
  })

  it('keeps status across a restart and ignores damaged values', async () => {
    await make([okSource('a'), failSource('b')]).run()
    expect(make([]).status()).toEqual({ refreshing: false, lastRefreshAt: START, lastFailedAt: null, failedSources: ['b'] })
    store.setMeta('lastRefreshAt', 'banana')
    store.setMeta('failedSources', '{"x":1}')
    expect(make([]).status()).toEqual({ refreshing: false, lastRefreshAt: null, lastFailedAt: null, failedSources: [] })
    store.setMeta('failedSources', '[1,2')
    expect(make([]).status().failedSources).toEqual([])
  })

  it('logs one line when a run rejects', async () => {
    const log = vi.fn()
    const broken = { ...store, upsertStories: () => { throw new Error('disk\nfull') } } as Store
    const r = createRefresher({ sources: [okSource('a'), okSource('b')], store: broken, http, now, log })
    await expect(r.run()).rejects.toThrow()
    expect(log).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith('refresh failed: disk full')
  })

  it('rejects on a storage error and stops refreshing', async () => {
    const broken = { ...store, upsertStories: () => { throw new Error('disk full') } } as Store
    const r = createRefresher({ sources: [okSource('a')], store: broken, http, now, log: silent })
    await expect(r.run()).rejects.toThrow('disk full')
    expect(r.status().refreshing).toBe(false)
    expect(r.status().lastRefreshAt).toBeNull()
  })
})

describe('scheduler', () => {
  let stop: () => void = () => {}
  afterEach(() => stop())

  const counting = (): { r: Refresher; run: ReturnType<typeof vi.fn> } => {
    const inner = make([okSource('a')])
    const run = vi.fn(() => inner.run())
    return { r: { run, status: () => inner.status() }, run }
  }

  it('runs at start and again after 3 hours', async () => {
    const { r, run } = counting()
    stop = startScheduler(r, now)
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(REFRESH_MS - 2 * MINUTE)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2 * MINUTE)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('runs within a minute after the clock jumps 8 hours', async () => {
    const { r, run } = counting()
    stop = startScheduler(r, now)
    await vi.advanceTimersByTimeAsync(0)
    vi.setSystemTime(Date.now() + 8 * HOUR)
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('refreshes when the clock is set back before lastRefreshAt', async () => {
    const { r, run } = counting()
    stop = startScheduler(r, now)
    await vi.advanceTimersByTimeAsync(0)
    vi.setSystemTime(START - 5 * HOUR)
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('retries after 10 minutes when every source failed', async () => {
    const inner = make([failSource('a')])
    const run = vi.fn(() => inner.run())
    stop = startScheduler({ run, status: () => inner.status() }, now)
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)
    expect(inner.status().lastRefreshAt).toBeNull()
    await vi.advanceTimersByTimeAsync(RETRY_MS - 2 * MINUTE)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2 * MINUTE)
    expect(run).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(run).toHaveBeenCalledTimes(3)
  })

  it('retries after 10 minutes, not 3 hours, when run rejects, without an unhandled rejection', async () => {
    const broken = { ...store, upsertStories: () => { throw new Error('db') } } as Store
    const inner = createRefresher({ sources: [okSource('a')], store: broken, http, now, log: silent })
    const run = vi.fn(() => inner.run())
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      stop = startScheduler({ run, status: () => inner.status() }, now)
      await vi.advanceTimersByTimeAsync(RETRY_MS - MINUTE)
      expect(run).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(MINUTE)
      expect(run).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(0)
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  it('does not retry a failed manual run until 10 minutes later', async () => {
    let failing = false
    const flaky: Source = { id: 'a', fetch: async () => { if (failing) throw new Error('x'); return [] } }
    const inner = make([flaky])
    const run = vi.fn(() => inner.run())
    stop = startScheduler({ run, status: () => inner.status() }, now)
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)
    failing = true
    await inner.run() // manual run fails
    await vi.advanceTimersByTimeAsync(RETRY_MS - MINUTE)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('treats a manual run rejecting with a storage error the same way', async () => {
    let broken = false
    const flaky = { ...store, upsertStories: (s: RawStory[]) => { if (broken) throw new Error('disk full'); store.upsertStories(s) } } as Store
    const inner = createRefresher({ sources: [okSource('a')], store: flaky, http, now, log: silent })
    const run = vi.fn(() => inner.run())
    stop = startScheduler({ run, status: () => inner.status() }, now)
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)
    broken = true
    await expect(inner.run()).rejects.toThrow('disk full')
    await vi.advanceTimersByTimeAsync(RETRY_MS - MINUTE)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('always refreshes at start, even right after a recent refresh, then waits 3 hours', async () => {
    await make([okSource('a')]).run()
    vi.setSystemTime(START + 10 * MINUTE) // restart 10 minutes later
    const inner = make([okSource('a')])
    const run = vi.fn(() => inner.run())
    stop = startScheduler({ run, status: () => inner.status() }, now)
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(REFRESH_MS - 2 * MINUTE)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2 * MINUTE)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('retries every 10 minutes, not every minute, when the clock was set back and sources keep failing', async () => {
    const good = make([okSource('a')])
    await good.run() // lastRefreshAt = START
    vi.setSystemTime(START - 5 * HOUR) // clock set back: lastRefreshAt is in the future
    const inner = make([failSource('a')])
    const run = vi.fn(() => inner.run())
    stop = startScheduler({ run, status: () => ({ ...inner.status(), lastRefreshAt: START }) }, now)
    await vi.advanceTimersByTimeAsync(30 * MINUTE)
    expect(run.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(run.mock.calls.length).toBeLessThanOrEqual(4)
  })

  it('returns to the 3-hour rule after a success following failures', async () => {
    let failing = true
    const flaky: Source = { id: 'a', fetch: async () => { if (failing) throw new Error('x'); return [] } }
    const inner = make([flaky])
    const run = vi.fn(() => inner.run())
    stop = startScheduler({ run, status: () => inner.status() }, now)
    await vi.advanceTimersByTimeAsync(0)
    failing = false
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(run).toHaveBeenCalledTimes(2)
    expect(inner.status().lastFailedAt).toBeNull()
    await vi.advanceTimersByTimeAsync(RETRY_MS * 2)
    expect(run).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(run).toHaveBeenCalledTimes(3)
  })

  it('does not start a second refresh while one is running', async () => {
    let release!: () => void
    const run = vi.fn(() => new Promise<void>((res) => { release = res }))
    stop = startScheduler({ run, status: () => ({ refreshing: true, lastRefreshAt: null, lastFailedAt: null, failedSources: [] }) }, now)
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    expect(run).toHaveBeenCalledTimes(1)
    release()
  })

  it('stops, and stopping twice is safe', async () => {
    const { r, run } = counting()
    stop = startScheduler(r, now)
    await vi.advanceTimersByTimeAsync(0)
    stop()
    stop()
    await vi.advanceTimersByTimeAsync(4 * HOUR)
    expect(run).toHaveBeenCalledTimes(1)
  })
})
