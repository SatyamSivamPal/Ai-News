import type { Story } from '../../../shared/types.ts'
import { countText, isFirstFill } from '../logic.ts'
import type { News, StoryAction } from '../types.ts'
import { StoryCard } from './StoryCard.tsx'

interface Props {
  news: News
  now: number
  isSaved: (story: Story) => boolean
  onAction: (story: Story, action: StoryAction) => void
}

export function ListView({ news, now, isSaved, onAction }: Props) {
  const cards = (stories: Story[]) => stories.map((s) => (
    <li key={s.id}><StoryCard story={s} now={now} saved={isSaved(s)} onAction={onAction} /></li>
  ))
  return (
    <>
      {news.top.length > 0 && (
        <section className="top" aria-labelledby="top-title">
          <h2 id="top-title" tabIndex={-1}>Top now</h2>
          <ol className="top-stories">{cards(news.top)}</ol>
        </section>
      )}
      {news.categories.map((c) => (
        <section key={c.id} id={c.id} className="category" aria-labelledby={`${c.id}-title`}>
          <div className="category-head">
            <h2 id={`${c.id}-title`} tabIndex={-1}>{c.name}</h2>
            {c.stories.length > 0 && <p>{countText(c.stories.length, c.total)}</p>}
          </div>
          {c.stories.length > 0
            ? <ul className="stories">{cards(c.stories)}</ul>
            : <p className="quiet">{isFirstFill(news) ? 'Still collecting' : 'Quiet right now'}</p>}
        </section>
      ))}
    </>
  )
}
