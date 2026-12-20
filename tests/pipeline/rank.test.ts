import { describe, expect, it } from 'vitest'
import { WINDOW_MS } from '../../server/config.ts'
import { scoreStory } from '../../server/pipeline/rank.ts'
import type { Story } from '../../shared/types.ts'

const NOW = 1_800_000_000_000

function base(over: Partial<Omit<Story, 'score'>> = {}): Omit<Story, 'score'> {
  return {
    id: 'a', memberIds: ['a'], title: 'Plain headline', url: 'https://e.com/a', sourceId: 'hackernews',
    sourceName: 'Hacker News', publishedAt: NOW, description: null, category: 'models', keywords: [],
    otherSources: 0, ...over,
  }
}
const ctx = (over: Partial<Parameters<typeof scoreStory>[1]> = {}) =>
  ({ popularity: 0, taste: {}, favourites: [], now: NOW, ...over })
const score = (s = base(), c = ctx()) => scoreStory(s, c)

describe('scoreStory', () => {
  it('gives 40 for a brand-new story with nothing else', () => {
    expect(score()).toBeCloseTo(40)
  })
  it('lowers recency linearly with age inside the category window', () => {
    expect(score(base({ publishedAt: NOW - WINDOW_MS / 2 }))).toBeCloseTo(20)
    expect(score(base({ publishedAt: NOW - WINDOW_MS }))).toBeCloseTo(0)
  })
  it('uses the 7 day window for systems', () => {
    const s = base({ category: 'systems', publishedAt: NOW - 3.5 * 86_400_000 })
    expect(score(s)).toBeCloseTo(20)
  })
  it('treats a future published time as now', () => {
    expect(score(base({ publishedAt: NOW + 5_000_000 }))).toBeCloseTo(40)
  })
  it('adds popularity: 20 * min(1, log10(1 + p) / 3)', () => {
    expect(score(base(), ctx({ popularity: 999 })) - 40).toBeCloseTo(20)
    expect(score(base(), ctx({ popularity: 9 })) - 40).toBeCloseTo(20 / 3)
    expect(score(base(), ctx({ popularity: 1_000_000 })) - 40).toBeCloseTo(20)
    expect(score(base(), ctx({ popularity: 0 })) - 40).toBeCloseTo(0)
  })
  it('adds 15 once for a practical keyword in title or description', () => {
    expect(score(base({ title: 'New SDK released' })) - 40).toBeCloseTo(15)
    expect(score(base({ description: 'Source code is on GitHub' })) - 40).toBeCloseTo(15)
    expect(score(base({ title: 'Tools and an API' })) - 40).toBeCloseTo(15)
  })
  it('does not count a practical keyword inside a longer word', () => {
    expect(score(base({ title: 'Barcodes decoded' })) - 40).toBeCloseTo(0)
  })
  it('adds 15 once when a favourite is in the title', () => {
    expect(score(base({ title: 'Anthropic news' }), ctx({ favourites: ['anthropic'] })) - 40).toBeCloseTo(15)
  })
  it('adds 15 when the favourite is the source', () => {
    expect(score(base({ sourceName: 'NVIDIA' }), ctx({ favourites: ['NVIDIA'] })) - 40).toBeCloseTo(15)
  })
  it('adds 15 only once when several favourites match', () => {
    const s = base({ title: 'OpenAI and Anthropic', sourceName: 'OpenAI' })
    expect(score(s, ctx({ favourites: ['OpenAI', 'Anthropic'] })) - 40).toBeCloseTo(15)
  })
  it('sums taste for source, category and keywords', () => {
    const s = base({ keywords: ['gpt', 'llm'] })
    const taste = { 'source:hackernews': 2, 'category:models': 3, 'keyword:gpt': 4, 'keyword:llm': -1, 'keyword:other': 99 }
    expect(score(s, ctx({ taste })) - 40).toBeCloseTo(8)
  })
  it('limits taste to +20 and -20', () => {
    expect(score(base(), ctx({ taste: { 'source:hackernews': 500 } })) - 40).toBeCloseTo(20)
    expect(score(base(), ctx({ taste: { 'source:hackernews': -500 } })) - 40).toBeCloseTo(-20)
  })
  it('does not change its input', () => {
    const s = base({ keywords: ['gpt'] })
    const copy = structuredClone(s)
    score(s)
    expect(s).toEqual(copy)
  })
})
