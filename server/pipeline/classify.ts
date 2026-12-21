import { CATEGORIES } from '../config.ts'
import type { CategoryId, SourceConfig, StoredStory } from '../../shared/types.ts'

const MIN_SCORE = 3
const TITLE_POINTS = 3
const DESCRIPTION_POINTS = 1
const CACHE_LIMIT = 2000

const patterns = new Map<string, RegExp | null>()

const WORD_CHAR = /[\p{L}\p{N}]/u

/**
 * Whole-word pattern: any Unicode letter or number next to the match makes it part of a longer word.
 * A side of the keyword that is not a letter or number (the "+" in "c++", the "$" in "raises $")
 * needs no boundary, and the optional plural s only follows a letter or number.
 */
function patternFor(keyword: string): RegExp | null {
  const cached = patterns.get(keyword)
  if (cached !== undefined) return cached
  const words = keyword.trim().split(/\s+/).filter(Boolean)
  let re: RegExp | null = null
  if (words.length > 0) {
    const body = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')
    const first = words[0]!.at(0)!
    const last = words.at(-1)!.at(-1)!
    const before = WORD_CHAR.test(first) ? '(?<![\\p{L}\\p{N}])' : ''
    const after = WORD_CHAR.test(last) ? 's?(?![\\p{L}\\p{N}])' : ''
    re = new RegExp(`${before}${body}${after}`, 'iu')
  }
  if (patterns.size >= CACHE_LIMIT) patterns.clear()
  patterns.set(keyword, re)
  return re
}

/** Whole word, case-insensitive, optional plural s. An empty or blank keyword matches nothing. */
export function hasKeyword(text: string, keyword: string): boolean {
  return patternFor(keyword)?.test(text) ?? false
}

export function isBlocked(story: StoredStory, blocked: string[]): boolean {
  return blocked.some((k) => hasKeyword(story.title, k) || (!!story.description && hasKeyword(story.description, k)))
}

interface Hit { keyword: string; start: number; end: number }

const globalPatterns = new Map<string, RegExp>()

/** Every position where the keyword matches in the text. Only called for keywords already known to match. */
function occurrences(text: string, keyword: string): Hit[] {
  let g = globalPatterns.get(keyword)
  if (!g) {
    g = new RegExp(patternFor(keyword)!.source, 'giu')
    if (globalPatterns.size >= CACHE_LIMIT) globalPatterns.clear()
    globalPatterns.set(keyword, g)
  }
  return [...text.matchAll(g)].map((m) => ({ keyword, start: m.index, end: m.index + m[0].length }))
}

/** Keywords of one category that count in this text: a match inside a longer matched keyword does not. */
function scoring(text: string, keywords: string[]): string[] {
  const hits = keywords.flatMap((k) => occurrences(text, k))
  const counted = new Set<string>()
  for (const h of hits) {
    const inside = hits.some((o) => o !== h && o.start <= h.start && o.end >= h.end && o.end - o.start > h.end - h.start)
    if (!inside) counted.add(h.keyword)
  }
  return keywords.filter((k) => counted.has(k))
}

/** Scores each category (3 per title keyword, 1 per description-only keyword, plus the source bonus at home). */
export function classify(story: StoredStory, source: SourceConfig): { category: CategoryId; keywords: string[] } | null {
  const description = story.description ?? ''
  let best: { category: CategoryId; score: number; home: boolean; keywords: string[] } | null = null
  for (const c of CATEGORIES) {
    const inTitleText = c.keywords.filter((k) => hasKeyword(story.title, k))
    const inTitle = inTitleText.length > 1 ? scoring(story.title, inTitleText) : inTitleText
    const rest = c.keywords.filter((k) => !inTitle.includes(k) && description && hasKeyword(description, k))
    const inDescription = rest.length > 1 ? scoring(description, rest) : rest
    const home = source.home === c.id
    const score = inTitle.length * TITLE_POINTS + inDescription.length * DESCRIPTION_POINTS + (home ? source.bonus : 0)
    if (score < MIN_SCORE) continue
    // Strictly better wins; a tie goes to the home category, otherwise the earlier one in config order stays.
    if (!best || score > best.score || (score === best.score && home && !best.home)) {
      best = { category: c.id, score, home, keywords: [...inTitle, ...inDescription] }
    }
  }
  return best && { category: best.category, keywords: best.keywords }
}
