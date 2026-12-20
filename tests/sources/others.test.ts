import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { SOURCES } from '../../server/config.ts'
import { anthropic, parseAnthropicNews } from '../../server/sources/anthropic.ts'
import { github } from '../../server/sources/github.ts'
import { hackerNews } from '../../server/sources/hackernews.ts'
import { ALL_SOURCES } from '../../server/sources/index.ts'
import { rssSource } from '../../server/sources/rss.ts'

const fixture = (n: string) => readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8')
const NOW = Date.parse('2026-12-19T15:00:00Z')
const since = NOW - 172_800_000

describe('hackerNews', () => {
  const run = (body: unknown) => hackerNews.fetch({ since, now: NOW, http: async () => typeof body === 'string' ? body : JSON.stringify(body) })

  it('maps hits and uses points as popularity', async () => {
    const out = await run(fixture('hn.json'))
    expect(out).toHaveLength(3)
    expect(out[0]).toEqual({
      sourceId: 'hackernews', title: 'Paper2Agent: Research papers transformed into AI-driven scientific agents',
      url: 'https://www.the-newpress.com/aie/article/doi/10.66178/aie-0026-0024',
      publishedAt: 1797691162000, popularity: 1,
    })
  })

  it('asks for the right search', async () => {
    const http = vi.fn(async () => '{"hits":[]}')
    await hackerNews.fetch({ since, now: NOW, http })
    expect(http).toHaveBeenCalledWith(
      `https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=200&numericFilters=created_at_i>${since / 1000},points>=20`)
  })

  it('links a post without a URL to its discussion, and drops unusable hits', async () => {
    const t = 1797691162
    const out = await run({ hits: [
      { title: 'Ask HN: Anything?', url: null, objectID: '77', created_at_i: t, points: 30 },
      { title: 'Bad scheme', url: 'javascript:1', objectID: '78', created_at_i: t, points: 30 },
      { title: '', url: 'https://a.test', objectID: '79', created_at_i: t, points: 30 },
      { title: null, url: 'https://a.test', objectID: '80', created_at_i: t, points: 30 },
      { title: 'No date', url: 'https://a.test', objectID: '81', points: 30 },
    ] })
    expect(out.map((s) => [s.title, s.url])).toEqual([['Ask HN: Anything?', 'https://news.ycombinator.com/item?id=77']])
  })

  it('drops titles with an older year in parentheses', async () => {
    const t = 1797691162
    const out = await run({ hits: [
      { title: 'Classic paper (2019)', url: 'https://a.test/1', objectID: '1', created_at_i: t, points: 50 },
      { title: 'Fresh (2026)', url: 'https://a.test/2', objectID: '2', created_at_i: t, points: 50 },
    ] })
    expect(out.map((s) => s.title)).toEqual(['Fresh (2026)'])
  })

  it('rejects when the body is not JSON', async () => {
    await expect(run('<html>')).rejects.toThrow()
  })
})

describe('github', () => {
  it('maps repositories: owner/name, created_at, stars', async () => {
    const urls: string[] = []
    const http = async (u: string) => { urls.push(u); return fixture('github.json') }
    const out = await github.fetch({ since: NOW - 7 * 86_400_000, now: NOW, http })
    expect(out[0]).toMatchObject({
      sourceId: 'github', title: 'walidboulanouar/freefall', url: 'https://github.com/walidboulanouar/freefall',
      publishedAt: Date.parse('2026-12-15T00:03:35Z'), popularity: 32720,
    })
    expect(out[0].description).toContain('open-source alternative')
    expect(out).toHaveLength(2) // both searches return the same fixture: de-duplicated by url
  })

  it('searches topic:llm and topic:ai-agents using now minus 48 hours, whatever `since` is', async () => {
    const urls: string[] = []
    const http = async (u: string) => { urls.push(u); return '{"items":[]}' }
    await github.fetch({ since: NOW - 7 * 86_400_000, now: NOW, http })
    const qs = urls.map((u) => new URL(u).searchParams)
    expect(qs.map((q) => q.get('q'))).toEqual([
      'topic:llm created:>=2026-12-17 stars:>=25', 'topic:ai-agents created:>=2026-12-17 stars:>=25',
    ])
    for (const q of qs) {
      expect(q.get('sort')).toBe('stars')
      expect(q.get('per_page')).toBe('20')
    }
  })
})

