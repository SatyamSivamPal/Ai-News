import { describe, expect, it } from 'vitest'
import { CATEGORIES, DEFAULT_SETTINGS, MAX_WINDOW_MS, WINDOW_MS } from '../../server/config.ts'
import { buildNews } from '../../server/pipeline/index.ts'
import type { Settings, StoredStory, Taste } from '../../shared/types.ts'

const NOW = 1_800_000_000_000
const HOUR = 3_600_000
const settings: Settings = { ...DEFAULT_SETTINGS, favourites: [], blocked: [], disabledSources: [] }

let n = 0
function story(over: Partial<StoredStory> = {}): StoredStory {
  n++
  return {
    id: `s${n}`, sourceId: 'openai', title: `Unique headline number ${n} alpha${n}`,
    url: `https://e.com/${n}`, publishedAt: NOW - HOUR, ...over,
  }
}
function run(stories: StoredStory[], opts: { hiddenIds?: string[]; taste?: Taste; settings?: Partial<Settings> } = {}) {
  return buildNews({
    stories, hiddenIds: new Set(opts.hiddenIds ?? []), taste: opts.taste ?? {},
    settings: { ...settings, ...opts.settings }, now: NOW,
  })
}
const cat = (r: ReturnType<typeof run>, id: string) => r.categories.find((c) => c.id === id)!

