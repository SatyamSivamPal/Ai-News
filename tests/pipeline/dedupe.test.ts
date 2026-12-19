import { describe, expect, it } from 'vitest'
import { groupStories, titleWords } from '../../server/pipeline/dedupe.ts'
import type { StoredStory } from '../../shared/types.ts'

const H = 3_600_000
let n = 0
function story(title: string, extra: Partial<StoredStory> = {}): StoredStory {
  n++
  return { id: `id${n}`, sourceId: 's', title, url: `https://e.com/${n}`, publishedAt: 1_000_000_000_000, ...extra }
}
const groups = (...s: StoredStory[]) => groupStories(s)

describe('groupStories by title', () => {
  it('merges near-identical titles', () => {
    const g = groups(story('OpenAI releases new coding model'), story('OpenAI releases a new coding model'))
    expect(g).toHaveLength(1)
    expect(g[0]!.members).toHaveLength(2)
  })
  it('keeps versions apart', () => {
    expect(groups(story('GPT-5.1 released by OpenAI'), story('GPT-5.2 released by OpenAI'))).toHaveLength(2)
  })
  it('keeps unrelated titles apart', () => {
    expect(groups(story('Robot learns to walk'), story('Chip maker raises funding'))).toHaveLength(2)
  })
  it('requires equal digit words', () => {
    expect(groups(story('Llama 4 launches today'), story('Llama launches today'))).toHaveLength(2)
  })
  it('uses 0.6 as inclusive threshold', () => {
    // sets {a1..a3 shared} + extras: 3/5 = 0.6 merges, 3/6 = 0.5 does not
    expect(groups(story('alpha beta gamma delta'), story('alpha beta gamma epsilon'))).toHaveLength(1)
    expect(groups(story('alpha beta gamma delta'), story('alpha beta gamma epsilon zeta'))).toHaveLength(2)
  })
  it('requires publication within 48 hours', () => {
    const t = 1_000_000_000_000
    expect(groups(story('Same big news today', { publishedAt: t }), story('Same big news today', { publishedAt: t + 48 * H }))).toHaveLength(1)
    expect(groups(story('Same big news today', { publishedAt: t }), story('Same big news today', { publishedAt: t + 48 * H + 1 }))).toHaveLength(2)
  })
  it('never matches titles that are only stop words', () => {
    expect(groups(story('The of and'), story('The of and'))).toHaveLength(2)
    expect(titleWords('The of and').size).toBe(0)
  })
  it('works for non-English titles and keeps 5.1 as one word', () => {
    expect(groups(story('Новая модель выпущена сегодня'), story('Новая модель выпущена сегодня!'))).toHaveLength(1)
    expect(groups(story('新しいモデル発表'), story('全く別のニュース記事'))).toHaveLength(2)
    expect([...titleWords('GPT-5.1 beats o3')].sort()).toEqual(['5.1', 'beats', 'gpt', 'o3'])
  })
})

describe('groupStories by link', () => {
  it('merges the same canonical link regardless of title or time', () => {
    const g = groups(
      story('Totally different', { url: 'https://www.e.com/a/?utm_source=x', publishedAt: 1000 }),
      story('Nothing alike here', { url: 'http://e.com/a', publishedAt: 1000 + 100 * H }),
    )
    expect(g).toHaveLength(1)
  })
  it('lets the link win over a title match', () => {
    const a = story('Quantum chip breaks record', { id: 'a', url: 'https://e.com/a', publishedAt: 1 })
    const b = story('Unrelated headline words', { id: 'b', url: 'https://e.com/b', publishedAt: 2 })
    const c = story('Quantum chip breaks record', { id: 'c', url: 'https://e.com/b', publishedAt: 3 })
    const g = groupStories([a, b, c])
    expect(g).toHaveLength(2)
    expect(g.find((x) => x.lead.id === 'b')!.members.map((m) => m.id)).toEqual(['b', 'c'])
  })
})

