import type { RawStory } from '../../shared/types.ts'
import { anthropic } from './anthropic.ts'
import { github } from './github.ts'
import { hackerNews } from './hackernews.ts'
import type { Http } from './http.ts'
import { rssSource } from './rss.ts'

export type { Http } from './http.ts'
export { createHttp } from './http.ts'
export { rssSource } from './rss.ts'

export interface Source {
  id: string
  fetch(ctx: { since: number; now: number; http: Http }): Promise<RawStory[]>
}

/** [id, feed url, drop titles that carry an older year]. Ids match SOURCES in config. */
const FEEDS: [string, string, boolean?][] = [
  ['openai', 'https://openai.com/news/rss.xml'],
  ['deepmind', 'https://deepmind.google/blog/rss.xml'],
  ['googleai', 'https://blog.google/technology/ai/rss/'],
  ['huggingface', 'https://huggingface.co/blog/feed.xml'],
  ['nvidia', 'https://blogs.nvidia.com/feed/'],
  ['meta-engineering', 'https://engineering.fb.com/feed/'],
  ['arxiv-ai', 'https://rss.arxiv.org/rss/cs.AI'],
  ['arxiv-ro', 'https://rss.arxiv.org/rss/cs.RO'],
  ['techcrunch-ai', 'https://techcrunch.com/category/artificial-intelligence/feed/'],
  ['techcrunch-venture', 'https://techcrunch.com/category/venture/feed/'],
  ['verge-ai', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml'],
  ['ars', 'https://feeds.arstechnica.com/arstechnica/technology-lab'],
  ['tomshardware', 'https://www.tomshardware.com/feeds/all'],
  ['ieee-robotics', 'https://spectrum.ieee.org/feeds/topic/robotics.rss'],
  ['robot-report', 'https://www.therobotreport.com/feed/'],
  ['infoq', 'https://feed.infoq.com/architecture-design/'],
  ['bytebytego', 'https://blog.bytebytego.com/feed'],
  ['cloudflare', 'https://blog.cloudflare.com/rss/'],
  ['netflix', 'https://netflixtechblog.com/feed'],
  ['github-engineering', 'https://github.blog/engineering/feed/'],
  ['aws-architecture', 'https://aws.amazon.com/blogs/architecture/feed/'],
  ['lobsters-distributed', 'https://lobste.rs/t/distributed.rss', true],
  ['lobsters-compsci', 'https://lobste.rs/t/compsci.rss', true],
  ['devto-dsa', 'https://dev.to/feed/tag/dsa'],
  ['devto-systemdesign', 'https://dev.to/feed/tag/systemdesign'],
  ['arxiv-ds', 'https://rss.arxiv.org/rss/cs.DS'],
  ['quanta', 'https://www.quantamagazine.org/feed/'],
]

export const ALL_SOURCES: Source[] = [
  hackerNews,
  github,
  anthropic,
  ...FEEDS.map(([id, url, old]) => rssSource(id, url, old)),
]
