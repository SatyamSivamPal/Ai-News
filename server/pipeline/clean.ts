import { createHash } from 'node:crypto'
import { decodeEntities } from '../sources/text.ts'

// Everything here scans with indexOf and never rescans the same text, so the
// time is linear in the input size even for hostile feeds.

const BLOCK_TAGS = new Set([
  'p', 'div', 'br', 'hr', 'li', 'ul', 'ol', 'dl', 'dt', 'dd', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'table', 'tr', 'td', 'th', 'thead', 'tbody', 'blockquote', 'pre', 'section', 'article', 'header',
  'footer', 'aside', 'nav', 'main', 'figure', 'figcaption', 'form', 'details', 'summary',
])
const INLINE_TITLE_TAGS = new Set(['b', 'i', 'em', 'strong', 'big', 'small', 'sub', 'sup', 'span', 'code', 'a', 'br', 'u'])

const isLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
const isAlnum = (c: number) => isLetter(c) || (c >= 48 && c <= 57)

/** Finds the next '>' at or after a position; remembers the answer so unclosed tags cost nothing extra. */
function gtFinder(s: string): (from: number) => number {
  let cached: number | undefined
  return (from) => {
    if (cached === undefined || (cached !== -1 && cached < from)) cached = s.indexOf('>', from)
    return cached
  }
}

/** Reads a tag name starting at `from` (lowercase), stopping at the first non-alphanumeric character. */
function tagNameAt(s: string, from: number): string {
  let end = from
  while (end < s.length && end - from < 20 && isAlnum(s.charCodeAt(end))) end++
  return s.slice(from, end).toLowerCase()
}

/** Cuts at a word boundary and appends an ellipsis so the result is at most `max` long. */
function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  const room = Math.max(max - 1, 0)
  let cut = text.slice(0, room)
  if (text[room] !== ' ') {
    const space = cut.lastIndexOf(' ')
    if (space > 0) cut = cut.slice(0, space)
  }
  cut = cut.trimEnd()
  const last = cut.charCodeAt(cut.length - 1)
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1)
  return cut + '…'
}

/** Turns feed HTML into short plain text, or null if nothing readable is left. Output is text, not HTML. */
export function plainText(html: string | undefined, maxLength = 220): string | null {
  if (!html) return null
  // Entities shrink text by at most 10 times, so this is enough raw text to fill maxLength.
  const limit = maxLength * 12 + 100
  const gt = gtFinder(html)
  const endTags: Record<string, RegExp> = {}
  const parts: string[] = []
  let size = 0
  const add = (text: string) => {
    if (text && size < limit) {
      const piece = text.length > limit - size ? text.slice(0, limit - size) : text
      parts.push(piece)
      size += piece.length
    }
  }

  let i = 0
  while (i < html.length && size < limit) {
    const lt = html.indexOf('<', i)
    if (lt === -1) {
      add(html.slice(i))
      break
    }
    add(html.slice(i, lt))
    const next = html.charCodeAt(lt + 1)
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4)
      if (end === -1) break
      i = end + 3
      continue
    }
    const closing = next === 47 // '/'
    const nameStart = closing ? lt + 2 : lt + 1
    const isTag = closing ? isLetter(html.charCodeAt(nameStart)) : isLetter(next)
    const special = next === 33 || next === 63 // '<!' or '<?'
    if (!isTag && !special) {
      add('<')
      i = lt + 1
      continue
    }
    const close = gt(lt + 1)
    if (close === -1) {
      add('<')
      i = lt + 1
      continue
    }
    i = close + 1
    if (special) continue
    const name = tagNameAt(html, nameStart)
    if ((name === 'script' || name === 'style') && !closing) {
      // Case-insensitive search on the original text, so indices stay valid for any characters.
      const re = (endTags[name] ??= new RegExp('</' + name, 'gi'))
      re.lastIndex = i
      const endTag = re.exec(html)?.index ?? -1
      if (endTag === -1) break
      const endClose = gt(endTag)
      if (endClose === -1) break
      i = endClose + 1
    } else if (BLOCK_TAGS.has(name)) {
      add(' ')
    }
  }

  const text = decodeEntities(parts.join('')).replace(/\s+/g, ' ').trim()
  return text ? truncate(text, maxLength) : null
}

/** Removes known inline formatting tags from a title and collapses whitespace. Entities are left alone. */
export function titleText(title: string): string {
  const gt = gtFinder(title)
  let out = ''
  let i = 0
  while (i < title.length) {
    const lt = title.indexOf('<', i)
    if (lt === -1) {
      out += title.slice(i)
      break
    }
    out += title.slice(i, lt)
    const closing = title.charCodeAt(lt + 1) === 47
    const nameStart = closing ? lt + 2 : lt + 1
    const name = tagNameAt(title, nameStart)
    const after = title.charCodeAt(nameStart + name.length)
    const nameEnds = Number.isNaN(after) || after === 62 || after === 47 || after <= 32
    const close = INLINE_TITLE_TAGS.has(name) && nameEnds ? gt(lt + 1) : -1
    if (close === -1) {
      out += '<'
      i = lt + 1
    } else {
      if (name === 'br') out += ' '
      i = close + 1
    }
  }
  return out.replace(/\s+/g, ' ').trim()
}

const TRACKING = /^(?:utm_.*|fbclid|gclid|mc_cid|mc_eid|igshid|ref_src)$/i

/** A form of the link used only to compare stories; users open the original url. */
export function canonicalUrl(url: string): string {
  let u: URL
  try {
    u = new URL(url.trim())
  } catch {
    return url.trim()
  }
  if (u.protocol === 'http:') u.protocol = 'https:'
  const host = u.hostname.startsWith('www.') ? u.hostname.slice(4) : u.hostname
  const params = [...u.searchParams.entries()]
    .filter(([key]) => !TRACKING.test(key))
    .sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
  const query = params.length ? '?' + new URLSearchParams(params).toString() : ''
  return `${u.protocol}//${host}${u.port ? ':' + u.port : ''}${u.pathname.replace(/\/+$/, '')}${query}`
}

export function storyId(url: string): string {
  return createHash('sha256').update(canonicalUrl(url)).digest('hex').slice(0, 16)
}