describe('buildNews', () => {
  it('returns all seven categories, even when empty', () => {
    const r = run([])
    expect(r.categories.map((c) => c.id)).toEqual(CATEGORIES.map((c) => c.id))
    expect(r.categories.every((c) => c.total === 0 && c.stories.length === 0)).toBe(true)
    expect(r.top).toEqual([])
  })

  it('includes a coding story exactly 48 hours old and drops one 1 ms older', () => {
    const a = story({ sourceId: 'github', publishedAt: NOW - WINDOW_MS })
    const b = story({ sourceId: 'github', publishedAt: NOW - WINDOW_MS - 1 })
    expect(cat(run([a, b]), 'coding').stories.map((s) => s.id)).toEqual([a.id])
  })

  it('includes a systems story exactly 7 days old and drops one 1 ms older', () => {
    const a = story({ sourceId: 'infoq', publishedAt: NOW - MAX_WINDOW_MS })
    const b = story({ sourceId: 'infoq', publishedAt: NOW - MAX_WINDOW_MS - 1 })
    expect(cat(run([a, b]), 'systems').stories.map((s) => s.id)).toEqual([a.id])
  })

  it('shows a 3 day old systems story in its category but never in top', () => {
    const old = story({ sourceId: 'infoq', publishedAt: NOW - 3 * 24 * HOUR, popularity: 100000, title: 'System design SDK release API' })
    const fresh = [1, 2, 3].map(() => story({ sourceId: 'openai', publishedAt: NOW - 40 * HOUR }))
    const r = run([old, ...fresh], { taste: { 'category:systems': 20 } })
    expect(cat(r, 'systems').stories.map((s) => s.id)).toEqual([old.id])
    expect(r.top.map((s) => s.id)).not.toContain(old.id)
    expect(r.top).toHaveLength(3)
  })

  it('shows 8 stories with total 10', () => {
    const r = run(Array.from({ length: 10 }, (_, i) => story({ publishedAt: NOW - (i + 1) * HOUR })))
    expect(cat(r, 'models').stories).toHaveLength(8)
    expect(cat(r, 'models').total).toBe(10)
  })

  it('leaves out stories from disabled sources and unknown sources', () => {
    const a = story({ sourceId: 'openai' })
    const b = story({ sourceId: 'anthropic' })
    const c = story({ sourceId: 'nonexistent' })
    const r = run([a, b, c], { settings: { disabledSources: ['openai'] } })
    expect(cat(r, 'models').stories.map((s) => s.id)).toEqual([b.id])
  })

  it('hides a group when any member is hidden', () => {
    const a = story({ sourceId: 'openai', title: 'Big model released today', url: 'https://e.com/x1' })
    const b = story({ sourceId: 'anthropic', title: 'Big model released today', url: 'https://e.com/x2', publishedAt: NOW - 2 * HOUR })
    expect(run([a, b], { hiddenIds: [a.id] }).categories.flatMap((c) => c.stories)).toEqual([])
    expect(run([a, b], { hiddenIds: [b.id] }).categories.flatMap((c) => c.stories)).toEqual([])
  })

  it('keeps A hidden when an earlier copy from another source later becomes the lead', () => {
    const a = story({ sourceId: 'openai', title: 'Big model released today', url: 'https://e.com/a', publishedAt: NOW - 2 * HOUR })
    const hiddenIds = [a.id]
    expect(run([a], { hiddenIds }).categories.flatMap((c) => c.stories)).toEqual([])
    const earlier = story({ sourceId: 'anthropic', title: 'Big model released today', url: 'https://e.com/earlier', publishedAt: NOW - 5 * HOUR })
    const r = run([a, earlier], { hiddenIds })
    expect(r.categories.flatMap((c) => c.stories)).toEqual([])
    expect(r.top).toEqual([])
  })

  it('keeps a hidden story hidden after its source is disabled', () => {
    const a = story({ sourceId: 'openai', title: 'Big model released today', url: 'https://e.com/a', publishedAt: NOW - 2 * HOUR })
    const copy = story({ sourceId: 'anthropic', title: 'Big model released today', url: 'https://e.com/copy', publishedAt: NOW - 1 * HOUR })
    const r = run([a, copy], { hiddenIds: [a.id], settings: { disabledSources: ['openai'] } })
    expect(r.categories.flatMap((c) => c.stories)).toEqual([])
  })

  it('keeps a hidden story from an unknown source hidden', () => {
    const a = story({ sourceId: 'gone', title: 'Big model released today', url: 'https://e.com/a', publishedAt: NOW - 2 * HOUR })
    const copy = story({ sourceId: 'anthropic', title: 'Big model released today', url: 'https://e.com/copy', publishedAt: NOW - 1 * HOUR })
    expect(run([a, copy], { hiddenIds: [a.id] }).categories.flatMap((c) => c.stories)).toEqual([])
  })

  it('keeps a hidden story hidden when it is now 8 days old and a copy joins by link', () => {
    const a = story({ sourceId: 'openai', url: 'https://e.com/same', publishedAt: NOW - 8 * 24 * HOUR })
    const copy = story({ sourceId: 'anthropic', title: 'Totally different words here', url: 'https://www.e.com/same/', publishedAt: NOW - 1 * HOUR })
    expect(run([a, copy], { hiddenIds: [a.id] }).categories.flatMap((c) => c.stories)).toEqual([])
    expect(run([a, copy]).categories.flatMap((c) => c.stories)).toHaveLength(1)
  })

  it('keeps a hidden story with an empty cleaned title hidden when a copy joins by link', () => {
    const a = story({ title: '<b> </b>', url: 'https://e.com/same', publishedAt: NOW - 2 * HOUR })
    const copy = story({ sourceId: 'anthropic', url: 'https://e.com/same', publishedAt: NOW - 1 * HOUR })
    expect(run([a, copy], { hiddenIds: [a.id] }).categories.flatMap((c) => c.stories)).toEqual([])
  })

  it('does not count a disabled, not hidden story in memberIds or otherSources', () => {
    const a = story({ sourceId: 'openai', title: 'Big model released today', url: 'https://e.com/a', publishedAt: NOW - 3 * HOUR })
    const b = story({ sourceId: 'anthropic', title: 'Big model released today', url: 'https://e.com/b', publishedAt: NOW - 2 * HOUR })
    const [s] = cat(run([a, b], { settings: { disabledSources: ['anthropic'] } }), 'models').stories
    expect(s!.memberIds).toEqual([a.id])
    expect(s!.otherSources).toBe(0)
  })

  it('takes top from all eligible stories, not only the 8 shown', () => {
    const old = Array.from({ length: 8 }, () => story({ sourceId: 'infoq', publishedAt: NOW - 3 * 24 * HOUR, popularity: 100000 }))
    const fresh = story({ sourceId: 'infoq', publishedAt: NOW - 40 * HOUR })
    const r = run([...old, fresh], { taste: { 'category:systems': 20 } })
    expect(cat(r, 'systems').stories.map((s) => s.id)).not.toContain(fresh.id)
    expect(r.top.map((s) => s.id)).toEqual([fresh.id])
  })

  it('merges copies into one story with members and otherSources', () => {
    const a = story({ sourceId: 'openai', title: 'Big model released today', publishedAt: NOW - 5 * HOUR })
    const b = story({ sourceId: 'anthropic', title: 'Big model released today', publishedAt: NOW - 2 * HOUR })
    const c = story({ sourceId: 'anthropic', title: 'Big model released today!', publishedAt: NOW - 1 * HOUR })
    const [s] = cat(run([c, b, a]), 'models').stories
    expect(s!.id).toBe(a.id)
    expect(s!.memberIds.sort()).toEqual([a.id, b.id, c.id].sort())
    expect(s!.otherSources).toBe(1)
    expect(s!.sourceName).toBe('OpenAI')
  })

  it('drops a group when any member is blocked', () => {
    const a = story({ title: 'Big model released today', url: 'https://e.com/a' })
    const b = story({ sourceId: 'anthropic', title: 'Big model released today', description: 'About bitcoin', url: 'https://e.com/b' })
    expect(run([a, b], { settings: { blocked: ['bitcoin'] } }).categories.flatMap((c) => c.stories)).toEqual([])
    expect(run([a], { settings: { blocked: ['crypto'] } }).categories.flatMap((c) => c.stories)).toHaveLength(1)
  })

  it('classifies a lead that fails through another member, otherwise drops the group', () => {
    const lead = story({ sourceId: 'hackernews', title: 'Quiet weather report', publishedAt: NOW - 5 * HOUR })
    const other = story({ sourceId: 'openai', title: 'Quiet weather report', publishedAt: NOW - 3 * HOUR })
    const r = run([lead, other])
    const [s] = cat(r, 'models').stories
    expect(s!.id).toBe(lead.id)
    expect(s!.category).toBe('models')
    expect(run([lead]).categories.flatMap((c) => c.stories)).toEqual([])
  })

  it('cleans markup in title and description, keeps the original url', () => {
    const a = story({ title: '<b>Big</b>  release', description: '<p>Hello &amp; welcome</p>', url: 'https://e.com/a?utm_source=x' })
    const [s] = cat(run([a]), 'models').stories
    expect(s!.title).toBe('Big release')
    expect(s!.description).toBe('Hello & welcome')
    expect(s!.url).toBe('https://e.com/a?utm_source=x')
  })

  it('drops a story whose cleaned title is empty', () => {
    expect(run([story({ title: '<b> </b>' })]).categories.flatMap((c) => c.stories)).toEqual([])
  })

  it('treats a future published time as now', () => {
    const [s] = cat(run([story({ publishedAt: NOW + 10 * HOUR })]), 'models').stories
    expect(s!.publishedAt).toBe(NOW)
    expect(s!.score).toBeCloseTo(40)
  })

  it('uses the highest popularity of the members', () => {
    const a = story({ title: 'Big model released today', popularity: 3 })
    const b = story({ sourceId: 'anthropic', title: 'Big model released today', popularity: 999, publishedAt: NOW - 30 * 60_000 })
    const r = run([a, b])
    const lone = run([{ ...a, popularity: 3 }]).categories[0]!.stories[0]!
    expect(cat(r, 'models').stories[0]!.score).toBeGreaterThan(lone.score + 10)
  })

  it('sorts by score, then newer, then id, whatever the input order', () => {
    const t = story({ publishedAt: NOW - 3 * HOUR, id: 'm1' })
    const u = story({ publishedAt: NOW - 3 * HOUR, id: 'm2' })
    const v = story({ publishedAt: NOW - 1 * HOUR, id: 'm3', popularity: 500 })
    const w = story({ publishedAt: NOW - 3 * HOUR, id: 'm0' })
    const ids = (xs: StoredStory[]) => cat(run(xs), 'models').stories.map((s) => s.id)
    expect(ids([t, u, v, w])).toEqual(['m3', 'm0', 'm1', 'm2'])
    expect(ids([w, v, u, t])).toEqual(['m3', 'm0', 'm1', 'm2'])
  })

  it('applies taste at once', () => {
    const a = story({ sourceId: 'openai', publishedAt: NOW - 3 * HOUR })
    const b = story({ sourceId: 'anthropic', publishedAt: NOW - 2 * HOUR })
    expect(cat(run([a, b]), 'models').stories[0]!.id).toBe(b.id)
    expect(cat(run([a, b], { taste: { 'source:openai': 10 } }), 'models').stories[0]!.id).toBe(a.id)
  })

  it('applies favourites from settings', () => {
    const a = story({ title: 'Acme ships something', publishedAt: NOW - 3 * HOUR })
    const b = story({ title: 'Other ships something', publishedAt: NOW - 2 * HOUR })
    const r = run([a, b], { settings: { favourites: ['acme'] } })
    expect(cat(r, 'models').stories[0]!.id).toBe(a.id)
  })

  it('top holds the 3 highest scores across categories within 48 hours', () => {
    const items = [
      story({ sourceId: 'openai', popularity: 1000 }),
      story({ sourceId: 'github', popularity: 500 }),
      story({ sourceId: 'nvidia', popularity: 100 }),
      story({ sourceId: 'arxiv-ai', popularity: 1 }),
      story({ sourceId: 'robot-report', popularity: 0 }),
    ]
    const r = run(items)
    expect(r.top.map((s) => s.id)).toEqual([items[0]!.id, items[1]!.id, items[2]!.id])
  })

  it('does not change its inputs', () => {
    const stories = [story({ title: '<b>X</b> model', publishedAt: NOW + HOUR }), story()]
    const hiddenIds = new Set<string>()
    const taste: Taste = { 'source:openai': 1 }
    const snapshot = JSON.stringify([stories, [...hiddenIds], taste, settings])
    buildNews({ stories, hiddenIds, taste, settings, now: NOW })
    expect(JSON.stringify([stories, [...hiddenIds], taste, settings])).toBe(snapshot)
  })

  it('handles 5,000 stories spread over 14 days in under 1500 ms', () => {
    const sources = ['hackernews', 'ars', 'openai', 'github', 'nvidia', 'arxiv-ai', 'infoq', 'techcrunch-venture', 'robot-report']
    const topics = ['gpt', 'robot', 'nvidia', 'compiler', 'database', 'funding', 'dataset', 'latency', 'humanoid', 'sdk']
    // Headlines draw on a large vocabulary, as real ones do.
    const w = (i: number) => `w${(i * 2654435761) % 3000}`
    const stories: StoredStory[] = Array.from({ length: 5000 }, (_, i) => ({
      id: `p${i}`, sourceId: sources[i % sources.length]!,
      title: `${topics[i % 10]} ${w(i)} ${w(i + 1)} ${w(i + 2)} ${w(i + 3)} ${w(i + 4)} ${i}`,
      url: `https://e.com/p/${i}`, publishedAt: NOW - ((i * 7919) % (2 * MAX_WINDOW_MS)),
      description: `<p>Details about ${topics[(i * 7) % 10]} and more text ${w(i + 5)} ${w(i + 6)}.</p>`, popularity: i % 300,
    }))
    const start = performance.now()
    const r = buildNews({ stories, hiddenIds: new Set(), taste: {}, settings: DEFAULT_SETTINGS, now: NOW })
    const elapsed = performance.now() - start
    expect(r.categories.some((c) => c.total > 0)).toBe(true)
    expect(elapsed).toBeLessThan(1500)
  })
})
