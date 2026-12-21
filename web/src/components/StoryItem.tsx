import type { MouseEvent } from 'react'
import type { Story } from '../../../shared/types.ts'
import { ageText, articleUrl } from '../logic.ts'
import type { StoryAction } from '../types.ts'

interface Props {
  story: Story
  now: number
  saved: boolean
  onAction: (story: Story, action: StoryAction) => void
  /** In the Saved view the only action is to remove the story from it. */
  inSavedView?: boolean
}

/** Moves focus to a neighbour before a story disappears, so keyboard users keep their place. */
function focusNeighbour(button: HTMLElement) {
  const item = button.closest('li')
  const neighbour = item?.nextElementSibling ?? item?.previousElementSibling
  const target = neighbour?.querySelector<HTMLElement>('h3 a') ?? button.closest('section')?.querySelector<HTMLElement>('h2')
  target?.focus({ preventScroll: true })
}

export function StoryItem({ story, now, saved, onAction, inSavedView = false }: Props) {
  const { title, description, otherSources } = story
  const recordOpen = () => onAction(story, 'open')
  const removeWith = (action: StoryAction) => (e: MouseEvent<HTMLButtonElement>) => {
    focusNeighbour(e.currentTarget)
    onAction(story, action)
  }
  return (
    <article className="story">
      <h3>
        <a
          href={articleUrl(story.url)} target="_blank" rel="noopener noreferrer"
          onClick={recordOpen} onAuxClick={(e) => { if (e.button === 1) recordOpen() }}
        >
          {title}
        </a>
      </h3>
      {description && <p className="story-text">{description}</p>}
      <p className="story-source">
        {story.sourceName}, <time dateTime={new Date(story.publishedAt).toISOString()}>{ageText(story.publishedAt, now)}</time>
        {otherSources > 0 && `, +${otherSources} ${otherSources === 1 ? 'source' : 'sources'}`}
      </p>
      <div className="story-actions">
        {inSavedView
          ? <button type="button" aria-label={`Remove: ${title}`} onClick={removeWith('unsave')}>Remove</button>
          : (
            <>
              <button
                type="button" aria-pressed={saved} aria-label={`${saved ? 'Saved' : 'Save'}: ${title}`}
                onClick={() => onAction(story, saved ? 'unsave' : 'save')}
              >
                {saved ? 'Saved' : 'Save'}
              </button>
              <button type="button" aria-label={`Hide: ${title}`} onClick={removeWith('hide')}>Hide</button>
            </>
          )}
      </div>
    </article>
  )
}
