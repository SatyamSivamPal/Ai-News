import type { CategoryId, Story } from '../../shared/types.ts'
import type { News, NewsView, SaveChange } from './types.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const POLL_MS = 60_000
const REFRESHING_POLL_MS = 2000
const NAMES_SHOWN = 6

export type TopicId = 'top' | CategoryId
export type ViewId = TopicId | 'saved'

const VIEW_IDS: Record<ViewId, true> = {
  top: true, models: true, coding: true, research: true, robotics: true, hardware: true, startups: true, systems: true, saved: true,
}

/** The topic, or Saved, named by the page address. Anything unknown gives Top stories. */
export function viewFromHash(hash: string): ViewId {
  const id = hash.slice(1)
  return Object.hasOwn(VIEW_IDS, id) ? (id as ViewId) : 'top'
}

/** The stories of a topic. */
export const storiesOf = (news: NewsView, topic: TopicId): Story[] =>
  news.categories.find((c) => c.id === topic)?.stories ?? news.top

export function ageText(at: number, now: number): string {
  const age = now - at
  if (age < MINUTE) return 'just now'
  if (age < HOUR) return `${Math.floor(age / MINUTE)} min ago`
  if (age < DAY) return `${Math.floor(age / HOUR)}h ago`
  return `${Math.floor(age / DAY)}d ago`
}

export const updatedText = (lastRefreshAt: number | null, now: number): string =>
  lastRefreshAt === null ? 'Not updated yet' : `Updated ${ageText(lastRefreshAt, now)}`

export const countText = (shown: number, total: number): string => (total > shown ? `${shown} of ${total}` : String(shown))

const allFailed = (failed: unknown[], activeSources: number) => failed.length > 0 && failed.length >= activeSources

export function unavailableText(failed: { name: string }[], activeSources: number): string | null {
  if (failed.length === 0) return null
  if (allFailed(failed, activeSources)) return 'No source could be reached, so these stories are from an earlier update'
  const names = failed.map((s) => s.name)
  const list = names.length <= NAMES_SHOWN
    ? names.join(', ')
    : `${names.slice(0, NAMES_SHOWN - 1).join(', ')} and ${names.length - NAMES_SHOWN + 1} more`
  return `${failed.length} ${failed.length === 1 ? 'source' : 'sources'} unavailable: ${list}`
}

/** The link to use for a story, or undefined if it is not a normal web address. */
export function articleUrl(url: string): string | undefined {
  return /^https?:\/\//i.test(url) ? url : undefined
}

/** Story groups can get a new lead between fetches, so two copies match if they share any member. */
function sameStory(a: Story, b: Story): boolean {
  const ids = new Set([a.id, ...a.memberIds])
  return [b.id, ...b.memberIds].some((id) => ids.has(id))
}

export function isSaved(story: Story, saved: Story[], changes: SaveChange[]): boolean {
  return changes.find((c) => sameStory(c.story, story))?.saved ?? saved.some((s) => sameStory(s, story))
}

export function visibleSaved(saved: Story[], changes: SaveChange[]): Story[] {
  const added = changes.filter((c) => c.saved && !saved.some((s) => sameStory(s, c.story))).map((c) => c.story)
  return [...added, ...saved.filter((s) => isSaved(s, saved, changes))]
}

/** The ids the server knows a saved story by, which can differ from the id it has in the news. */
export function savedIdsFor(story: Story, saved: Story[]): string[] {
  const ids = saved.filter((s) => sameStory(s, story)).map((s) => s.id)
  return ids.length > 0 ? ids : [story.id]
}

/** Adds a pending change, replacing any earlier one for the same story. */
export function withSaveChange(changes: SaveChange[], change: SaveChange): SaveChange[] {
  return [change, ...changes.filter((c) => !sameStory(c.story, change.story))]
}

export function withoutHidden<T extends NewsView>(view: T, hidden: ReadonlySet<string>): T {
  if (hidden.size === 0) return view
  const keep = (s: Story) => !hidden.has(s.id) && !s.memberIds.some((id) => hidden.has(id))
  return {
    ...view,
    top: view.top.filter(keep),
    categories: view.categories.map((c) => {
      const stories = c.stories.filter(keep)
      return { ...c, stories, total: c.total - (c.stories.length - stories.length) }
    }),
  }
}

const hasStories = (view: NewsView) => view.categories.some((c) => c.stories.length > 0)

/** True while the very first refresh is still bringing in stories. */
export const isFirstFill = (news: News): boolean => news.refreshing && news.lastRefreshAt === null

/** May newly fetched stories replace the ones on screen? Not while the list is in use, or cards would jump. */
export function mayApply(shown: News | null, listInUse: boolean): boolean {
  return !listInUse || shown === null || !hasStories(shown) || isFirstFill(shown)
}

export const pollDelay = (news: News | null, unreachable: boolean): number =>
  news?.refreshing && !unreachable ? REFRESHING_POLL_MS : POLL_MS

/** What the main area shows: the list ('ready') or one of the situations without any stories. */
export type PageState = 'loading' | 'offline' | 'collecting' | 'unreachable' | 'ready'

export function pageState(news: News | null, unreachable: boolean, activeSources: number): PageState {
  if (news === null) return unreachable ? 'offline' : 'loading'
  if (hasStories(news)) return 'ready'
  if (isFirstFill(news)) return 'collecting'
  if (news.lastRefreshAt === null || allFailed(news.failedSources, activeSources)) return 'unreachable'
  return 'ready'
}
