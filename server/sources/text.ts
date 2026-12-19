const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d',
  ndash: '\u2013', mdash: '\u2014', hellip: '\u2026',
}

function decodeOnce(s: string): string {
  return s.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g, (m, dec, hex, name) => {
    if (name !== undefined) return NAMED[name] ?? m
    const code = dec !== undefined ? Number(dec) : parseInt(hex, 16)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m
  })
}

/** Decodes HTML entities, twice because some feeds double-encode them. */
export function decodeEntities(s: string): string {
  return decodeOnce(decodeOnce(s))
}

/** Plain-text title: entities decoded, whitespace collapsed. Empty string if nothing is left. */
export function cleanTitle(s: string): string {
  return decodeEntities(s).replace(/\s+/g, ' ').trim()
}

/** Returns the URL resolved against `base` if it is http(s), otherwise null. */
export function safeUrl(raw: string, base?: string): string | null {
  if (!raw.trim()) return null
  try {
    const u = new URL(raw.trim(), base)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}
