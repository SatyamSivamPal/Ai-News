import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import type { RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { createApi } from '../../server/api.ts'
import { SOURCES } from '../../server/config.ts'
import { createRefresher } from '../../server/refresh.ts'
import type { Source } from '../../server/sources/index.ts'
import { openStore } from '../../server/store.ts'
import type { Store } from '../../server/store.ts'
import type { RawStory } from '../../shared/types.ts'

const dist = resolve(import.meta.dirname, '../../dist')

export interface TestServer {
  url: string
  store: Store
  /** What the sources return on the next refresh, each its own. */
  stories: RawStory[]
  /** Ids of sources that fail on the next refresh. */
  failing: string[]
  refresh(): Promise<void>
  /** Keeps refreshes running until the returned function is called. */
  holdRefresh(): () => void
  /** Ends the server, as if the dashboard had been closed. */
  stop(): Promise<void>
}

/** The real API and store, in memory, on a free port, with fixture sources instead of the internet. */
export async function startTestServer(): Promise<TestServer> {
  if (!existsSync(resolve(dist, 'index.html'))) throw new Error('Run `npm run build` before the browser tests')

  const store = openStore(':memory:')
  let gate = Promise.resolve()
  const sources: Source[] = SOURCES.map(({ id }) => ({
    id,
    async fetch() {
      await gate
      if (state.failing.includes(id)) throw new Error('fixture failure')
      return state.stories.filter((s) => s.sourceId === id)
    },
  }))
  const refresher = createRefresher({ sources, store, http: noNetwork, now: Date.now, log: () => {} })

  let handler: RequestListener = () => {}
  const server = createServer((req, res) => handler(req, res))
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const { port } = server.address() as AddressInfo
  const app = createApi({ store, refresher, now: Date.now, port, webRoot: dist })
  await app.ready()
  handler = (req, res) => app.routing(req, res)

  let stopped: Promise<void> | null = null
  const state: TestServer = {
    url: `http://127.0.0.1:${port}`,
    store,
    stories: [],
    failing: [],
    refresh: () => refresher.run(),
    holdRefresh() {
      let release = () => {}
      gate = new Promise((ok) => { release = ok })
      return release
    },
    stop() {
      stopped ??= (async () => {
        await new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections() })
        await app.close()
      })()
      return stopped
    },
  }
  return state
}

async function noNetwork(): Promise<never> {
  throw new Error('Browser tests must not use the network')
}
