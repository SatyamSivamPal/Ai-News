import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, RETENTION_MS } from '../server/config.ts'
import { storyId } from '../server/pipeline/clean.ts'
import { openStore } from '../server/store.ts'
import type { Store } from '../server/store.ts'
import type { RawStory, Story } from '../shared/types.ts'

const DAY = 24 * 60 * 60 * 1000
const NOW = 1_800_000_000_000

const raw = (url: string, over: Partial<RawStory> = {}): RawStory => ({
  sourceId: 'hn', title: 'T ' + url, url, publishedAt: NOW, ...over,
})

function story(url: string, over: Partial<Story> = {}): Story {
  const id = storyId(url)
  return {
    id, memberIds: [id], title: 'T', url, sourceId: 'hn', sourceName: 'HN', publishedAt: NOW,
    description: null, category: 'models', keywords: ['gpt'], otherSources: 0, score: 1, ...over,
  }
}

const opened: Store[] = []
const dirs: string[] = []
function mem(): Store {
  const s = openStore(':memory:')
  opened.push(s)
  return s
}
afterEach(() => {
  for (const s of opened.splice(0)) { try { s.close() } catch { /* already closed */ } }
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
function tmpDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'ai-news-store-'))
  dirs.push(d)
  return d
}

describe('stories', () => {
  it('keeps one row per link, earliest date, latest popularity, first title', () => {
    const s = mem()
    s.upsertStories([raw('https://a.com/x', { publishedAt: NOW, popularity: 5, title: 'First' })])
    s.upsertStories([raw('https://a.com/x/?utm_source=z', { sourceId: 'rss', publishedAt: NOW - 1000, popularity: 9, title: 'Second' })])
    const rows = s.storiesSince(0)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: storyId('https://a.com/x'), sourceId: 'hn', title: 'First', url: 'https://a.com/x', publishedAt: NOW - 1000, popularity: 9 })
  })

  it('keeps old popularity when the new one is missing, and fills description only if missing', () => {
    const s = mem()
    s.upsertStories([raw('https://a.com/x', { popularity: 5 })])
    s.upsertStories([raw('https://a.com/x', { description: 'first desc' })])
    s.upsertStories([raw('https://a.com/x', { description: 'second desc' })])
    const [row] = s.storiesSince(0)
    expect(row.popularity).toBe(5)
    expect(row.description).toBe('first desc')
  })

  it('omits missing optional fields and orders newest first, stably, inclusive of since', () => {
    const s = mem()
    s.upsertStories([raw('https://a.com/1', { publishedAt: 100 }), raw('https://a.com/2', { publishedAt: 200 }),
      raw('https://a.com/3', { publishedAt: 200 }), raw('https://a.com/4', { publishedAt: 99 })])
    const rows = s.storiesSince(100)
    expect(rows.map((r) => r.publishedAt)).toEqual([200, 200, 100])
    expect(rows.map((r) => r.id)).toEqual(s.storiesSince(100).map((r) => r.id))
    expect('description' in rows[0]).toBe(false)
    expect('popularity' in rows[0]).toBe(false)
  })

  it('writes nothing if a batch fails', () => {
    const s = mem()
    const bad = { ...raw('https://a.com/bad'), title: {} as unknown as string }
    expect(() => s.upsertStories([raw('https://a.com/ok'), bad])).toThrow()
    expect(s.storiesSince(0)).toEqual([])
  })

  it('upserts 5000 stories in under a second', () => {
    const s = mem()
    const list = Array.from({ length: 5000 }, (_, i) => raw(`https://a.com/p/${i}`, { popularity: i }))
    const t0 = performance.now()
    s.upsertStories(list)
    expect(performance.now() - t0).toBeLessThan(1000)
    expect(s.storiesSince(0)).toHaveLength(5000)
  })

  it('prunes stories older than 14 days, keeping one exactly 14 days old', () => {
    const s = mem()
    s.upsertStories([raw('https://a.com/old', { publishedAt: NOW - RETENTION_MS - 1 }),
      raw('https://a.com/edge', { publishedAt: NOW - RETENTION_MS })])
    s.prune(NOW)
    expect(s.storiesSince(0).map((r) => r.url)).toEqual(['https://a.com/edge'])
  })
})

