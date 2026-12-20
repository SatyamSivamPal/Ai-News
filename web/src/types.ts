import type { NewsView } from '../../server/pipeline/index.ts'
import type { Story } from '../../shared/types.ts'

export type { NewsView }

/** What GET /api/news returns. */
export interface News extends NewsView {
  lastRefreshAt: number | null
  refreshing: boolean
  failedSources: { id: string; name: string }[]
}

export type StoryAction = 'open' | 'save' | 'unsave' | 'hide'

/** A save or unsave the page already shows but the server list does not include yet. */
export interface SaveChange {
  story: Story
  saved: boolean
}
