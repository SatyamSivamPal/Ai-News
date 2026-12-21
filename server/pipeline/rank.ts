import { CATEGORIES, PRACTICAL_KEYWORDS } from '../config.ts'
import type { Story, Taste } from '../../shared/types.ts'
import { hasKeyword } from './classify.ts'

const MAX_TASTE = 20

const windowByCategory = new Map(CATEGORIES.map((c) => [c.id, c.windowMs]))

export interface ScoreContext {
  popularity: number
  taste: Taste
  favourites: string[]
  now: number
}

/** Recency (up to 40) + popularity (up to 20) + practical keyword (15) + favourite (15) + taste (within +-20). */
export function scoreStory(s: Omit<Story, 'score'>, ctx: ScoreContext): number {
  const windowMs = windowByCategory.get(s.category)!
  // A story published "in the future" counts as published now.
  const age = Math.max(0, ctx.now - s.publishedAt)
  const recency = 40 * (1 - age / windowMs)

  const p = Number.isFinite(ctx.popularity) ? Math.max(0, ctx.popularity) : 0
  const popularity = 20 * Math.min(1, Math.log10(1 + p) / 3)

  const description = s.description ?? ''
  const practical = PRACTICAL_KEYWORDS.some((k) => hasKeyword(s.title, k) || hasKeyword(description, k)) ? 15 : 0
  const favourite = ctx.favourites.some((f) => hasKeyword(s.title, f) || hasKeyword(s.sourceName, f)) ? 15 : 0

  let taste = (ctx.taste[`source:${s.sourceId}`] ?? 0) + (ctx.taste[`category:${s.category}`] ?? 0)
  for (const k of s.keywords) taste += ctx.taste[`keyword:${k}`] ?? 0
  taste = Math.max(-MAX_TASTE, Math.min(MAX_TASTE, taste))

  return recency + popularity + practical + favourite + taste
}