describe('taste', () => {
  it('changes per key: open +1, save +3, hide -3', () => {
    const s = mem()
    const st = story('https://a.com/1', { keywords: ['gpt', 'gpt', 'agent'] })
    s.recordAction(st, 'open', NOW)
    expect(s.taste()).toEqual({ 'source:hn': 1, 'category:models': 1, 'keyword:gpt': 1, 'keyword:agent': 1 })
    s.recordAction(st, 'save', NOW)
    expect(s.taste()['keyword:gpt']).toBe(4)
    const other = story('https://a.com/2', { sourceId: 'rss', category: 'coding', keywords: [] })
    s.recordAction(other, 'hide', NOW)
    expect(s.taste()).toMatchObject({ 'source:rss': -3, 'category:coding': -3 })
  })

  it('keeps each key within +-6', () => {
    const s = mem()
    for (let i = 0; i < 5; i++) s.recordAction(story(`https://a.com/up${i}`), 'save', NOW)
    expect(s.taste()['source:hn']).toBe(6)
    for (let i = 0; i < 5; i++) s.recordAction(story(`https://a.com/dn${i}`, { sourceId: 'x' }), 'hide', NOW)
    expect(s.taste()['source:x']).toBe(-6)
  })

  it('counts opening the same story five times once; save after open still adds 3', () => {
    const s = mem()
    const st = story('https://a.com/1')
    for (let i = 0; i < 5; i++) s.recordAction(st, 'open', NOW)
    expect(s.taste()['source:hn']).toBe(1)
    s.recordAction(st, 'save', NOW)
    expect(s.taste()['source:hn']).toBe(4)
  })

  it('counts once per story group even when the group changes', () => {
    const s = mem()
    const a = storyId('https://a.com/a'), b = storyId('https://a.com/b')
    s.recordAction(story('https://a.com/a', { memberIds: [a] }), 'open', NOW)
    s.recordAction(story('https://a.com/b', { id: b, memberIds: [b, a] }), 'open', NOW)
    expect(s.taste()['source:hn']).toBe(1)
    s.recordAction(story('https://a.com/b', { id: b, memberIds: [b] }), 'open', NOW)
    expect(s.taste()['source:hn']).toBe(1)
  })

  it('omits zero keys and survives a __proto__ key', () => {
    const s = mem()
    const st = story('https://a.com/1', { keywords: ['__proto__', 'constructor'] })
    s.recordAction(st, 'open', NOW)
    s.recordAction(story('https://a.com/2', { keywords: ['x'] }), 'save', NOW)
    s.recordAction(story('https://a.com/2b', { keywords: ['x'] }), 'hide', NOW)
    const t = s.taste()
    expect(Object.getPrototypeOf(t)).toBe(Object.prototype)
    expect(Object.keys(t)).toContain('keyword:__proto__')
    expect(t['keyword:x']).toBeUndefined()
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('resetTaste clears taste and counted actions but keeps saves and hides', () => {
    const s = mem()
    const st = story('https://a.com/1')
    s.recordAction(st, 'save', NOW)
    s.recordAction(story('https://a.com/2'), 'hide', NOW)
    s.resetTaste()
    expect(s.taste()).toEqual({})
    expect(s.saved()).toHaveLength(1)
    expect(s.hiddenIds().has(storyId('https://a.com/2'))).toBe(true)
    s.recordAction(story('https://a.com/3'), 'open', NOW)
    expect(s.taste()['source:hn']).toBe(1)
  })
})

describe('saves and hides', () => {
  it('hides every member id, even when taste does not change', () => {
    const s = mem()
    const a = storyId('https://a.com/a'), b = storyId('https://a.com/b')
    s.recordAction(story('https://a.com/a', { memberIds: [a, b] }), 'hide', NOW)
    s.recordAction(story('https://a.com/c', { memberIds: [storyId('https://a.com/c'), b] }), 'hide', NOW)
    expect(s.taste()['source:hn']).toBe(-3)
    expect(s.hiddenIds()).toEqual(new Set([a, b, storyId('https://a.com/c')]))
  })

  it('stores a full snapshot, newest first, with no duplicate copies', () => {
    const s = mem()
    const a = story('https://a.com/a', { title: 'A', description: 'd' })
    const b = story('https://a.com/b')
    s.recordAction(a, 'save', NOW)
    s.recordAction(b, 'save', NOW)
    s.recordAction(a, 'save', NOW + 5)
    s.recordAction({ ...a, id: 'other', memberIds: ['other', a.id] }, 'save', NOW + 6)
    expect(s.saved()).toEqual([b, a])
  })

  it('orders saves made in the same millisecond by latest insertion', () => {
    const s = mem()
    const list = ['1', '2', '3'].map((n) => story('https://a.com/' + n))
    for (const st of list) s.recordAction(st, 'save', NOW)
    expect(s.saved().map((x) => x.url)).toEqual(['https://a.com/3', 'https://a.com/2', 'https://a.com/1'])
  })

  it('unsave removes by id or member id, keeps taste, and a re-save goes on top without taste change', () => {
    const s = mem()
    const a = story('https://a.com/a', { memberIds: [storyId('https://a.com/a'), 'm2'] })
    const b = story('https://a.com/b')
    s.recordAction(a, 'save', NOW)
    s.recordAction(b, 'save', NOW + 1)
    const before = s.taste()
    s.unsave('m2')
    expect(s.saved()).toEqual([b])
    expect(s.taste()).toEqual(before)
    s.unsave('nope')
    expect(s.saved()).toEqual([b])
    s.recordAction(a, 'save', NOW + 2)
    expect(s.saved()).toEqual([a, b])
    expect(s.taste()).toEqual(before)
    s.unsave(a.id)
    expect(s.saved()).toEqual([b])
  })

  it('keeps a hidden story in Saved', () => {
    const s = mem()
    const a = story('https://a.com/a')
    s.recordAction(a, 'save', NOW)
    s.recordAction(a, 'hide', NOW)
    expect(s.saved()).toEqual([a])
    expect(s.hiddenIds().has(a.id)).toBe(true)
  })

  it('prune keeps saves, hides, taste and settings but drops ordinary stories', () => {
    const s = mem()
    const a = story('https://a.com/a', { publishedAt: NOW - 20 * DAY })
    s.upsertStories([raw('https://a.com/a', { publishedAt: NOW - 20 * DAY }), raw('https://a.com/b', { publishedAt: NOW - 20 * DAY })])
    s.recordAction(a, 'save', NOW - 20 * DAY)
    s.recordAction(story('https://a.com/h', { sourceId: 'rss', category: 'coding' }), 'hide', NOW - 20 * DAY)
    s.updateSettings({ blocked: ['x'] })
    s.prune(NOW)
    expect(s.storiesSince(0)).toEqual([])
    expect(s.saved()).toEqual([a])
    expect(s.hiddenIds().size).toBe(1)
    expect(s.taste()['source:hn']).toBeGreaterThan(0)
    expect(s.settings().blocked).toEqual(['x'])
  })
})

describe('settings and meta', () => {
  it('returns defaults as a fresh copy', () => {
    const s = mem()
    const first = s.settings()
    expect(first).toEqual(DEFAULT_SETTINGS)
    first.blocked.push('mutated')
    first.favourites.length = 0
    expect(s.settings()).toEqual(DEFAULT_SETTINGS)
    expect(DEFAULT_SETTINGS.blocked).not.toContain('mutated')
  })

  it('merges patches, ignores undefined and returns the result', () => {
    const s = mem()
    const out = s.updateSettings({ blocked: ['a'], reducedEffects: true, favourites: undefined })
    expect(out).toEqual({ ...DEFAULT_SETTINGS, blocked: ['a'], reducedEffects: true })
    expect(s.updateSettings({ disabledSources: ['hn'] })).toEqual({ ...out, disabledSources: ['hn'] })
    out.blocked.push('z')
    expect(s.settings().blocked).toEqual(['a'])
  })

  it('stores meta values', () => {
    const s = mem()
    expect(s.getMeta('k')).toBeNull()
    s.setMeta('k', 'v1')
    s.setMeta('k', 'v2')
    expect(s.getMeta('k')).toBe('v2')
  })
})

describe('files', () => {
  it('keeps data after closing and reopening, creating the parent folder', () => {
    const file = join(tmpDir(), 'nested', 'deeper', 'news.db')
    const s = openStore(file)
    s.upsertStories([raw('https://a.com/1')])
    s.recordAction(story('https://a.com/1'), 'save', NOW)
    s.recordAction(story('https://a.com/2', { sourceId: 'rss', category: 'coding', keywords: [] }), 'hide', NOW)
    s.updateSettings({ blocked: ['q'] })
    s.setMeta('last', '42')
    s.close()
    const again = openStore(file)
    opened.push(again)
    expect(again.storiesSince(0)).toHaveLength(1)
    expect(again.saved()).toHaveLength(1)
    expect(again.hiddenIds().size).toBe(1)
    const taste = { 'source:hn': 3, 'category:models': 3, 'keyword:gpt': 3, 'source:rss': -3, 'category:coding': -3 }
    expect(again.taste()).toEqual(taste)
    expect(again.settings().blocked).toEqual(['q'])
    expect(again.getMeta('last')).toBe('42')
    again.recordAction(story('https://a.com/1'), 'save', NOW)
    expect(again.taste()).toEqual(taste)
  })

  it('records the schema version and refuses a newer file without changing it', () => {
    const file = join(tmpDir(), 'news.db')
    openStore(file).close()
    const raw1 = new DatabaseSync(file)
    expect(raw1.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: 1 })
    raw1.exec('PRAGMA user_version = 99')
    raw1.close()
    expect(() => openStore(file)).toThrow(/newer|version/i)
    const raw2 = new DatabaseSync(file)
    expect(raw2.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: 99 })
    raw2.close()
  })
})

