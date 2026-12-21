import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DEFAULT_SETTINGS, RETENTION_MS } from './config.ts'
import { storyId } from './pipeline/clean.ts'
import type { RawStory, Settings, StoredStory, Story, Taste } from '../shared/types.ts'

export type Action = 'open' | 'save' | 'hide'

export interface Store {
  upsertStories(stories: RawStory[]): void
  storiesSince(since: number): StoredStory[]
  prune(now: number): void
  recordAction(story: Story, action: Action, now: number): void
  unsave(id: string): void
  saved(): Story[]
  hiddenIds(): Set<string>
  taste(): Taste
  resetTaste(): void
  /** Changes with every write, so callers can tell when what they worked out from the store is out of date. */
  version(): number
  settings(): Settings
  updateSettings(patch: Partial<Settings>): Settings
  getMeta(key: string): string | null
  setMeta(key: string, value: string): void
  close(): void
}

const SCHEMA_VERSION = 1
const TASTE_LIMIT = 6
const DELTA: Record<Action, number> = { open: 1, save: 3, hide: -3 }

const SCHEMA = `
CREATE TABLE IF NOT EXISTS stories (
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL,
  published_at INTEGER NOT NULL, description TEXT, popularity REAL);
CREATE INDEX IF NOT EXISTS stories_published ON stories (published_at);
CREATE TABLE IF NOT EXISTS saved (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
  saved_at INTEGER NOT NULL, story TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS saved_members (member_id TEXT PRIMARY KEY, saved_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hidden (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS actions (story_id TEXT NOT NULL, action TEXT NOT NULL, PRIMARY KEY (story_id, action));
CREATE TABLE IF NOT EXISTS taste (key TEXT PRIMARY KEY, score INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')
const SETTING_CHECKS: Record<keyof Settings, (v: unknown) => boolean> = {
  favourites: isStrings,
  blocked: isStrings,
  disabledSources: isStrings,
  reducedEffects: (v) => v === true || v === false || v === null,
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Only JSON syntax errors are tolerated; they give null. */
function parseJson(text: string): unknown {
  try { return JSON.parse(text) } catch (err) { if (err instanceof SyntaxError) return null; throw err }
}

function isStory(v: unknown): v is Story {
  return isRecord(v)
    && ['id', 'title', 'url', 'sourceId', 'sourceName', 'category'].every((k) => typeof v[k] === 'string')
    && typeof v.publishedAt === 'number' && isStrings(v.memberIds) && isStrings(v.keywords)
}

export function openStore(path: string): Store {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  try {
    const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    if (version > SCHEMA_VERSION) {
      throw new Error(`Database ${path} has schema version ${version}, newer than supported version ${SCHEMA_VERSION}`)
    }
    db.exec('PRAGMA journal_mode = WAL')
    db.exec(SCHEMA)
    if (version < SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  } catch (err) {
    db.close()
    throw err
  }

  const upsert = db.prepare(`
    INSERT INTO stories (id, source_id, title, url, published_at, description, popularity)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET
      published_at = min(published_at, excluded.published_at),
      popularity = COALESCE(excluded.popularity, popularity),
      description = COALESCE(NULLIF(description, ''), excluded.description)`)
  const since = db.prepare('SELECT * FROM stories WHERE published_at >= ? ORDER BY published_at DESC, id')
  const prune = db.prepare('DELETE FROM stories WHERE published_at < ?')
  const counted = (n: number) => db.prepare(`SELECT 1 FROM actions WHERE action = ? AND story_id IN (${'?,'.repeat(n).slice(0, -1)}) LIMIT 1`)
  const addAction = db.prepare('INSERT OR IGNORE INTO actions (story_id, action) VALUES (?, ?)')
  const addHidden = db.prepare('INSERT OR IGNORE INTO hidden (id) VALUES (?)')
  const bump = db.prepare(`
    INSERT INTO taste (key, score) VALUES (?, ?)
    ON CONFLICT (key) DO UPDATE SET score = max(-${TASTE_LIMIT}, min(${TASTE_LIMIT}, score + excluded.score))`)
  const savedFor = (n: number) => db.prepare(`SELECT 1 FROM saved_members WHERE member_id IN (${'?,'.repeat(n).slice(0, -1)}) LIMIT 1`)
  const addSaved = db.prepare('INSERT INTO saved (id, saved_at, story) VALUES (?, ?, ?)')
  const addMember = db.prepare('INSERT OR IGNORE INTO saved_members (member_id, saved_id) VALUES (?, ?)')
  const findSaved = db.prepare('SELECT saved_id FROM saved_members WHERE member_id = ?')
  const delSaved = db.prepare('DELETE FROM saved WHERE id = ?')
  const delMembers = db.prepare('DELETE FROM saved_members WHERE saved_id = ?')
  const getSettings = db.prepare('SELECT json FROM settings WHERE id = 1')
  const putSettings = db.prepare('INSERT OR REPLACE INTO settings (id, json) VALUES (1, ?)')

  function transaction<T>(fn: () => T): T {
    db.exec('BEGIN')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }

  function settings(): Settings {
    const row = getSettings.get() as { json: string } | undefined
    const stored = row ? parseJson(row.json) : null
    const out = structuredClone(DEFAULT_SETTINGS)
    if (isRecord(stored)) {
      for (const key of Object.keys(SETTING_CHECKS) as (keyof Settings)[]) {
        if (SETTING_CHECKS[key](stored[key])) (out as unknown as Record<string, unknown>)[key] = structuredClone(stored[key])
      }
    }
    return out
  }

  let version = 0
  const store: Store = {
    version: () => version,
    upsertStories(stories) {
      transaction(() => {
        for (const s of stories) {
          upsert.run(storyId(s.url), s.sourceId, s.title, s.url, s.publishedAt, s.description ?? null, s.popularity ?? null)
        }
      })
    },
    storiesSince(from) {
      return (since.all(from) as Record<string, unknown>[]).map((r) => {
        const out: StoredStory = {
          id: r.id as string, sourceId: r.source_id as string, title: r.title as string,
          url: r.url as string, publishedAt: r.published_at as number,
        }
        if (r.description !== null) out.description = r.description as string
        if (r.popularity !== null) out.popularity = r.popularity as number
        return out
      })
    },
    prune(now) {
      prune.run(now - RETENTION_MS)
    },
    recordAction(story, action, now) {
      const ids = [...new Set([story.id, ...story.memberIds])]
      transaction(() => {
        const first = !counted(ids.length).get(action, ...ids)
        for (const id of ids) addAction.run(id, action)
        if (first) {
          const keys = [`source:${story.sourceId}`, `category:${story.category}`,
            ...new Set(story.keywords.map((k) => `keyword:${k}`))]
          for (const key of keys) bump.run(key, DELTA[action])
        }
        if (action === 'hide') for (const id of ids) addHidden.run(id)
        if (action === 'save' && !savedFor(ids.length).get(...ids)) {
          addSaved.run(story.id, now, JSON.stringify(story))
          for (const id of ids) addMember.run(id, story.id)
        }
      })
    },
    unsave(id) {
      transaction(() => {
        const row = findSaved.get(id) as { saved_id: string } | undefined
        if (!row) return
        delMembers.run(row.saved_id)
        delSaved.run(row.saved_id)
      })
    },
    saved() {
      const rows = db.prepare('SELECT story FROM saved ORDER BY saved_at DESC, seq DESC').all() as { story: string }[]
      return rows.map((r) => parseJson(r.story)).filter(isStory)
    },
    hiddenIds() {
      return new Set((db.prepare('SELECT id FROM hidden').all() as { id: string }[]).map((r) => r.id))
    },
    taste() {
      const rows = db.prepare('SELECT key, score FROM taste WHERE score != 0').all() as { key: string; score: number }[]
      return Object.fromEntries(rows.map((r) => [r.key, r.score])) // own data properties, so '__proto__' is harmless
    },
    resetTaste() {
      transaction(() => {
        db.exec('DELETE FROM taste')
        db.exec('DELETE FROM actions')
      })
    },
    settings,
    updateSettings(patch) {
      const merged = settings()
      for (const key of Object.keys(SETTING_CHECKS) as (keyof Settings)[]) {
        const value = Object.hasOwn(patch, key) ? patch[key] : undefined
        if (value !== undefined) (merged as unknown as Record<string, unknown>)[key] = structuredClone(value)
      }
      putSettings.run(JSON.stringify(merged))
      return settings()
    },
    getMeta(key) {
      const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
      return row ? row.value : null
    },
    setMeta(key, value) {
      db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, value)
    },
    close() {
      db.close()
    },
  }
  for (const name of ['upsertStories', 'prune', 'recordAction', 'unsave', 'resetTaste', 'updateSettings'] as const) {
    const write = store[name] as (...args: unknown[]) => unknown
    ;(store as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => { version++; return write(...args) }
  }
  return store
}
