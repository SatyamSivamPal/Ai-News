import type { RawStory } from '../../shared/types.ts'
import { WINDOW_MS } from '../config.ts'
import type { Source } from './index.ts'
import { safeUrl } from './text.ts'

interface Repo { full_name?: string; html_url?: string; description?: string | null; created_at?: string; stargazers_count?: number }

export const github: Source = {
  id: 'github',
  async fetch({ now, http }) {
    // Always the normal window, even if `since` is earlier: older repositories would crowd out new ones.
    const date = new Date(now - WINDOW_MS).toISOString().slice(0, 10)
    const seen = new Map<string, RawStory>()
    for (const topic of ['llm', 'ai-agents']) {
      const q = encodeURIComponent(`topic:${topic} created:>=${date} stars:>=25`)
      const body = JSON.parse(await http(
        `https://api.github.com/search/repositories?q=${q}&sort=stars&order=desc&per_page=20`)) as { items?: Repo[] }
      for (const r of body.items ?? []) {
        const url = safeUrl(r.html_url ?? '')
        const publishedAt = Date.parse(r.created_at ?? '')
        if (!r.full_name || !url || Number.isNaN(publishedAt) || seen.has(url)) continue
        seen.set(url, {
          sourceId: 'github', title: r.full_name, url, publishedAt: Math.min(publishedAt, now),
          popularity: r.stargazers_count ?? 0, ...(r.description ? { description: r.description } : {}),
        })
      }
    }
    return [...seen.values()]
  },
}
