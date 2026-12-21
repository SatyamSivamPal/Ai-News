import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createShutdown, dataDir, isDashboard, startDashboard } from '../server/main.ts'

describe('dataDir', () => {
  it('is <project root>/data by default, whatever the current directory', () => {
    expect(dataDir({})).toBe(resolve(import.meta.dirname, '..', 'data'))
  })
  it('can be overridden with DASHBOARD_DATA_DIR', () => {
    expect(dataDir({ DASHBOARD_DATA_DIR: 'C:/tmp/trial' })).toBe(resolve('C:/tmp/trial'))
    expect(dataDir({ DASHBOARD_DATA_DIR: '' })).toBe(resolve(import.meta.dirname, '..', 'data'))
  })
})

describe('isDashboard', () => {
  const answer = (body: unknown, ok = true) => async () => ({ ok, json: async () => body }) as Response
  const news = { categories: [], top: [], refreshing: false, lastRefreshAt: null, failedSources: [] }

  it('recognises a dashboard answer', async () => {
    expect(await isDashboard(answer(news))).toBe(true)
  })
  it('rejects other answers and errors', async () => {
    expect(await isDashboard(answer(news, false))).toBe(false)
    expect(await isDashboard(answer({ hello: 1 }))).toBe(false)
    expect(await isDashboard(answer(null))).toBe(false)
    expect(await isDashboard(async () => { throw new Error('refused') })).toBe(false)
    expect(await isDashboard(async () => ({ ok: true, json: async () => { throw new SyntaxError('x') } }) as unknown as Response)).toBe(false)
  })
})

describe('createShutdown', () => {
  const parts = () => ({
    stopScheduler: vi.fn(), closeServer: vi.fn(async () => {}), closeStore: vi.fn(), report: vi.fn(),
  })

  it('stops the scheduler, closes the server and the store, once, even when called twice', async () => {
    const p = parts()
    const shutdown = createShutdown(p)
    await Promise.all([shutdown(), shutdown()])
    await shutdown()
    expect(p.stopScheduler).toHaveBeenCalledOnce()
    expect(p.closeServer).toHaveBeenCalledOnce()
    expect(p.closeStore).toHaveBeenCalledOnce()
  })

  it('still runs the later steps and does not reject when a step fails', async () => {
    const p = parts()
    p.stopScheduler.mockImplementation(() => { throw new Error('a') })
    p.closeServer.mockRejectedValue(new Error('b'))
    await expect(createShutdown(p)()).resolves.toBeUndefined()
    expect(p.closeStore).toHaveBeenCalledOnce()
    expect(p.report).toHaveBeenCalledTimes(2)
  })
})

describe('startDashboard', () => {
  let root: string
  let other: Server | undefined
  const stops: (() => Promise<void>)[] = []
  const out = { log: [] as string[], error: [] as string[] }
  const opts = (port: number, dir = join(root, 'data')) => ({
    port, dataDir: dir, sources: [], http: async () => '', now: () => Date.now(),
    log: (m: string) => out.log.push(m), error: (m: string) => out.error.push(m),
  })

  async function freePort(): Promise<number> {
    const s = createServer()
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
    const { port } = s.address() as { port: number }
    await new Promise((r) => s.close(r))
    return port
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'main-test-'))
    out.log.length = 0
    out.error.length = 0
  })
  afterEach(async () => {
    for (const stop of stops.splice(0)) await stop()
    await new Promise((r) => (other ? other.close(r) : r(null)))
    other = undefined
    rmSync(root, { recursive: true, force: true })
  })

  it('serves the API, prints one line, and stops cleanly', async () => {
    const port = await freePort()
    const r = await startDashboard(opts(port))
    expect('stop' in r).toBe(true)
    if (!('stop' in r)) return
    stops.push(r.stop)
    expect(out.log).toEqual([`Dashboard running at http://127.0.0.1:${port}`])
    expect(existsSync(join(root, 'data', 'news.db'))).toBe(true)
    const res = await fetch(`http://127.0.0.1:${port}/api/news`)
    expect(res.status).toBe(200)
    await r.stop()
    await expect(fetch(`http://127.0.0.1:${port}/api/news`)).rejects.toThrow()
  })

  it('reports an already running dashboard with exit code 0 and never creates its data folder', async () => {
    const port = await freePort()
    const first = await startDashboard(opts(port))
    if ('stop' in first) stops.push(first.stop)
    const second = join(root, 'second')
    const r = await startDashboard(opts(port, second))
    expect(r).toEqual({ code: 0 })
    expect(out.log).toContain(`Dashboard is already running at http://127.0.0.1:${port}`)
    expect(existsSync(second)).toBe(false)
  })

  it('reports another program on the port with exit code 1 and leaves the data folder alone', async () => {
    other = createServer((_req, res) => { res.statusCode = 404; res.end('nope') })
    await new Promise<void>((r) => other!.listen(0, '127.0.0.1', r))
    const { port } = other.address() as { port: number }
    const r = await startDashboard(opts(port))
    expect(r).toEqual({ code: 1 })
    expect(out.error.join('\n')).toContain(`Port ${port} is used by another program`)
    expect(existsSync(join(root, 'data'))).toBe(false)
  })

  it('releases the port and exits with 1 when the database cannot be opened', async () => {
    const port = await freePort()
    const blocker = join(root, 'file')
    writeFileSync(blocker, 'x')
    const r = await startDashboard(opts(port, join(blocker, 'data'))) // a folder inside a file
    expect(r).toEqual({ code: 1 })
    expect(out.error.join('\n')).toMatch(/could not open/i)
    const again = createServer()
    await new Promise<void>((res, rej) => { again.once('error', rej); again.listen(port, '127.0.0.1', res) })
    await new Promise((res) => again.close(res))
  })
})

describe('portFrom', () => {
  it('uses DASHBOARD_PORT only when it is a usable port', async () => {
    const { portFrom } = await import('../server/main.ts')
    expect(portFrom({})).toBe(4870)
    expect(portFrom({ DASHBOARD_PORT: '5123' })).toBe(5123)
    for (const bad of ['80', 'abc', '70000', '4870.5', '']) expect(portFrom({ DASHBOARD_PORT: bad })).toBe(4870)
  })
})
