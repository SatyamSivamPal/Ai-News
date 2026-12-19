import { describe, expect, it } from 'vitest'
import { CATEGORIES, DEFAULT_SETTINGS, SOURCES } from '../../server/config.ts'
import { classify, hasKeyword, isBlocked } from '../../server/pipeline/classify.ts'
import type { StoredStory } from '../../shared/types.ts'

let n = 0
function story(sourceId: string, title: string, description?: string): StoredStory {
  n++
  return { id: `id${n}`, sourceId, title, url: `https://e.com/${n}`, publishedAt: 1, ...(description ? { description } : {}) }
}
function from(sourceId: string, title: string, description?: string) {
  return classify(story(sourceId, title, description), SOURCES.find((s) => s.id === sourceId)!)
}
const hn = (title: string, description?: string) => from('hackernews', title, description)
const arxivAi = (title: string, description?: string) => from('arxiv-ai', title, description)
const cat = (r: ReturnType<typeof hn>) => r?.category ?? null

describe('hasKeyword', () => {
  it('matches whole words only', () => {
    expect(hasKeyword('Advances in cryptography', 'crypto')).toBe(false)
    expect(hasKeyword('Crypto prices fall', 'crypto')).toBe(true)
  })
  it('allows an optional plural s', () => {
    expect(hasKeyword('Two new GPUs', 'gpu')).toBe(true)
    expect(hasKeyword('Two new GPUx', 'gpu')).toBe(false)
  })
  it('is case-insensitive', () => {
    expect(hasKeyword('NVIDIA unveils', 'nvidia')).toBe(true)
  })
  it('works next to punctuation and hyphens', () => {
    expect(hasKeyword('(GPU), fast', 'gpu')).toBe(true)
    expect(hasKeyword('GPU-accelerated', 'gpu')).toBe(true)
    expect(hasKeyword('pre-gpu era', 'gpu')).toBe(true)
  })
  it('treats any Unicode letter or number as part of a longer word', () => {
    expect(hasKeyword('gpuÃ© rocks', 'gpu')).toBe(false)
    expect(hasKeyword('Ã©Crypto', 'crypto')).toBe(false)
    expect(hasKeyword('gpu2', 'gpu')).toBe(false)
    expect(hasKeyword('æ—¥æœ¬gpu', 'gpu')).toBe(false)
    expect(hasKeyword('æ—¥æœ¬ gpu æ—¥æœ¬', 'gpu')).toBe(true)
  })
  it('handles keywords with spaces, dots, plus signs and hyphens', () => {
    expect(hasKeyword('Why C++ is back', 'c++')).toBe(true)
    expect(hasKeyword('C++ 26 is coming', 'c++')).toBe(true)
    expect(hasKeyword('Learning (C++)', 'c++')).toBe(true)
    expect(hasKeyword('Learning C++, fast', 'c++')).toBe(true)
    expect(hasKeyword('Learning xC++', 'c++')).toBe(false)
    expect(hasKeyword('Acme raises $5M', 'raises $')).toBe(true)
    expect(hasKeyword('Acme raised €12M', 'raised €')).toBe(true)
    expect(hasKeyword('Store raises prices', 'raises $')).toBe(false)
    expect(hasKeyword('Store araises $5', 'raises $')).toBe(false)
    expect(hasKeyword('c++s', 'c++')).toBe(true)
    expect(hasKeyword('An open-source tool', 'open-source')).toBe(true)
    expect(hasKeyword('Visit the White   House', 'white house')).toBe(true)
    expect(hasKeyword('White\nHouse', 'white house')).toBe(true)
    expect(hasKeyword('Node.js 30', 'node.js')).toBe(true)
    expect(hasKeyword('Nodexjs 30', 'node.js')).toBe(false)
  })
  it('matches nothing for an empty or blank keyword', () => {
    expect(hasKeyword('anything', '')).toBe(false)
    expect(hasKeyword('anything at all', '   ')).toBe(false)
  })
  it('escapes regular expression characters in keywords', () => {
    expect(hasKeyword('anything', '.*')).toBe(false)
    expect(hasKeyword('ab', '(b')).toBe(false)
    expect(hasKeyword('x [y] z', '[y]')).toBe(true)
  })
})

