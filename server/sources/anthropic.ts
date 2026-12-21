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

const MAX_ARTICLES = 500
const MAX_ARTICLE_CHARS = 200_000
const MAX_TEXT = 2000
const MAX_TAG = 5000

interface Draft {
  start: number
  dead: boolean
  time: string | null
  title: string | null
  summary: string | null
  wrapped: string | null
  fallback: string | null
}

type Capture = 'time' | 'title' | 'summary'

/**
 * Tolerant, single-pass tokenizer keyed on structure (article, time, h2/h3, p, links), never on
 * generated class names. Every step moves forward, so the cost is linear in the input however
 * broken or hostile the HTML is. Articles are capped in number and size.
 */
export function parseAnthropicNews(html: string): RawStory[] {
  const out = new Map<string, RawStory>()
  let draft: Draft | null = null
  let count = 0
  let href: string | null = null // href of the <a> we are inside, if any
  let capture: Capture | null = null
  let text = ''

  const finish = () => {
    const d = draft
    draft = null
    capture = null
    href = null
    if (!d || d.dead || !d.time || !d.title) return
    const publishedAt = parseDate(decodeEntities(d.time).trim())
    const link = d.wrapped ?? d.fallback
    const url = link ? safeUrl(decodeEntities(link), PAGE) : null
    const title = cleanTitle(d.title)
    if (!publishedAt || !title || !url || out.has(url)) return
    const description = d.summary ? cleanTitle(d.summary) : ''
    out.set(url, { sourceId: 'anthropic', title, url, publishedAt, ...(description ? { description } : {}) })
  }

  const closeCapture = (name: Capture) => {
    if (capture !== name || !draft) return
    if (name === 'time') draft.time = text
    else if (name === 'title') draft.title = text
    else draft.summary = text
    capture = null
  }

  let nextGt = -1 // cached position of the next '>' so a run of unclosed '<' stays linear
  let pos = 0
  while (pos < html.length) {
    const lt = html.indexOf('<', pos)
    if (lt < 0) break
    if (capture && lt > pos && text.length < MAX_TEXT) text += html.slice(pos, Math.min(lt, pos + MAX_TEXT))
    pos = lt + 1
    const closing = html.charCodeAt(lt + 1) === 47 // '/'
    let i = closing ? lt + 2 : lt + 1
    const nameStart = i
    while (i < html.length && i - nameStart < 12) {
      const c = html.charCodeAt(i) | 32
      if ((c < 97 || c > 122) && !(html.charCodeAt(i) >= 48 && html.charCodeAt(i) <= 57)) break
      i++
    }
    if (i === nameStart) continue // a bare '<', just text
    if (nextGt < i) {
      nextGt = html.indexOf('>', i)
      if (nextGt < 0) break // no more tags can end
    }
    const name = html.slice(nameStart, i).toLowerCase()
    const attrs = nextGt - i <= MAX_TAG ? html.slice(i, nextGt) : ''
    pos = nextGt + 1
    if (capture && text.length < MAX_TEXT) text += ' '

    if (name === 'article') {
      if (!closing) {
        finish()
        if (++count > MAX_ARTICLES) break
        draft = { start: lt, dead: false, time: null, title: null, summary: null, wrapped: null, fallback: null }
      } else {
        finish()
      }
      continue
    }
    if (!draft) continue
    if (lt - draft.start > MAX_ARTICLE_CHARS) draft.dead = true
    if (draft.dead) continue

    if (name === 'time') {
      if (closing) closeCapture('time')
      else if (draft.time === null) { capture = 'time'; text = '' }
    } else if (name === 'h2' || name === 'h3') {
      if (closing) closeCapture('title')
      else if (draft.title === null) {
        if (href !== null && draft.wrapped === null) draft.wrapped = href
        capture = 'title'
        text = ''
      }
    } else if (name === 'p') {
      if (closing) closeCapture('summary')
      else if (draft.title !== null && draft.summary === null) { capture = 'summary'; text = '' }
    } else if (name === 'a') {
      if (closing) href = null
      else {
        const m = /\shref="([^"]{0,2000})"/i.exec(attrs)
        href = m ? m[1] : null
        if (href && draft.fallback === null && /\/news\/[^/]/.test(href)) draft.fallback = href
      }
    }
  }
  finish()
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
