import { describe, expect, it } from 'vitest'
import { CATEGORIES, MAX_WINDOW_MS, SOURCES, WINDOW_MS } from '../server/config.ts'

describe('config', () => {
  it('has seven categories in order', () => {
    expect(CATEGORIES.map((c) => c.id)).toEqual([
      'models', 'coding', 'research', 'robotics', 'hardware', 'startups', 'systems',
    ])
    expect(CATEGORIES.map((c) => c.name)).toEqual([
      'AI Models', 'Coding Tools & Agents', 'Research', 'Robotics',
      'Chips & Hardware', 'Startups & Funding', 'DSA & System Design',
    ])
  })

  it('gives each category at least 10 lowercase keywords', () => {
    for (const c of CATEGORIES) {
      expect(c.keywords.length, c.id).toBeGreaterThanOrEqual(10)
      for (const k of c.keywords) expect(k, c.id).toBe(k.toLowerCase())
    }
  })

  it('includes the required systems keywords', () => {
    const systems = CATEGORIES.find((c) => c.id === 'systems')!.keywords
    for (const k of ['algorithm', 'data structure', 'leetcode', 'dynamic programming', 'hash table',
      'binary tree', 'coding interview', 'system design', 'distributed system', 'scalability',
      'architecture', 'load balancing', 'caching', 'sharding', 'database', 'consensus', 'microservice']) {
      expect(systems).toContain(k)
    }
  })

  it('has unique source ids', () => {
    const ids = SOURCES.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('uses the 48 hour window and a 7 day maximum', () => {
    expect(WINDOW_MS).toBe(172_800_000)
    expect(MAX_WINDOW_MS).toBe(604_800_000)
  })

  it('gives systems the long window and every other category the short one', () => {
    for (const c of CATEGORIES) {
      expect(c.windowMs, c.id).toBe(c.id === 'systems' ? MAX_WINDOW_MS : WINDOW_MS)
    }
  })
  it.each([
    ['hackernews', null, 0], ['ars', null, 0], ['tomshardware', null, 0], ['quanta', null, 0],
    ['openai', 'models', 3], ['deepmind', 'models', 3], ['googleai', 'models', 3], ['anthropic', 'models', 3],
    ['techcrunch-ai', 'models', 2], ['verge-ai', 'models', 2],
    ['huggingface', 'coding', 3], ['github', 'coding', 3], ['meta-engineering', 'coding', 2],
    ['nvidia', 'hardware', 3], ['arxiv-ai', 'research', 3],
    ['arxiv-ro', 'robotics', 3], ['ieee-robotics', 'robotics', 3], ['robot-report', 'robotics', 3],
    ['techcrunch-venture', 'startups', 3],
    ['infoq', 'systems', 3], ['bytebytego', 'systems', 3], ['cloudflare', 'systems', 2], ['netflix', 'systems', 2],
    ['github-engineering', 'systems', 2], ['aws-architecture', 'systems', 2],
    ['lobsters-distributed', 'systems', 2], ['lobsters-compsci', 'systems', 2],
    ['devto-dsa', 'systems', 2], ['devto-systemdesign', 'systems', 2], ['arxiv-ds', 'systems', 2],
  ])('pins home and bonus of %s', (id, home, bonus) => {
    const s = SOURCES.find((x) => x.id === id)
    expect(s, id).toBeDefined()
    expect([s!.home, s!.bonus]).toEqual([home, bonus])
  })

  it('has exactly the pinned sources, so a new source needs a new row above', () => {
    expect(SOURCES).toHaveLength(30)
  })
})