describe('isBlocked', () => {
  const s = (t: string, d?: string) => story('hackernews', t, d)
  it('blocks on title or description', () => {
    expect(isBlocked(s('Bitcoin hits a record'), ['bitcoin'])).toBe(true)
    expect(isBlocked(s('A quiet title', 'about the White House'), ['white house'])).toBe(true)
  })
  it('does not block part of a longer word', () => {
    expect(isBlocked(s('Advances in cryptography'), ['crypto'])).toBe(false)
  })
  it('ignores blank entries and an empty list', () => {
    expect(isBlocked(s('Anything'), ['', '  '])).toBe(false)
    expect(isBlocked(s('Anything'), [])).toBe(false)
  })
  it('survives hostile keywords', () => {
    expect(isBlocked(s('Anything'), ['(', '\\', '[', 'a'.repeat(60)])).toBe(false)
  })
  it('blocks the default topics', () => {
    expect(isBlocked(s('Senate passes a bill'), DEFAULT_SETTINGS.blocked)).toBe(true)
    expect(isBlocked(s('Faster GPU kernels'), DEFAULT_SETTINGS.blocked)).toBe(false)
  })
})

describe('classify examples', () => {
  it.each([
    ['New humanoid robot folds laundry', 'robotics'],
    ['Show HN: an open source coding agent', 'coding'],
    ['Startup raises $40M Series B', 'startups'],
    ['NVIDIA unveils new GPU', 'hardware'],
    ['How we scaled our distributed database', 'systems'],
    ['A faster shortest path algorithm', 'systems'],
    ['A history of medieval bread', null],
  ])('%s -> %s', (title, expected) => {
    expect(cat(hn(title))).toBe(expected)
  })
  it('puts an arXiv AI paper with no keywords in research', () => {
    expect(arxivAi('On convergence of something obscure')).toEqual({ category: 'research', keywords: [] })
  })
})

describe('classify scoring', () => {
  it('needs a title keyword from a general source', () => {
    expect(hn('Pleasant weather', 'a robot')).toBeNull()
    expect(hn('Pleasant weather', 'a robot and a humanoid and a drone')).toMatchObject({ category: 'robotics' })
  })
  it('counts three description-only keywords as enough', () => {
    expect(hn('Pleasant weather', 'robot humanoid drone')).toMatchObject({ category: 'robotics' })
  })
  it('lets a bonus-3 source place a story in its home category without keywords', () => {
    expect(from('openai', 'Our plans for the year')).toMatchObject({ category: 'models' })
  })
  it('lets a bonus-2 source add 2 to its home, so one description keyword is enough but none is not', () => {
    expect(from('techcrunch-ai', 'Pleasant weather')).toBeNull()
    expect(from('techcrunch-ai', 'Pleasant weather', 'a gpt')).toMatchObject({ category: 'models' })
    expect(from('techcrunch-ai', 'Our gpt')).toMatchObject({ category: 'models' })
  })
  it('lets a bonus-3 source lose to a higher-scoring category', () => {
    const r = from('openai', 'A new humanoid robot and a quadruped robot')
    expect(r?.category).toBe('robotics')
  })
  it('breaks a tie in favour of the home category, then config order', () => {
    // models: 3 (bonus) + 0, systems: 3 (title keyword) -> tie, home wins
    expect(from('openai', 'Notes on database design')).toMatchObject({ category: 'models' })
    // no home: tie between coding (github) and startups (acquisition) -> config order, coding
    expect(cat(hn('GitHub acquisition'))).toBe('coding')
  })
  it('returns matched keywords of the chosen category, title first, without duplicates', () => {
    const r = hn('A robot and a humanoid', 'a drone, a robot, and a quadruped')
    expect(r?.category).toBe('robotics')
    expect(r?.keywords).toEqual(['robot', 'humanoid', 'drone', 'quadruped'])
  })
  it('returns no keywords from other categories', () => {
    expect(hn('Humanoid robot uses a gpu')?.keywords).toEqual(['robot', 'humanoid'])
  })
})

