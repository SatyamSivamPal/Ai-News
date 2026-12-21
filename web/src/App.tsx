import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { NOT_RUNNING, useNews, useSettings } from './api.tsx'
import { EmptyState } from './components/EmptyState.tsx'
import { SavedView } from './components/SavedView.tsx'
import { SettingsPanel } from './components/SettingsPanel.tsx'
import { Toast } from './components/Toast.tsx'
import { TopBar } from './components/TopBar.tsx'
import { TopicNav } from './components/TopicNav.tsx'
import { TopicView } from './components/TopicView.tsx'
import { useListInUse, useNow, useReducedEffects } from './hooks.ts'
import { pageState, storiesOf, unavailableText, viewFromHash } from './logic.ts'
import type { TopicId } from './logic.ts'

const Globe = lazy(() => import('./globe/Globe.tsx'))

const wideQuery = () => window.matchMedia('(min-width: 1000px)')
const subscribeWide = (onChange: () => void) => {
  const query = wideQuery()
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

let webgl: boolean | undefined
/** Whether this browser can draw the globe. Asked once, before the first layout, so the list never jumps sideways. */
function canDrawGlobe(): boolean {
  if (webgl === undefined) {
    try { webgl = document.createElement('canvas').getContext('webgl2') !== null } catch { webgl = false }
  }
  return webgl
}

/** Leaves the globe out, without a message, if its code cannot be loaded. */
class GlobeBoundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onFail() }
  render() { return this.state.failed ? null : this.props.children }
}

export function App() {
  const now = useNow()
  const { listRef, listInUse } = useListInUse()
  const {
    news, latest, error, refresh, act, reload, showLatest, message, dismissMessage, saved, isSaved,
  } = useNews(listInUse)
  const settings = useSettings(reload, latest)
  const [view, setView] = useState(() => viewFromHash(location.hash))
  const [lastTopic, setLastTopic] = useState<TopicId>('top')
  const topic = view === 'saved' ? lastTopic : view
  const showSaved = view === 'saved'
  const [activeStory, setActiveStory] = useState<string | null>(null)
  const wide = useSyncExternalStore(subscribeWide, () => wideQuery().matches)
  const [globeFailed, setGlobeFailed] = useState(false)
  const [slow, setSlow] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const savedButton = useRef<HTMLButtonElement>(null)
  const reduced = useReducedEffects(settings.view?.settings.reducedEffects, slow)

  useEffect(() => {
    const onTopic = () => {
      const next = viewFromHash(location.hash)
      setView((before) => {
        if (before === 'saved' && next !== 'saved') setTimeout(() => savedButton.current?.focus())
        return next
      })
      if (next !== 'saved') setLastTopic(next)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onTopic)
    return () => window.removeEventListener('hashchange', onTopic)
  }, [])

  const disabled = settings.view?.settings.disabledSources ?? []
  const activeSources = settings.view ? settings.view.sources.length - disabled.length : Infinity
  const failed = (news?.failedSources ?? []).filter((s) => !disabled.includes(s.id))
  const state = pageState(news && { ...news, failedSources: failed }, error !== null, activeSources)
  const unavailable = unavailableText(failed, activeSources)
  const problem = state === 'offline' ? null : error === NOT_RUNNING ? `${error}. Start it, then press Refresh.` : error

  useEffect(() => { if (view !== 'saved') setLastTopic(view) }, [view])

  /** Saved gets its own history entry, which remembers the topic it was opened from, also after a reload. */
  function switchView(toSaved: boolean) {
    if (toSaved) {
      history.pushState({ savedFrom: topic }, '', '#saved')
      setView('saved')
      window.scrollTo(0, 0)
    } else if ((history.state as { savedFrom?: string } | null)?.savedFrom) {
      history.back()
    } else {
      location.hash = 'top'
    }
  }

  const globeStories = useMemo(
    () => (showSaved ? saved : news ? storiesOf(news, topic) : []).map((s) => s.id),
    [showSaved, saved, news, topic],
  )
  const globeIds = useStable(globeStories)
  const withGlobe = wide && !globeFailed && canDrawGlobe()
  // The browser settles hover and focus after these events, so look a moment later.
  const onListLeft = () => void setTimeout(showLatest)

  return (
    <div className={withGlobe ? 'app with-globe' : 'app'}>
      {withGlobe && (
        // The globe is decoration, so it is hidden from screen readers. Its code loads once the news is there.
        <div className="globe-slot" aria-hidden="true" data-active-story={activeStory ?? undefined}>
          {news && (
            <GlobeBoundary onFail={() => setGlobeFailed(true)}>
              <Suspense fallback={null}>
                <Globe
                  storyIds={globeIds} activeStoryId={activeStory} effects={reduced ? 'reduced' : 'full'}
                  onSlow={() => setSlow(true)} onFail={() => setGlobeFailed(true)}
                />
              </Suspense>
            </GlobeBoundary>
          )}
        </div>
      )}
      <div className="page">
        <TopBar
          lastRefreshAt={news?.lastRefreshAt ?? null} loaded={news !== null} refreshing={(news?.refreshing ?? false) && error === null} now={now}
          problem={problem} showingSaved={showSaved} savedButton={savedButton}
          onRefresh={refresh} onSaved={() => switchView(!showSaved)}
          onSettings={() => { settings.load(); setSettingsOpen(true) }}
        />
        {showSaved
          ? <main><SavedView stories={saved} now={now} onAction={act} onBack={() => switchView(false)} known={news !== null} onActiveStory={setActiveStory} /></main>
          : state === 'ready' && news
            ? (
              <>
                <TopicNav categories={news.categories} current={topic} />
                <main>
                  <div ref={listRef} onPointerLeave={onListLeft} onBlur={onListLeft}>
                    <TopicView key={topic} topic={topic} news={news} now={now} isSaved={isSaved} onAction={act} onActiveStory={setActiveStory} />
                  </div>
                  {unavailable && <p className="unavailable">{unavailable}</p>}
                </main>
              </>
            )
            : <main><EmptyState state={state} error={error} /></main>}
      </div>
      <Toast message={message} onDone={dismissMessage} />
      {settingsOpen && <SettingsPanel {...settings} failedIds={failed.map((s) => s.id)} onClose={() => setSettingsOpen(false)} />}
    </div>
  )
}

/** The same array as last time while its contents are the same, so the globe only redraws for a real change. */
function useStable(ids: string[]): string[] {
  const kept = useRef(ids)
  if (kept.current.join() !== ids.join()) kept.current = ids
  return kept.current
}
