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
})
