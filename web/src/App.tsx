import { useEffect, useRef, useState } from 'react'
import { NOT_RUNNING, useNews, useSettings } from './api.tsx'
import { EmptyState } from './components/EmptyState.tsx'
import { SavedView } from './components/SavedView.tsx'
import { SettingsPanel } from './components/SettingsPanel.tsx'
import { Toast } from './components/Toast.tsx'
import { TopBar } from './components/TopBar.tsx'
import { TopicNav } from './components/TopicNav.tsx'
import { TopicView } from './components/TopicView.tsx'
import { useListInUse, useNow, useReducedEffects } from './hooks.ts'
import { pageState, topicFromHash, unavailableText } from './logic.ts'

export function App() {
  const now = useNow()
  const { listRef, listInUse } = useListInUse()
  const {
    news, latest, error, refresh, act, reload, showLatest, message, dismissMessage, saved, isSaved,
  } = useNews(listInUse)
  const settings = useSettings(reload, latest)
  const [topic, setTopic] = useState(() => topicFromHash(location.hash))
  const [activeStory, setActiveStory] = useState<string | null>(null)
  const [showSaved, setShowSaved] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const savedButton = useRef<HTMLButtonElement>(null)
  useReducedEffects(settings.view?.settings.reducedEffects)

  useEffect(() => {
    const onTopic = () => {
      setTopic(topicFromHash(location.hash))
      setShowSaved(false)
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

  function switchView(toSaved: boolean) {
    setShowSaved(toSaved)
    window.scrollTo(0, 0)
    if (!toSaved) savedButton.current?.focus()
  }
  // The browser settles hover and focus after these events, so look a moment later.
  const onListLeft = () => void setTimeout(showLatest)

  return (
    <div className="app">
      {/* Column for the globe, which is decoration */}
      <div className="globe-slot" aria-hidden="true" data-active-story={activeStory ?? undefined} />
      <div className="page">
        <TopBar
          lastRefreshAt={news?.lastRefreshAt ?? null} loaded={news !== null} refreshing={(news?.refreshing ?? false) && error === null} now={now}
          problem={problem} showingSaved={showSaved} savedButton={savedButton}
          onRefresh={refresh} onSaved={() => switchView(!showSaved)}
          onSettings={() => { settings.load(); setSettingsOpen(true) }}
        />
        {showSaved
          ? <main><SavedView stories={saved} now={now} onAction={act} onBack={() => switchView(false)} /></main>
          : state === 'ready' && news
            ? (
              <>
                <TopicNav categories={news.categories} current={topic} />
                <main>
                  <div ref={listRef} onPointerLeave={onListLeft} onBlur={onListLeft}>
                    <TopicView topic={topic} news={news} now={now} isSaved={isSaved} onAction={act} onActiveStory={setActiveStory} />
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
