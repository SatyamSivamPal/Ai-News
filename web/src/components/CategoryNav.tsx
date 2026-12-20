import type { CSSProperties } from 'react'
import { freshness, windowDays } from '../logic.ts'
import type { NewsView } from '../types.ts'

interface Props {
  categories: NewsView['categories']
  refreshing: boolean
  now: number
}

/**
 * Links to each category, each with a small trace of its stories: newest at the right, best ranked tallest.
 * While the dashboard refreshes, a line sweeps across the traces.
 */
export function CategoryNav({ categories, refreshing, now }: Props) {
  return (
    <nav className="scope" aria-label="Categories" data-refreshing={refreshing}>
      {categories.map((c) => (
        <a key={c.id} href={`#${c.id}`} className="channel">
          <span className="channel-name">{c.name}</span>
          <span className="channel-count">{c.total}</span>
          <span className="trace" aria-hidden="true">
            {c.stories.map((s, rank) => (
              <span key={s.id} className="tick" style={{ '--fresh': freshness(s.publishedAt, c.id, now), '--height': 1 - rank * 0.1 } as CSSProperties} />
            ))}
          </span>
          <span className="trace-scale" aria-hidden="true"><span>{windowDays(c.id)} days ago</span><span>now</span></span>
        </a>
      ))}
    </nav>
  )
}
