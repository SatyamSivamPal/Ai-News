import { XMLParser, XMLValidator } from 'fast-xml-parser'
import type { RawStory } from '../../shared/types.ts'
import type { Source } from './index.ts'
import { cleanTitle, safeUrl } from './text.ts'

const DAY_MS = 86_400_000

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  isArray: (name) => name === 'item' || name === 'entry' || name === 'link',
  // Large legitimate feeds (arXiv) contain thousands of &amp; and &lt;, so the default
  // expansion limits are raised. Entity definitions stay capped, which blocks entity bombs.
  processEntities: {
    enabled: true,
    maxTotalExpansions: 2_000_000,
    maxExpandedLength: 20_000_000,
    maxEntityCount: 20,
    maxEntitySize: 1000,
  },
})

/** Pulls text out of a parsed node: plain string, or an element with attributes. */
function text(v: unknown): string {
  if (typeof v === 'string') return v
  if (typeof v === 'number') return String(v)
  if (Array.isArray(v)) return text(v[0])
  if (v && typeof v === 'object') return text((v as Record<string, unknown>)['#text'])
  return ''
}

function linkOf(links: unknown): string {
  for (const l of Array.isArray(links) ? links : [links]) {
    if (typeof l === 'string') return l.trim()
    if (l && typeof l === 'object') {
      const o = l as Record<string, unknown>
      const rel = o['@_rel']
      if ((rel === undefined || rel === 'alternate') && typeof o['@_href'] === 'string') return o['@_href']
    }
  }
  return ''
}

/** True when the title has a "(YYYY)" earlier than the current year: an old post being re-shared. */
export function hasOlderYear(title: string, now: number): boolean {
  const year = new Date(now).getUTCFullYear()
  return [...title.matchAll(/\((\d{4})\)/g)].some((m) => Number(m[1]) < year)
}

/** Parses a date; up to 24 hours ahead counts as `now`, further ahead or unreadable gives null. */
export function clampDate(raw: string, now: number): number | null {
  const t = Date.parse(raw.trim())
  if (Number.isNaN(t) || t > now + DAY_MS) return null
  return Math.min(t, now)
}

function parseFeed(xml: string, url: string): Record<string, any>[] {
  const valid = XMLValidator.validate(xml)
  if (valid !== true) throw new Error(`Malformed XML from ${url}: ${valid.err.msg}`)
  const doc = parser.parse(xml)
  if (doc.rss) return doc.rss.channel?.item ?? []
  if (doc.feed) return doc.feed.entry ?? []
  if (doc['rdf:RDF']) return doc['rdf:RDF'].item ?? []
  throw new Error(`Not an RSS or Atom feed: ${url}`)
}

export function rssSource(id: string, url: string, dropOlderYearTitles = false): Source {
  return {
    id,
    async fetch({ now, http }) {
      const items = parseFeed(await http(url), url)
      const out: RawStory[] = []
      for (const it of items) {
        const title = cleanTitle(text(it.title))
        const link = safeUrl(linkOf(it.link), url)
        const publishedAt = clampDate(
          text(it.pubDate ?? it.published ?? it['dc:date'] ?? it.updated ?? ''), now)
        if (!title || !link || publishedAt === null) continue
        if (dropOlderYearTitles && hasOlderYear(title, now)) continue
        const description = text(it.description ?? it.summary ?? it.content).trim()
        out.push({ sourceId: id, title, url: link, publishedAt, ...(description ? { description } : {}) })
      }
      return out
    },
  }
}
