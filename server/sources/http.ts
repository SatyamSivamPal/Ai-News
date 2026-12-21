export type Http = (url: string) => Promise<string>

export interface HttpOptions {
  fetchImpl?: typeof fetch
  timeoutMs?: number
  maxBytes?: number
}

export const USER_AGENT = 'news-dashboard/0.1'

class NoRetryError extends Error {}

async function readLimited(res: Response, maxBytes: number): Promise<string> {
  const declared = Number(res.headers.get('content-length'))
  if (declared > maxBytes) throw new NoRetryError(`response too large (${declared} bytes)`)
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new NoRetryError(`response too large (over ${maxBytes} bytes)`)
    }
    chunks.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

export function createHttp(opts: HttpOptions = {}): Http {
  const fetchImpl = opts.fetchImpl ?? fetch
  const timeoutMs = opts.timeoutMs ?? 15_000
  const maxBytes = opts.maxBytes ?? 10 * 1024 * 1024

  async function attempt(url: string): Promise<string> {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT }, signal: ctrl.signal })
      if (res.status >= 500) throw new Error(`HTTP ${res.status} from ${url}`)
      if (!res.ok) throw new NoRetryError(`HTTP ${res.status} from ${url}`)
      return await readLimited(res, maxBytes)
    } catch (e) {
      if (ctrl.signal.aborted) throw new NoRetryError(`timed out after ${timeoutMs} ms: ${url}`)
      throw e
    } finally {
      clearTimeout(timer)
    }
  }

  return async (url) => {
    try {
      return await attempt(url)
    } catch (e) {
      if (e instanceof NoRetryError) throw e
      return await attempt(url)
    }
  }
}