describe('damaged data', () => {
  function damaged(sql: (db: DatabaseSync) => void, setup?: (s: Store) => void) {
    const file = join(tmpDir(), 'news.db')
    const s = openStore(file)
    setup?.(s)
    s.close()
    const db = new DatabaseSync(file)
    sql(db)
    db.close()
    const again = openStore(file)
    opened.push(again)
    return again
  }
  const setRow = (json: string) => (db: DatabaseSync) =>
    db.prepare('INSERT OR REPLACE INTO settings (id, json) VALUES (1, ?)').run(json)

  it('uses default settings for unparsable or non-object rows', () => {
    for (const json of ['{nope', 'null', '"x"', '[1]', '5']) {
      const s = damaged(setRow(json))
      expect(s.settings(), json).toEqual(DEFAULT_SETTINGS)
    }
  })

  it('keeps good settings values and defaults bad ones', () => {
    const s = damaged(setRow(JSON.stringify({ blocked: 'x', favourites: ['a', 1], disabledSources: ['hn'], reducedEffects: 'yes', extra: 1 })))
    expect(s.settings()).toEqual({ ...DEFAULT_SETTINGS, disabledSources: ['hn'] })
    const t = damaged(setRow(JSON.stringify({ blocked: ['z'], reducedEffects: false })))
    expect(t.settings()).toEqual({ ...DEFAULT_SETTINGS, blocked: ['z'], reducedEffects: false })
  })

  it('updateSettings stores only known keys and replaces a damaged row', () => {
    const s = damaged(setRow('{nope'))
    const patch = JSON.parse('{"blocked":["k"],"__proto__":{"x":1},"evil":true}')
    const out = s.updateSettings(patch)
    expect(out).toEqual({ ...DEFAULT_SETTINGS, blocked: ['k'] })
    expect(Object.keys(out).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort())
    expect(s.settings()).toEqual(out)
  })

  it('saved() skips damaged rows without deleting them', () => {
    const good = story('https://a.com/good')
    const s = damaged((db) => {
      const ins = db.prepare('INSERT INTO saved (id, saved_at, story) VALUES (?, ?, ?)')
      ins.run('bad1', NOW + 1, '{nope')
      ins.run('bad2', NOW + 2, JSON.stringify({ ...good, id: 'bad2', title: 5 }))
      ins.run('bad3', NOW + 3, JSON.stringify({ ...good, id: 'bad3', memberIds: 'x' }))
      ins.run('bad4', NOW + 4, 'null')
      ins.run('bad5', NOW + 5, JSON.stringify({ ...good, id: 'bad5', keywords: [1] }))
      const { url: _u, ...noUrl } = good
      ins.run('bad6', NOW + 6, JSON.stringify({ ...noUrl, id: 'bad6' }))
    }, (st) => { st.recordAction(good, 'save', NOW) })
    expect(s.saved()).toEqual([good])
    s.close()
  })

  it('keeps damaged saved rows in the file', () => {
    const file = join(tmpDir(), 'news.db')
    openStore(file).close()
    const db = new DatabaseSync(file)
    db.prepare('INSERT INTO saved (id, saved_at, story) VALUES (?, ?, ?)').run('bad', NOW, '{nope')
    db.close()
    const s = openStore(file)
    expect(s.saved()).toEqual([])
    s.close()
    const check = new DatabaseSync(file)
    expect(check.prepare('SELECT COUNT(*) AS n FROM saved').get()).toMatchObject({ n: 1 })
    check.close()
  })

  it('does not hide real database errors', () => {
    const s = mem()
    s.close()
    expect(() => s.saved()).toThrow()
    expect(() => s.settings()).toThrow()
  })
})

describe('startup', () => {
  it('opens and closes a store with no warnings on stderr', () => {
    const r = spawnSync(process.execPath, ['-e',
      "import('./server/store.ts').then((m) => { m.openStore(':memory:').close() })"],
    { encoding: 'utf8', timeout: 15000 })
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
  })
})

describe('version', () => {
  it('changes with every write and never with a read', () => {
    const store = openStore(':memory:')
    const seen = new Set([store.version()])
    const changed = () => { const v = store.version(); expect(seen.has(v)).toBe(false); seen.add(v) }
    store.storiesSince(0); store.saved(); store.settings(); store.taste(); store.hiddenIds()
    expect(seen.has(store.version())).toBe(true)
    store.upsertStories([{ sourceId: 'openai', title: 'A', url: 'https://a.example/1', publishedAt: 1 }]); changed()
    store.updateSettings({ blocked: ['x'] }); changed()
    store.resetTaste(); changed()
    store.prune(Date.UTC(2030, 0)); changed()
    store.close()
  })
})
