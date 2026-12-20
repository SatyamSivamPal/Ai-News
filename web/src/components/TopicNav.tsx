import type { TopicId } from '../logic.ts'
import type { NewsView } from '../types.ts'

/** Links to the topics. The address holds the choice, so Back and reload work. */
export function TopicNav({ categories, current }: { categories: NewsView['categories']; current: TopicId }) {
  const topics: { id: TopicId; name: string }[] = [{ id: 'top', name: 'Top stories' }, ...categories]
  return (
    <nav className="topics" aria-label="Topics">
      {topics.map(({ id, name }) => (
        <a key={id} href={`#${id}`} aria-current={id === current ? 'page' : undefined} data-name={name}>{name}</a>
      ))}
    </nav>
  )
}
