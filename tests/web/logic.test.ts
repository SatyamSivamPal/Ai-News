import { describe, expect, it } from 'vitest'
import type { CategoryId, Story } from '../../shared/types.ts'
import {
  ageText, articleUrl, countText, freshness, isSaved, mayApply, pageState, pollDelay, savedIdsFor, unavailableText,
  updatedText, visibleSaved, withoutHidden,
} from '../../web/src/logic.ts'
import type { News } from '../../web/src/types.ts'

const NOW = 1_800_000_000_000
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

const story = (id: string, over: Partial<Story> = {}): Story => ({
  id, memberIds: [id], title: id, url: `https://example.com/${id}`, sourceId: 'openai', sourceName: 'OpenAI',
  publishedAt: NOW - HOUR, description: null, category: 'models', keywords: [], otherSources: 0, score: 1, ...over,
})
const news = (stories: Story[], over: Partial<News> = {}): News => ({
  categories: [{ id: 'models', name: 'AI Models', total: stories.length, stories }],
  top: stories.slice(0, 3), lastRefreshAt: NOW, refreshing: false, failedSources: [], ...over,
})

describe('ages', () => {
  it.each([
    [NOW + HOUR, 'just now'], [NOW - 59_000, 'just now'], [NOW - MIN, '1 min ago'], [NOW - 59 * MIN, '59 min ago'],
    [NOW - HOUR, '1h ago'], [NOW - 23.9 * HOUR, '23h ago'], [NOW - DAY, '1d ago'], [NOW - 45 * DAY, '45d ago'],
  ])('describes %d', (at, text) => expect(ageText(at, NOW)).toBe(text))

  it('describes the last refresh, also before the first one', () => {
    expect(updatedText(NOW - 12 * MIN, NOW)).toBe('Updated 12 min ago')
    expect(updatedText(null, NOW)).toBe('Not updated yet')
  })

  it('fades from 1 to 0 over the category window, and copes with an unknown category', () => {
    expect(freshness(NOW + 5, 'models', NOW)).toBe(1)
    expect(freshness(NOW - DAY, 'models', NOW)).toBe(0.5)
    expect(freshness(NOW - 3.5 * DAY, 'systems', NOW)).toBe(0.5)
    expect(freshness(NOW - 9 * DAY, 'systems', NOW)).toBe(0)
    expect(freshness(NOW - DAY, 'gone' as CategoryId, NOW)).toBe(0.5)
  })
})

describe('small texts', () => {
  it('counts only mention the total when something is left out', () => {
    expect(countText(8, 29)).toBe('8 of 29')
    expect(countText(3, 3)).toBe('3')
  })

  it('names unavailable sources and shortens a long list', () => {
    const failed = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `S${i}` }))
    expect(unavailableText([], 30)).toBeNull()
    expect(unavailableText(failed(1), 30)).toBe('1 source unavailable: S0')
    expect(unavailableText(failed(6), 30)).toBe('6 sources unavailable: S0, S1, S2, S3, S4, S5')
    expect(unavailableText(failed(8), 30)).toBe('8 sources unavailable: S0, S1, S2, S3, S4 and 3 more')
    expect(unavailableText(failed(8), 8)).toBe('No source could be reached, so these stories are from an earlier update')
  })

  it('only links to http and https', () => {
    expect(articleUrl('https://a.example/x')).toBe('https://a.example/x')
    expect(articleUrl('http://a.example/x')).toBe('http://a.example/x')
    expect(articleUrl('javascript:alert(1)')).toBeUndefined()
    expect(articleUrl('nonsense')).toBeUndefined()
  })
})

describe('saved stories', () => {
  const older = story('x')
  const merged = story('y', { memberIds: ['y', 'x'] }) // the same group, now led by another copy

  it('recognises a saved story after its group got a new lead', () => {
    expect(isSaved(merged, [older], [])).toBe(true)
    expect(isSaved(story('z'), [older], [])).toBe(false)
  })

  it('shows a pending change before the server list catches up', () => {
    expect(isSaved(merged, [older], [{ story: merged, saved: false }])).toBe(false)
    expect(isSaved(merged, [], [{ story: merged, saved: true }])).toBe(true)
    expect(visibleSaved([older], [{ story: merged, saved: false }])).toEqual([])
    expect(visibleSaved([older], [{ story: story('n'), saved: true }]).map((s) => s.id)).toEqual(['n', 'x'])
    expect(visibleSaved([older], [{ story: merged, saved: true }])).toEqual([older])
  })

  it('unsaves by the id the server saved it under', () => {
    expect(savedIdsFor(merged, [story('q'), older])).toEqual(['x'])
    expect(savedIdsFor(merged, [])).toEqual(['y'])
  })
})

describe('hiding', () => {
  it('removes the story from the strip and its category, and lowers the total', () => {
    const view = { ...news([story('a'), story('b', { memberIds: ['b', 'c'] })]) }
    view.categories[0]!.total = 12
    const out = withoutHidden(view, new Set(['c']))
    expect(out.top.map((s) => s.id)).toEqual(['a'])
    expect(out.categories[0]!.stories.map((s) => s.id)).toEqual(['a'])
    expect(out.categories[0]!.total).toBe(11)
    expect(withoutHidden(view, new Set())).toBe(view)
  })
})

describe('when to show new data', () => {
  it('waits while the list is in use, except when nothing settled is on screen', () => {
    const full = news([story('a')])
    expect(mayApply(full, true)).toBe(false)
    expect(mayApply(full, false)).toBe(true)
    expect(mayApply(null, true)).toBe(true)
    expect(mayApply(news([]), true)).toBe(true)
    expect(mayApply(news([story('a')], { lastRefreshAt: null, refreshing: true }), true)).toBe(true)
  })

  it('polls fast only while a reachable server is refreshing', () => {
    expect(pollDelay(news([]), false)).toBe(60_000)
    expect(pollDelay(news([], { refreshing: true }), false)).toBe(2000)
    expect(pollDelay(news([], { refreshing: true }), true)).toBe(60_000)
    expect(pollDelay(null, false)).toBe(60_000)
  })
})

describe('page state', () => {
  const failedSources = [{ id: 'openai', name: 'OpenAI' }]
  it('tells the empty situations apart', () => {
    expect(pageState(news([], { failedSources }), false, 1)).toBe('unreachable')
    expect(pageState(null, false, 30)).toBe('loading')
    expect(pageState(null, true, 30)).toBe('offline')
    expect(pageState(news([], { lastRefreshAt: null, refreshing: true }), false, 30)).toBe('collecting')
    expect(pageState(news([], { lastRefreshAt: null, failedSources }), false, 30)).toBe('unreachable')
    expect(pageState(news([], { lastRefreshAt: null }), false, 30)).toBe('unreachable')
    expect(pageState(news([], { failedSources }), false, 30)).toBe('ready')
    expect(pageState(news([story('a')], { lastRefreshAt: null, refreshing: true }), true, 30)).toBe('ready')
  })
})
