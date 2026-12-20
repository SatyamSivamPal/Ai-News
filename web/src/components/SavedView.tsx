import type { Story } from '../../../shared/types.ts'
import type { StoryAction } from '../types.ts'
import { StoryCard } from './StoryCard.tsx'

interface Props {
  stories: Story[]
  now: number
  onAction: (story: Story, action: StoryAction) => void
  onBack: () => void
}

export function SavedView({ stories, now, onAction, onBack }: Props) {
  return (
    <section className="category" aria-labelledby="saved-title">
      <div className="category-head">
        <h2 id="saved-title" tabIndex={-1}>Saved</h2>
        {stories.length > 0 && <p>{stories.length}</p>}
        <button type="button" className="button" onClick={onBack}>Back to news</button>
      </div>
      {stories.length > 0
        ? (
          <ul className="stories">
            {stories.map((s) => <li key={s.id}><StoryCard story={s} now={now} saved inSavedView onAction={onAction} /></li>)}
          </ul>
        )
        : <p className="quiet">Nothing saved yet. Press Save on a story to keep it here after it leaves the news.</p>}
    </section>
  )
}
