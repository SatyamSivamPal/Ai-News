import type { RawStory } from '../../shared/types.ts'
import type { Source } from './index.ts'
import { hasOlderYear } from './rss.ts'
import { cleanTitle, safeUrl } from './text.ts'

interface Hit { title?: string | null; url?: string | null; objectID?: string; created_at_i?: number; points?: number }

export const hackerNews: Source = {
  id: 'hackernews',
  async fetch({ since, now, http }) {
    const api = 'https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=200'
      + `&numericFilters=created_at_i>${Math.floor(since / 1000)},points>=20`
    const body = JSON.parse(await http(api)) as { hits?: Hit[] }
    const out: RawStory[] = []
    for (const h of body.hits ?? []) {
      const title = cleanTitle(h.title ?? '')
      const link = safeUrl(h.url || `https://news.ycombinator.com/item?id=${h.objectID}`)
      if (!title || !link || !h.objectID || typeof h.created_at_i !== 'number') continue
      if (hasOlderYear(title, now)) continue
      out.push({ sourceId: 'hackernews', title, url: link, publishedAt: Math.min(h.created_at_i * 1000, now), popularity: h.points ?? 0 })
    }
    return out
  },
}
