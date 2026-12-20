import { createServer } from 'node:http'
import type { Server } from 'node:http'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { claimPort, dataDir, isDashboard } from '../server/main.ts'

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

describe('claimPort', () => {
  let other: Server | undefined
  afterEach(() => { other?.close(); other = undefined })

  it('reports a taken port as busy and a free one as claimed', async () => {
    other = createServer()
    await new Promise<void>((r) => other!.listen(0, '127.0.0.1', r))
    const { port } = other.address() as { port: number }
    expect(await claimPort(port)).toBe('busy')
    other.close()
    other = undefined
    await new Promise((r) => setTimeout(r, 50))
    expect(await claimPort(port)).toBe('free')
  })
})
