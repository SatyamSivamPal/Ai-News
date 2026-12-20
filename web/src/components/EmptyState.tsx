import type { PageState } from '../logic.ts'

const TEXT: Record<Exclude<PageState, 'ready' | 'loading'>, [title: string, help: string]> = {
  collecting: ['Collecting the first stories', 'The dashboard is reading its sources. Stories appear here as they arrive, usually within a minute.'],
  unreachable: ['No news source could be reached', 'Check the internet connection, then press Refresh. The dashboard also tries again every 10 minutes.'],
  offline: ['The news could not be loaded', 'Make sure the dashboard is started, then press Refresh.'],
}

/** Fills the main area when there are no stories to list. */
export function EmptyState({ state, error }: { state: PageState; error: string | null }) {
  if (state === 'ready' || state === 'loading') return null
  const [title, help] = TEXT[state]
  return (
    <div className="empty" role="status">
      <div className="empty-trace" aria-hidden="true" data-refreshing={state === 'collecting'} />
      <h2>{state === 'offline' && error ? error : title}</h2>
      <p>{help}</p>
    </div>
  )
}