describe('anthropic', () => {
  const stories = () => parseAnthropicNews(fixture('anthropic-news.html'))

  it('reads featured and tile articles once each', () => {
    const s = stories()
    expect(s.map((x) => x.url)).toEqual([
      'https://www.anthropic.com/conjectures',
      'https://www.anthropic.com/news/risk-report-updates',
      'https://www.anthropic.com/news/joint-statement-cryptography',
    ])
  })

  it('turns the date into 12:00 UTC and decodes titles and summaries', () => {
    const s = stories()
    expect(s[1].publishedAt).toBe(Date.UTC(2026, 11, 10, 12))
    expect(s[1].title).toBe('Updating the alignment and AI R&D risk assessments from our August Risk Report')
    expect(s[2].publishedAt).toBe(Date.UTC(2026, 11, 5, 12))
    expect(s[2].description).toContain("We're publishing a joint statement")
    expect(s[0].publishedAt).toBe(Date.UTC(2026, 11, 17, 12))
  })

  it('handles double-encoded entities and repeated links to one story', () => {
    const html = `<article><time>Dec 9, 2026</time><a href="/news/a"><img/></a><a href="/news/a"><h3>Q&amp;amp;A &amp;#x27;quoted&amp;#x27;</h3><p>S</p></a></article>`
      + `<article><time>Dec 9, 2026</time><a href="/news/a"><h3>Same story again</h3></a></article>`
    const s = parseAnthropicNews(html)
    expect(s).toHaveLength(1)
    expect(s[0].title).toBe("Q&A 'quoted'")
  })

  it('skips articles with no date or title and rejects javascript links', () => {
    const html = `<article><a href="/news/x"><h3>No time</h3></a></article>`
      + `<article><time>Dec 9, 2026</time><a href="javascript:1"><h3>Bad link</h3></a></article>`
      + `<article><time>not a date</time><a href="/news/y"><h3>Bad date</h3></a></article>`
    expect(parseAnthropicNews(html)).toEqual([])
  })

  it('fetches the news page and rejects when no article can be read', async () => {
    const http = vi.fn(async () => fixture('anthropic-news.html'))
    expect(await anthropic.fetch({ since, now: NOW, http })).toHaveLength(3)
    expect(http).toHaveBeenCalledWith('https://www.anthropic.com/news')
    await expect(anthropic.fetch({ since, now: NOW, http: async () => '<html><body><div>redesigned</div></body></html>' }))
      .rejects.toThrow(/no articles/)
  })
})

describe('anthropic parser on hostile pages', () => {
  const modulePath = new URL('../../server/sources/anthropic.ts', import.meta.url).href
  // Runs in a child process with a hard kill, so a quadratic regression fails in seconds instead of hanging the suite.
  const parseInChild = (htmlExpr: string) => {
    const code = `const { parseAnthropicNews } = await import(${JSON.stringify(modulePath)})
      const html = ${htmlExpr}
      const t = performance.now(); const out = parseAnthropicNews(html)
      console.log(JSON.stringify({ ms: performance.now() - t, n: out.length, size: html.length }))`
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { timeout: 4000, killSignal: 'SIGKILL', encoding: 'utf8' })
    return r
  }

  it.each([
    ['unclosed <article>', "'<article>'.repeat(300000)"],
    ['unclosed <time>', "'<article>' + '<time>'.repeat(330000)"],
    ['unclosed <p>', "'<article><time>Dec 9, 2026</time><a href=\"/news/a\"><h3>T</h3>' + '<p>'.repeat(330000)"],
    ['unclosed <a href>', "'<article><time>Dec 9, 2026</time>' + '<a href=\"/news/a\">'.repeat(150000)"],
    ['unclosed <h3>', "'<article><time>Dec 9, 2026</time>' + '<h3>'.repeat(330000)"],
    ['bare <', "'<article><time>Dec 9, 2026</time><h3>T</h3>' + '<'.repeat(2000000)"],
    ['tags without >', "'<article><time>Dec 9, 2026</time>' + '<a href=\"/news/a\" '.repeat(100000)"],
    ['many complete articles', "'<article><time>Dec 9, 2026</time><a href=\"/news/a\"><h3>T</h3></a></article>'.repeat(30000)"],
  ])('stays fast on %s', (_name, expr) => {
    const r = parseInChild(expr)
    expect(r.error, 'killed or failed to start: ' + r.signal).toBeUndefined()
    expect(r.status, r.stderr).toBe(0)
    const { ms } = JSON.parse(r.stdout)
    expect(ms).toBeLessThan(1500)
  })

  it('caps the number of articles and the size of one article', () => {
    const many = Array.from({ length: 2000 }, (_, i) =>
      `<article><time>Dec 9, 2026</time><a href="/news/s${i}"><h3>T${i}</h3></a></article>`).join('')
    expect(parseAnthropicNews(many).length).toBeLessThanOrEqual(500)
    const huge = `<article><time>Dec 9, 2026</time>${'x'.repeat(300_000)}<a href="/news/late"><h3>Late</h3></a></article>`
    expect(parseAnthropicNews(huge)).toEqual([])
  })
})

describe('Lobsters', () => {
  it('drops older-year titles like Hacker News does', async () => {
    const xml = `<rss version="2.0"><channel>`
      + `<item><title>Old thing (2019)</title><link>https://a.test/1</link><pubDate>Fri, 18 Dec 2026 07:07:48 -0600</pubDate></item>`
      + `<item><title>New thing</title><link>https://a.test/2</link><pubDate>Fri, 18 Dec 2026 07:07:48 -0600</pubDate></item></channel></rss>`
    for (const id of ['lobsters-distributed', 'lobsters-compsci']) {
      const src = ALL_SOURCES.find((s) => s.id === id)!
      expect((await src.fetch({ since, now: NOW, http: async () => xml })).map((s) => s.title)).toEqual(['New thing'])
    }
    // other feeds keep such titles
    expect(await rssSource('x', 'https://x.test/f').fetch({ since, now: NOW, http: async () => xml })).toHaveLength(2)
  })
})

describe('ALL_SOURCES', () => {
  it('has the same ids as the config', () => {
    expect(ALL_SOURCES.map((s) => s.id).sort()).toEqual(SOURCES.map((s) => s.id).sort())
  })
})
