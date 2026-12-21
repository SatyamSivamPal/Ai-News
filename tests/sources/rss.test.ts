import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { rssSource } from '../../server/sources/rss.ts'

const fixture = (n: string) => readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8')
const NOW = Date.parse('2026-12-19T15:00:00Z')
const run = (xml: string, drop = false, url = 'https://feed.test/rss') =>
  rssSource('t', url, drop).fetch({ since: NOW - 172_800_000, now: NOW, http: async () => xml })

const rss = (items: string) => `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title>${items}</channel></rss>`
const item = (o: { title?: string; link?: string; date?: string; desc?: string }) =>
  `<item>${o.title === undefined ? '' : `<title>${o.title}</title>`}${o.link === undefined ? '<link>https://a.test/p</link>' : `<link>${o.link}</link>`}`
  + `${o.date === undefined ? '<pubDate>Fri, 18 Dec 2026 11:30:00 GMT</pubDate>' : o.date ? `<pubDate>${o.date}</pubDate>` : ''}`
  + `${o.desc ? `<description>${o.desc}</description>` : ''}</item>`

describe('rssSource', () => {
  it('reads a real RSS feed (CDATA titles and descriptions)', async () => {
    const out = await run(fixture('openai-rss.xml'))
    expect(out).toHaveLength(3)
    expect(out[0]).toMatchObject({
      sourceId: 't',
      title: 'Staying in the loop: Measuring human oversight of agent-mediated AI research',
      url: 'https://openai.com/index/human-oversight-of-ai-research',
      publishedAt: Date.parse('2026-12-18T11:30:00Z'),
    })
    expect(out[0].description).toContain('<p>OpenAI measures human oversight')
  })

  it('reads a real Atom feed, using the alternate link and published over updated', async () => {
    const out = await run(fixture('verge-atom.xml'))
    expect(out).toHaveLength(2)
    expect(out[0].title).toBe('Of course AI can\u2019t make GTA VI')
    expect(out[0].url).toBe('https://www.theverge.com/entertainment/1059453/gta-6-ai-epic-games')
    // published 09:00 -05:00 = 14:00Z, updated is earlier (19:45 -05:00 the day before)
    expect(out[0].publishedAt).toBe(Date.parse('2026-12-19T14:00:00Z'))
    expect(out[0].description).toBeTruthy()
  })

  it('gives [] for an empty feed and works with a single item', async () => {
    expect(await run(fixture('arxiv-empty.xml'))).toEqual([])
    expect(await run(rss(item({ title: 'Solo' })))).toHaveLength(1)
  })

  it('picks the right Atom link from a list, or the one without rel', async () => {
    const atom = (links: string) => `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>T</title>${links}<updated>2026-12-19T10:00:00Z</updated></entry></feed>`
    const a = await run(atom('<link rel="replies" href="https://a.test/c"/><link rel="alternate" href="https://a.test/p"/>'))
    expect(a[0].url).toBe('https://a.test/p')
    const b = await run(atom('<link rel="enclosure" href="https://a.test/x.mp3"/><link href="https://a.test/q"/>'))
    expect(b[0].url).toBe('https://a.test/q')
    expect(a[0].publishedAt).toBe(Date.parse('2026-12-19T10:00:00Z'))
  })

  it('makes relative links absolute against the feed address', async () => {
    const out = await run(rss(item({ title: 'r', link: '/blog/post-1' })), false, 'https://site.test/feed/')
    expect(out[0].url).toBe('https://site.test/blog/post-1')
  })

  it('handles CDATA links', async () => {
    const out = await run(rss(item({ title: 'c', link: '<![CDATA[https://a.test/cdata]]>' })))
    expect(out[0].url).toBe('https://a.test/cdata')
  })

  it('drops items with a missing or unreadable date', async () => {
    const out = await run(rss(item({ title: 'a', date: '' }) + item({ title: 'b', date: 'sometime soon' }) + item({ title: 'c' })))
    expect(out.map((s) => s.title)).toEqual(['c'])
  })

  it('understands numeric offsets and zone names', async () => {
    const out = await run(rss(
      item({ title: 'gmt', date: 'Fri, 18 Dec 2026 11:00:00 GMT' })
      + item({ title: 'est', date: 'Fri, 18 Dec 2026 06:00:00 EST' })
      + item({ title: 'off', date: 'Fri, 18 Dec 2026 12:00:00 +0100' })))
    const eleven = Date.parse('2026-12-18T11:00:00Z')
    expect(out.map((s) => s.publishedAt)).toEqual([eleven, eleven, eleven])
  })

  it('clamps a date up to 24 hours ahead to now and drops one further ahead', async () => {
    const out = await run(rss(
      item({ title: 'soon', date: 'Sat, 19 Dec 2026 23:00:00 GMT' })
      + item({ title: 'edge', date: 'Sun, 20 Dec 2026 15:00:00 GMT' })
      + item({ title: 'far', date: 'Sun, 20 Dec 2026 15:00:01 GMT' })))
    expect(out.map((s) => [s.title, s.publishedAt])).toEqual([['soon', NOW], ['edge', NOW]])
  })

  it('does not filter by age: that is the caller\'s job', async () => {
    const out = await run(rss(item({ title: 'old', date: 'Mon, 01 Jan 2024 00:00:00 GMT' })))
    expect(out).toHaveLength(1)
  })

  it('drops non-http(s) links and items without a link', async () => {
    const out = await run(rss(
      item({ title: 'js', link: 'javascript:alert(1)' }) + item({ title: 'ftp', link: 'ftp://a.test/x' })
      + item({ title: 'data', link: 'data:text/html,x' }) + '<item><title>nolink</title><pubDate>Fri, 18 Dec 2026 11:30:00 GMT</pubDate></item>'
      + item({ title: 'ok' })))
    expect(out.map((s) => s.title)).toEqual(['ok'])
  })

  it('decodes entities in titles (also double-encoded), trims, and drops empty titles', async () => {
    const out = await run(rss(
      item({ title: '  Tom &amp;amp; Jerry&#8217;s &lt;big&gt; day  ' }) + item({ title: '   ' }) + item({})))
    expect(out.map((s) => s.title)).toEqual(['Tom & Jerry\u2019s <big> day'])
  })

  it('drops older-year titles only when asked to', async () => {
    const xml = rss(item({ title: 'Old post (2019)' }) + item({ title: 'New (2026)' }) + item({ title: 'No year' }) + item({ title: 'Future (2030)' }))
    expect((await run(xml)).map((s) => s.title)).toHaveLength(4)
    expect((await run(xml, true)).map((s) => s.title)).toEqual(['New (2026)', 'No year', 'Future (2030)'])
  })

  it('rejects malformed XML and non-feed documents', async () => {
    await expect(run('<rss><channel><item><title>x</item></channel>')).rejects.toThrow(/Malformed/)
    await expect(run('<html><body>hi</body></html>')).rejects.toThrow(/Not an RSS/)
    await expect(run('')).rejects.toThrow()
  })

  it('parses a large legitimate feed full of entities', async () => {
    const items = Array.from({ length: 5000 }, (_, i) =>
      item({ title: `Paper ${i} &amp; more &lt;x&gt;`, link: `https://a.test/${i}`, desc: 'a &amp; b &amp; c &amp; d' })).join('')
    const out = await run(rss(items))
    expect(out).toHaveLength(5000)
    expect(out[4999].title).toBe('Paper 4999 & more <x>')
  })

  it('does not expand an entity bomb', async () => {
    const bomb = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;">]>`
      + rss(item({ title: '&d;&d;&d;&d;&d;&d;&d;&d;&d;&d;' })).replace(/^<\?xml[^>]*\?>/, '')
    // Defined entities are not expanded: the title comes out literally and small.
    const out = await run(bomb)
    expect(out).toHaveLength(1)
    expect(out[0].title).toBe('&d;&d;&d;&d;&d;&d;&d;&d;&d;&d;')
    expect(out[0].title.length).toBeLessThan(100)
  })

  it('handles a hostile body just under 10 MB of &amp; quickly', async () => {
    const xml = rss(item({ title: 'x', desc: '&amp;'.repeat(Math.floor(9_900_000 / 5)) }))
    const start = performance.now()
    const out = await run(xml).catch((e: Error) => e)
    expect(performance.now() - start).toBeLessThan(5000)
    if (out instanceof Error) expect(out.message).toMatch(/entit|expansion|limit/i)
    else expect(out).toHaveLength(1)
  })
})
