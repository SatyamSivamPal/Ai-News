import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHttp } from '../../server/sources/http.ts'

const ok = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, ...init })
afterEach(() => vi.useRealTimers())

describe('createHttp', () => {
  it('sends only the User-Agent and returns the body', async () => {
    const fetchImpl = vi.fn(async () => ok('hello'))
    const http = createHttp({ fetchImpl })
    expect(await http('https://x.test/a')).toBe('hello')
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://x.test/a')
    expect(init.headers).toEqual({ 'User-Agent': 'news-dashboard/0.1' })
  })

  it('retries once after a network error', async () => {
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(ok('second'))
    expect(await createHttp({ fetchImpl })('https://x.test')).toBe('second')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('retries once after a 5xx and then gives up', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 503 }))
    await expect(createHttp({ fetchImpl })('https://x.test')).rejects.toThrow(/503/)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('does not retry a 4xx', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 404 }))
    await expect(createHttp({ fetchImpl })('https://x.test')).rejects.toThrow(/404/)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('rejects after 15 seconds', async () => {
    vi.useFakeTimers()
    const fetchImpl = vi.fn((_u: unknown, init?: RequestInit) => new Promise<Response>((_res, rej) => {
      init!.signal!.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))
    }))
    const p = createHttp({ fetchImpl: fetchImpl as unknown as typeof fetch })('https://x.test')
    const assertion = expect(p).rejects.toThrow(/timed out after 15000/)
    await vi.advanceTimersByTimeAsync(14_999)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await assertion
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('times out while the body is still streaming', async () => {
    vi.useFakeTimers()
    const fetchImpl = vi.fn(async (_u: unknown, init?: RequestInit) => {
      const body = new ReadableStream({
        start(c) { init!.signal!.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))) },
      })
      return new Response(body)
    })
    const p = createHttp({ fetchImpl: fetchImpl as unknown as typeof fetch })('https://x.test')
    const assertion = expect(p).rejects.toThrow(/timed out/)
    await vi.advanceTimersByTimeAsync(15_000)
    await assertion
  })

  it('rejects a body over the limit while reading, without pulling the rest', async () => {
    let pulled = 0
    const body = new ReadableStream<Uint8Array>({
      pull(c) { pulled++; c.enqueue(new Uint8Array(400)) },
    }, { highWaterMark: 0 })
    const fetchImpl = vi.fn(async () => new Response(body))
    await expect(createHttp({ fetchImpl, maxBytes: 1000 })('https://x.test')).rejects.toThrow(/too large/)
    expect(pulled).toBeLessThanOrEqual(4)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('rejects early when content-length is over the limit', async () => {
    const fetchImpl = vi.fn(async () => ok('x', { headers: { 'content-length': '5000' } }))
    await expect(createHttp({ fetchImpl, maxBytes: 1000 })('https://x.test')).rejects.toThrow(/too large/)
  })

  it('accepts a body exactly at the limit', async () => {
    const fetchImpl = vi.fn(async () => ok('x'.repeat(1000)))
    expect((await createHttp({ fetchImpl, maxBytes: 1000 })('https://x.test')).length).toBe(1000)
  })
})
