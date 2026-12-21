import type { StoredStory } from '../../shared/types.ts'
import { canonicalUrl } from './clean.ts'

export interface StoryGroup {
  lead: StoredStory
  members: StoredStory[]
}

const WINDOW_MS = 48 * 3_600_000
const MIN_SIMILARITY = 0.6

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'at', 'for', 'with', 'by', 'from',
  'as', 'is', 'are', 'was', 'were', 'be', 'been', 'it', 'its', 'this', 'that', 'these', 'those',
  'has', 'have', 'had', 'will', 'can', 'not', 'into', 'over', 'about', 's',
])

/** Lowercase words of a title without stop words. Letters and digits of any language; 5.1 stays one word. */
export function titleWords(title: string): Set<string> {
  const words = new Set<string>()
  for (const m of title.toLowerCase().matchAll(/[\p{L}\p{N}]+(?:\.\p{N}+)*/gu)) {
    if (!STOP_WORDS.has(m[0])) words.add(m[0])
  }
  return words
}

const digitKey = (words: Set<string>) => [...words].filter((w) => /\p{N}/u.test(w)).sort().join('|')

interface Group {
  lead: StoredStory
  members: StoredStory[]
  words: Set<string>
  digits: string
}

const hasText = (s: string | undefined): s is string => !!s && s.trim() !== ''

/**
 * Merges stories about the same thing. Stories are handled oldest first (ties by id), so the earliest
 * member leads and input order does not matter. A shared canonical link with any member always merges;
 * otherwise a title matches a group lead when the word sets are similar enough, the words with digits
 * are equal and the stories are within 48 hours. Leads are found through a word index instead of
 * comparing with every lead; leads sharing no word can never reach the threshold, so the result is the same.
 */
export function groupStories(stories: StoredStory[]): StoryGroup[] {
  const sorted = [...stories].sort((a, b) => a.publishedAt - b.publishedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const groups: Group[] = []
  const byLink = new Map<string, Group>()
  // Leads are added oldest first; `start` skips leads more than 48 hours older than the current story.
  const byWord = new Map<string, { leads: Group[]; start: number }>()
  const order = new Map<Group, number>()

  for (const story of sorted) {
    const link = canonicalUrl(story.url)
    let target = byLink.get(link)
    const words = titleWords(story.title)
    const digits = digitKey(words)

    if (!target && words.size > 0) {
      const shared = new Map<Group, number>()
      for (const w of words) {
        const entry = byWord.get(w)
        if (!entry) continue
        while (entry.start < entry.leads.length && story.publishedAt - entry.leads[entry.start]!.lead.publishedAt > WINDOW_MS) entry.start++
        for (let k = entry.start; k < entry.leads.length; k++) {
          const g = entry.leads[k]!
          shared.set(g, (shared.get(g) ?? 0) + 1)
        }
      }
      let bestSim = 0
      for (const [g, inter] of shared) {
        const sim = inter / (words.size + g.words.size - inter)
        if (sim < MIN_SIMILARITY || g.digits !== digits) continue
        if (story.publishedAt - g.lead.publishedAt > WINDOW_MS) continue
        if (sim > bestSim || (sim === bestSim && order.get(g)! < order.get(target!)!)) {
          target = g
          bestSim = sim
        }
      }
    }

    if (target) {
      target.members.push(story)
    } else {
      target = { lead: story, members: [story], words, digits }
      order.set(target, groups.length)
      groups.push(target)
      for (const w of words) {
        const entry = byWord.get(w)
        if (entry) entry.leads.push(target)
        else byWord.set(w, { leads: [target], start: 0 })
      }
    }
    if (!byLink.has(link)) byLink.set(link, target)
  }

  return groups.map((g) => {
    if (hasText(g.lead.description)) return { lead: g.lead, members: g.members }
    const donor = g.members.find((m) => hasText(m.description))
    return { lead: donor ? { ...g.lead, description: donor.description } : g.lead, members: g.members }
  })
}
