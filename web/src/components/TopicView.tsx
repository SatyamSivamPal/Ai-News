import { useEffect, useState } from 'react'
import type { Story } from '../../../shared/types.ts'
import { countText, isFirstFill } from '../logic.ts'
import type { TopicId } from '../logic.ts'
import type { News, StoryAction } from '../types.ts'
import { StoryItem } from './StoryItem.tsx'

interface Props {
  topic: TopicId
  news: News
  now: number
  isSaved: (story: Story) => boolean
  onAction: (story: Story, action: StoryAction) => void
  /** Told which story the pointer is on or, failing that, which has focus. */
  onActiveStory: (id: string | null) => void
}

/** The stories of one topic. */
export function TopicView({ topic, news, now, isSaved, onAction, onActiveStory }: Props) {
  const [hovered, setHovered] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const category = news.categories.find((c) => c.id === topic)
  const stories = category?.stories ?? news.top
  // A story that was hidden or left the topic sends no leave or blur event, so check that it is still here.
  const active = [hovered, focused].find((id) => stories.some((s) => s.id === id)) ?? null
  useEffect(() => {
    onActiveStory(active)
    return () => onActiveStory(null)
  }, [active, onActiveStory])

  return (
    <section aria-labelledby="topic-title">
      <div className="title">
        <h2 id="topic-title" tabIndex={-1}>{category?.name ?? 'Top stories'}</h2>
        {category && stories.length > 0 && <p>{countText(stories.length, category.total)}</p>}
      </div>
      {stories.length > 0
        ? (
          <ul>
            {stories.map((s) => (
              <li
                key={s.id} onPointerEnter={() => setHovered(s.id)} onPointerLeave={() => setHovered(null)}
                onFocus={() => setFocused(s.id)} onBlur={() => setFocused(null)}
              >
                <StoryItem story={s} now={now} saved={isSaved(s)} onAction={onAction} />
              </li>
            ))}
          </ul>
        )
        : <p className="quiet">{isFirstFill(news) ? 'Still collecting' : 'Quiet right now'}</p>}
    </section>
  )
}
