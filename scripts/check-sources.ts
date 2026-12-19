import { ALL_SOURCES, createHttp } from '../server/sources/index.ts'
import { MAX_WINDOW_MS } from '../server/config.ts'

const http = createHttp()
const now = Date.now()
const since = now - MAX_WINDOW_MS
const CONCURRENCY = 4

interface Result { id: string; line: string; failed: boolean }

async function check(id: string, run: () => Promise<{ length: number; newest: number }>): Promise<Result> {
  try {
    const { length, newest } = await run()
    const date = length ? new Date(newest).toISOString() : '-'
    return { id, line: `${id.padEnd(22)} ${String(length).padStart(4)}  newest ${date}`, failed: false }
  } catch (e) {
    return { id, line: `${id.padEnd(22)} ERROR  ${e instanceof Error ? e.message : String(e)}`, failed: true }
  }
}

const queue = [...ALL_SOURCES]
const results: Result[] = []
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  for (let s = queue.shift(); s; s = queue.shift()) {
    const src = s
    results.push(await check(src.id, async () => {
      const stories = await src.fetch({ since, now, http })
      return { length: stories.length, newest: Math.max(0, ...stories.map((x) => x.publishedAt)) }
    }))
  }
}))

const order = new Map(ALL_SOURCES.map((s, i) => [s.id, i]))
results.sort((a, b) => order.get(a.id)! - order.get(b.id)!)
for (const r of results) console.log(r.line)
const bad = results.filter((r) => r.failed).length
console.log(`\n${results.length - bad} of ${results.length} sources working`)
if (bad) process.exitCode = 1
