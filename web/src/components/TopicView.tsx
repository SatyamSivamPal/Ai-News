import type { Story } from '../../../shared/types.ts'
import { useActiveStory } from '../hooks.ts'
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
  const category = news.categories.find((c) => c.id === topic)
  const stories = category?.stories ?? news.top
  const track = useActiveStory(stories.map((s) => s.id), onActiveStory)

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
              <li key={s.id} {...track(s.id)}>
                <StoryItem story={s} now={now} saved={isSaved(s)} onAction={onAction} />
              </li>
            ))}
          </ul>
        )
        : <p className="quiet">{isFirstFill(news) ? 'Still collecting' : 'Quiet right now'}</p>}
    </section>
  )
}
