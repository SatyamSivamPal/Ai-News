import type { RawStory } from '../../shared/types.ts'
import type { Source } from './index.ts'
import { cleanTitle, decodeEntities, safeUrl } from './text.ts'

const PAGE = 'https://www.anthropic.com/news'
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** "Dec 10, 2026" -> 12:00 UTC that day, or null. */
function parseDate(s: string): number | null {
  const m = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})$/.exec(s.trim())
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1
  return m && month >= 0 ? Date.UTC(Number(m[3]), month, Number(m[2]), 12) : null
}

const stripTags = (s: string) => s.replace(/<[^>]*>/g, ' ')

/** Tolerant matcher keyed on structure (article, time, h2/h3, links), never on generated class names. */
export function parseAnthropicNews(html: string): RawStory[] {
  const out = new Map<string, RawStory>()
  // Articles may nest, so cut at each opening tag and read only up to the next one.
  const parts = html.split(/<article[\s>]/i).slice(1)
  for (const part of parts) {
    const block = part.split(/<\/article>/i)[0]
    const time = /<time[^>]*>([\s\S]*?)<\/time>/i.exec(block)
    const publishedAt = time ? parseDate(decodeEntities(stripTags(time[1]))) : null
    // The story link is the one that wraps the heading; fall back to the first /news/<slug> link.
    const wrapped = /<a\s[^>]*href="([^"]+)"[^>]*>(?:(?!<\/a>)[\s\S])*?<h[23][\s>]/i.exec(block)
    const fallback = [...block.matchAll(/<a\s[^>]*href="([^"]*\/news\/[^"/][^"]*)"/gi)].map((m) => m[1])
    const href = wrapped?.[1] ?? fallback[0]
    const heading = /<h[23][^>]*>([\s\S]*?)<\/h[23]>([\s\S]*)/i.exec(block)
    const title = heading ? cleanTitle(stripTags(heading[1])) : ''
    const url = href ? safeUrl(decodeEntities(href), PAGE) : null
    if (!publishedAt || !title || !url || out.has(url)) continue
    const summary = heading ? /<p[\s>][^>]*>([\s\S]*?)<\/p>/i.exec(heading[2]) : null
    const description = summary ? cleanTitle(stripTags(summary[1])) : ''
    out.set(url, { sourceId: 'anthropic', title, url, publishedAt, ...(description ? { description } : {}) })
  }
  return [...out.values()]
}

export const anthropic: Source = {
  id: 'anthropic',
  async fetch({ http }) {
    const stories = parseAnthropicNews(await http(PAGE))
    if (stories.length === 0) {
      throw new Error('Anthropic news page loaded but no articles could be read (page layout may have changed)')
    }
    return stories
  },
}