describe('keyword quality', () => {
  it('does not treat vague words as category evidence', () => {
    expect(hn('Cursor position in a text field')).toBeNull()
    expect(hn('A potato chip recipe')).toBeNull()
    expect(hn('How to write a paper airplane')).toBeNull()
    expect(hn('Autonomous communities of Spain')).toBeNull()
    expect(hn('Man spied on Silicon Valley firms')).toBeNull()
    expect(hn('A venture into the wilderness')).toBeNull()
    expect(hn('How to fold a paper crane')).toBeNull()
    expect(hn('Transformer substation fire')).toBeNull()
    expect(hn('Alignment of the wheels')).toBeNull()
    expect(hn('Replication crisis in psychology')).toBeNull()
    expect(hn('Accelerator program for founders')).toBeNull()
    expect(hn('Council raises taxes')).toBeNull()
    expect(hn('Intel inside a cell')).toBeNull()
  })
  it('still places the obvious stories', () => {
    expect(cat(hn('Cursor ships a new coding agent'))).toBe('coding')
    expect(cat(hn('Intel announces a new CPU'))).toBe('hardware')
    expect(cat(hn('A new AI chip from a startup'))).toBe('hardware')
    expect(cat(hn('Researchers publish a paper on interpretability'))).toBe('research')
    expect(cat(hn('Autonomous robot delivers parcels'))).toBe('robotics')
    expect(cat(hn('AI lab raises $200M in funding'))).toBe('startups')
    expect(cat(hn('Autonomous vehicles reach the suburbs'))).toBe('robotics')
    expect(cat(hn('Intel Xeon prices cut'))).toBe('hardware')
    expect(cat(hn('Venture capital firm closes a new fund'))).toBe('startups')
    expect(cat(hn('A research paper on bees'))).toBe('research')
  })
  it('places stories the first keyword lists missed (found on real feeds)', () => {
    expect(cat(hn('Micron expands DRAM output'))).toBe('hardware')
    expect(cat(hn('SSD prices plunge in Japan'))).toBe('hardware')
    expect(cat(hn('Grok ignored its orders'))).toBe('models')
    expect(cat(hn('ChatGPT adds a voice mode'))).toBe('models')
    expect(cat(hn('A new AI model beats the benchmark'))).toBe('models')
    expect(cat(hn('Shed the load: how we handle failover'))).toBe('systems')
    expect(cat(hn('What we learned from scaling Git to millions of repos'))).toBe('systems')
    expect(cat(hn('Just how fast can a Postgres queue go'))).toBe('systems')
    expect(cat(hn('A distributed lock service'))).toBe('systems')
  })
})

describe('funding and Intel headlines', () => {
  it.each(['hackernews', 'techcrunch-ai'])('places plain funding headlines in startups from %s', (id) => {
    expect(from(id, 'Acme raises $5M to build billing software')?.category).toBe('startups')
    expect(from(id, 'Acme raises €12M')?.category).toBe('startups')
    expect(from(id, 'Acme raised £3M')?.category).toBe('startups')
    expect(from(id, 'Store raises prices again')?.category).not.toBe('startups')
  })
  it('does not call a price rise funding', () => {
    expect(hn('Store raises prices again')).toBeNull()
  })
  it('places clear Intel hardware stories without matching bare intel', () => {
    expect(cat(hn('Intel Core Ultra gets a refresh'))).toBe('hardware')
    expect(cat(hn("Intel's next Xeon leaks"))).toBe('hardware')
    expect(cat(hn('Intel Foundry wins a customer'))).toBe('hardware')
    expect(hn('Intel officials say the plan is sound')).toBeNull()
  })
})

describe('config keywords', () => {
  it('has no keyword that could be a regular expression surprise', () => {
    for (const c of CATEGORIES) for (const k of c.keywords) expect(k, c.id).toMatch(/^[a-z0-9][a-z0-9 .+$€£-]*$/)
  })
})

describe('speed', () => {
  it('blocks and classifies 5000 stories in under a second', () => {
    const titles = [
      'Show HN: a tiny database in Rust', 'The new GPU from NVIDIA is fast', 'A history of medieval bread',
      'Startup raises $20M seed round', 'Researchers release a new dataset', 'Humanoid robots in the warehouse',
      'Why I stopped using microservices', 'Weekend project: a text editor',
    ]
    const desc = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(8)
    const stories = Array.from({ length: 5000 }, (_, i) => story('hackernews', `${titles[i % titles.length]} ${i}`, desc))
    const hnSrc = SOURCES.find((s) => s.id === 'hackernews')!
    const t = performance.now()
    let kept = 0
    for (const s of stories) if (!isBlocked(s, DEFAULT_SETTINGS.blocked) && classify(s, hnSrc)) kept++
    const ms = performance.now() - t
    expect(kept).toBeGreaterThan(0)
    expect(ms).toBeLessThan(1000)
  })
})
