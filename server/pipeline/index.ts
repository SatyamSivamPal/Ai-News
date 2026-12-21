import { CATEGORIES, MAX_WINDOW_MS, SOURCES, WINDOW_MS } from '../config.ts'
import type { CategoryId, Settings, SourceConfig, Story, StoredStory, Taste } from '../../shared/types.ts'
import { plainText, titleText } from './clean.ts'
import { classify, isBlocked } from './classify.ts'
import { groupStories } from './dedupe.ts'
import { scoreStory } from './rank.ts'

const PER_CATEGORY = 8
const TOP_COUNT = 3

export interface NewsInput {
  stories: StoredStory[]
  hiddenIds: Set<string>
  taste: Taste
  settings: Settings
  now: number
}

export interface NewsView {
  categories: { id: CategoryId; name: string; total: number; stories: Story[] }[]
  top: Story[]
}

const sourceById = new Map<string, SourceConfig>(SOURCES.map((s) => [s.id, s]))
const windowById = new Map(CATEGORIES.map((c) => [c.id, c.windowMs]))

const byScore = (a: Story, b: Story) =>
  b.score - a.score || b.publishedAt - a.publishedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Every story that could be shown, ranked within its category (best first), before the per-category cut. */
export function rankedStories({ stories, hiddenIds, taste, settings, now }: NewsInput): Story[][] {
  const disabled = new Set(settings.disabledSources)

  // Clean text first, so grouping, blocking and classifying see what the user sees.
  const cleaned: StoredStory[] = []
  for (const raw of stories) {
    // A hidden story always takes part in grouping, so a later copy of it cannot resurface the group.
    const hidden = hiddenIds.has(raw.id)
    const publishedAt = Math.min(raw.publishedAt, now)
    const title = titleText(raw.title)
    if (!hidden) {
      if (!sourceById.has(raw.sourceId) || disabled.has(raw.sourceId)) continue
      if (now - publishedAt > MAX_WINDOW_MS || !title) continue
    }
    const { description: rawDescription, ...rest } = raw
    const description = plainText(rawDescription)
    cleaned.push({ ...rest, title, publishedAt, ...(description ? { description } : {}) })
  }

  const popularity = new Map(cleaned.map((s) => [s.id, s.popularity !== undefined && s.popularity > 0 ? s.popularity : 0]))
  const perCategory = new Map<CategoryId, Story[]>(CATEGORIES.map((c) => [c.id, []]))

  for (const group of groupStories(cleaned)) {
    const { lead, members } = group
    if (members.some((m) => hiddenIds.has(m.id))) continue
    if (members.some((m) => isBlocked(m, settings.blocked))) continue

    let found = classify(lead, sourceById.get(lead.sourceId)!)
    for (const m of members) {
      if (found) break
      if (m.id !== lead.id) found = classify(m, sourceById.get(m.sourceId)!)
    }
    if (!found) continue
    if (now - lead.publishedAt > windowById.get(found.category)!) continue

    const memberSources = new Set(members.map((m) => m.sourceId))
    memberSources.delete(lead.sourceId)
    const parts: Omit<Story, 'score'> = {
      id: lead.id,
      memberIds: members.map((m) => m.id),
      title: lead.title,
      url: lead.url,
      sourceId: lead.sourceId,
      sourceName: sourceById.get(lead.sourceId)!.name,
      publishedAt: lead.publishedAt,
      description: lead.description ?? null,
      category: found.category,
      keywords: found.keywords,
      otherSources: memberSources.size,
    }
    const p = Math.max(...members.map((m) => popularity.get(m.id) ?? 0))
    const score = scoreStory(parts, { popularity: p, taste, favourites: settings.favourites, now })
    perCategory.get(found.category)!.push({ ...parts, score })
  }

  return CATEGORIES.map((c) => perCategory.get(c.id)!.sort(byScore))
}

/** Builds the whole news view from raw stored stories. Pure: the same input always gives the same output. */
export function buildNews(input: NewsInput): NewsView {
  return newsFromRanked(rankedStories(input), input.now)
}

/** The view of the news from already ranked stories: the first of each topic, and the top stories. */
export function newsFromRanked(sorted: Story[][], now: number): NewsView {
  const categories = CATEGORIES.map((c, i) => ({
    id: c.id, name: c.name, total: sorted[i]!.length, stories: sorted[i]!.slice(0, PER_CATEGORY),
  }))
  const top = sorted
    .flat()
    .filter((s) => now - s.publishedAt <= WINDOW_MS)
    .sort(byScore)
    .slice(0, TOP_COUNT)
  return { categories, top }
}
