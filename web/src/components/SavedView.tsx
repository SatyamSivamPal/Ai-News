import type { Story } from '../../../shared/types.ts'
import type { StoryAction } from '../types.ts'
import { useActiveStory } from '../hooks.ts'
import { StoryItem } from './StoryItem.tsx'

interface Props {
  stories: Story[]
  now: number
  onAction: (story: Story, action: StoryAction) => void
  onBack: () => void
  /** False until the saved stories have arrived. */
  known: boolean
  onActiveStory: (id: string | null) => void
}

export function SavedView({ stories, now, onAction, onBack, known, onActiveStory }: Props) {
  const track = useActiveStory(stories.map((s) => s.id), onActiveStory)
  return (
    <section aria-labelledby="saved-title">
      <div className="title">
        <h2 id="saved-title" tabIndex={-1}>Saved</h2>
        {stories.length > 0 && <p>{stories.length}</p>}
        <button type="button" onClick={onBack}>Back to news</button>
      </div>
      {stories.length > 0
        ? (
          <ul>
            {stories.map((s) => <li key={s.id} {...track(s.id)}><StoryItem story={s} now={now} saved inSavedView onAction={onAction} /></li>)}
          </ul>
        )
        : known && <p className="quiet">Nothing saved yet. Press Save on a story to keep it here after it leaves the news.</p>}
    </section>
  )
}