describe('groupStories ordering and shape', () => {
  it('earliest member leads, independent of input order', () => {
    const early = story('Chip maker unveils processor', { id: 'e', publishedAt: 100 })
    const late = story('Chip maker unveils processor', { id: 'l', publishedAt: 200 })
    for (const input of [[early, late], [late, early]]) {
      const g = groupStories(input)
      expect(g).toHaveLength(1)
      expect(g[0]!.lead.id).toBe('e')
      expect(g[0]!.members.map((m) => m.id)).toEqual(['e', 'l'])
    }
  })
  it('breaks time ties by id', () => {
    const a = story('Tie story here now', { id: 'a', publishedAt: 5 })
    const b = story('Tie story here now', { id: 'b', publishedAt: 5 })
    expect(groupStories([b, a])[0]!.lead.id).toBe('a')
  })
  it('lead uses own description, else the first available in the group', () => {
    const e = story('Model launch news today', { id: 'e', publishedAt: 1 })
    const m = story('Model launch news today', { id: 'm', publishedAt: 2, description: 'mid' })
    const l = story('Model launch news today', { id: 'l', publishedAt: 3, description: 'late' })
    const g = groupStories([l, m, e])
    expect(g[0]!.lead.description).toBe('mid')
    const own = story('Model launch news today', { id: 'o', publishedAt: 0, description: 'own' })
    expect(groupStories([own, m])[0]!.lead.description).toBe('own')
  })
  it('does not mutate its input', () => {
    const e = story('Model launch news today', { id: 'e', publishedAt: 1 })
    const m = story('Model launch news today', { id: 'm', publishedAt: 2, description: 'mid' })
    const input = [m, e]
    const snapshot = JSON.stringify(input)
    groupStories(input)
    expect(JSON.stringify(input)).toBe(snapshot)
    expect(e.description).toBeUndefined()
    expect(input[0]).toBe(m)
  })
  it('picks the most similar lead, then the earliest', () => {
    // short and long are distinct leads (0.5); x matches both, the later long one more closely
    const short = story('alpha beta gamma delta', { id: 'short', publishedAt: 1 })
    const long = story('alpha beta gamma delta epsilon zeta eta theta', { id: 'long', publishedAt: 2 })
    const x = story('alpha beta gamma delta epsilon zeta', { id: 'x', publishedAt: 3 })
    const g = groupStories([short, long, x])
    expect(g.map((gr) => gr.members.map((m) => m.id))).toEqual([['short'], ['long', 'x']])
    // equal similarity: the earliest lead wins
    const l1 = story('alpha beta gamma delta epsilon zeta', { id: 'l1', publishedAt: 1 })
    const l2 = story('alpha beta gamma delta eta theta', { id: 'l2', publishedAt: 2 })
    const y = story('alpha beta gamma delta epsilon eta', { id: 'y', publishedAt: 3 })
    const g2 = groupStories([l1, l2, y])
    expect(g2.map((gr) => gr.members.map((m) => m.id))).toEqual([['l1', 'y'], ['l2']])
  })
})

describe('groupStories scale', () => {
  const vocab = Array.from({ length: 400 }, (_, i) => `w${i.toString(36)}${'aeiou'[i % 5]}x`)
  const common = ['openai', 'google', 'new', 'model', 'ai', 'launches', 'chip', 'open', 'source', 'release']
  function rng(seed: number) {
    let s = seed
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  }
  function make(count: number): StoredStory[] {
    const r = rng(42)
    return Array.from({ length: count }, (_, i) => {
      const words = [common[Math.floor(r() * 10)]!, common[Math.floor(r() * 10)]!]
      for (let k = 0; k < 5; k++) words.push(vocab[Math.floor(r() * vocab.length)]!)
      if (r() < 0.2) words.push(String(Math.floor(r() * 20)))
      return {
        id: `s${i}`, sourceId: 'x', title: words.join(' '), url: `https://e.com/${i}`,
        publishedAt: 1_000_000_000_000 + Math.floor(r() * 7 * 24 * H),
      }
    })
  }

  it('groups 5,000 stories quickly', () => {
    const stories = make(5000)
    const start = performance.now()
    const g = groupStories(stories)
    expect(performance.now() - start).toBeLessThan(2000)
    expect(g.reduce((sum, x) => sum + x.members.length, 0)).toBe(5000)
  })

  it('gives the same result as comparing with every lead', () => {
    const stories = make(600)
    // force plenty of near-duplicates
    const dupes = stories.slice(0, 200).map((s, i) => ({
      ...s, id: `d${i}`, url: `https://e.com/d${i}`, title: s.title + (i % 3 ? '' : ' today'), publishedAt: s.publishedAt + (i % 5) * 20 * H,
    }))
    const all = [...stories, ...dupes]
    const sorted = [...all].sort((a, b) => a.publishedAt - b.publishedAt || (a.id < b.id ? -1 : 1))
    const ref: { lead: StoredStory; members: string[]; w: Set<string>; d: string }[] = []
    const digits = (w: Set<string>) => [...w].filter((x) => /\d/.test(x)).sort().join('|')
    for (const s of sorted) {
      const w = titleWords(s.title)
      let best = -1
      let bestSim = 0
      if (w.size > 0) {
        ref.forEach((g, i) => {
          let inter = 0
          for (const x of w) if (g.w.has(x)) inter++
          const sim = inter / (w.size + g.w.size - inter)
          if (sim >= 0.6 && digits(w) === g.d && s.publishedAt - g.lead.publishedAt <= 48 * H && sim > bestSim) {
            best = i
            bestSim = sim
          }
        })
      }
      if (best >= 0) ref[best]!.members.push(s.id)
      else ref.push({ lead: s, members: [s.id], w, d: digits(w) })
    }
    const actual = groupStories(all).map((g) => g.members.map((m) => m.id))
    expect(actual).toEqual(ref.map((g) => g.members))
    expect(actual.length).toBeLessThan(all.length)
  })
})
