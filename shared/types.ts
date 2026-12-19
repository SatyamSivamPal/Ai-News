export type CategoryId =
  | 'models' | 'coding' | 'research' | 'robotics' | 'hardware' | 'startups' | 'systems'

export interface RawStory {
  sourceId: string
  title: string
  url: string
  publishedAt: number
  description?: string
  popularity?: number
}

export interface StoredStory extends RawStory {
  id: string
}

export interface Story {
  id: string
  memberIds: string[]
  title: string
  url: string
  sourceId: string
  sourceName: string
  publishedAt: number
  description: string | null
  category: CategoryId
  keywords: string[]
  otherSources: number
  score: number
}

/** Keys: 'source:x', 'category:x', 'keyword:x' */
export type Taste = Record<string, number>

export interface Settings {
  favourites: string[]
  blocked: string[]
  disabledSources: string[]
  reducedEffects: boolean | null
}

export interface SourceConfig {
  id: string
  name: string
  home: CategoryId | null
  bonus: 0 | 2 | 3
}
