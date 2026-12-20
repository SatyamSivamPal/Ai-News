import { useRef, useState } from 'react'
import { NOT_RUNNING, useNews, useSettings } from './api.tsx'
import { CategoryNav } from './components/CategoryNav.tsx'
import { EmptyState } from './components/EmptyState.tsx'
import { ListView } from './components/ListView.tsx'
import { SavedView } from './components/SavedView.tsx'
import { SettingsPanel } from './components/SettingsPanel.tsx'
import { Toast } from './components/Toast.tsx'
import { TopBar } from './components/TopBar.tsx'
import { useListInUse, useNow, useReducedEffects } from './hooks.ts'
import { pageState, unavailableText } from './logic.ts'

export function App() {
  const now = useNow()
  const { listRef, listInUse } = useListInUse()
  const {
    news, error, refresh, act, reload, showLatest, message, dismissMessage, saved, isSaved,
  } = useNews(listInUse)
  const settings = useSettings(reload)
  const [showSaved, setShowSaved] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const savedButton = useRef<HTMLButtonElement>(null)
  useReducedEffects(settings.view?.settings.reducedEffects)

  const disabled = settings.view?.settings.disabledSources ?? []
  const activeSources = settings.view ? settings.view.sources.length - disabled.length : Infinity
  const failed = (news?.failedSources ?? []).filter((s) => !disabled.includes(s.id))
  const state = pageState(news && { ...news, failedSources: failed }, error !== null, activeSources)
  const unavailable = state === 'unreachable' ? null : unavailableText(failed, activeSources)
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
      <TopBar
        lastRefreshAt={news?.lastRefreshAt ?? null} loaded={news !== null} refreshing={(news?.refreshing ?? false) && error === null} now={now}
        problem={problem} note={unavailable}
        savedCount={saved.length} showingSaved={showSaved} savedButton={savedButton}
        onRefresh={refresh} onSaved={() => switchView(!showSaved)}
        onSettings={() => { settings.load(); setSettingsOpen(true) }}
      />
      {showSaved
        ? <main><SavedView stories={saved} now={now} onAction={act} onBack={() => switchView(false)} /></main>
        : state === 'ready' && news
          ? (
            <>
              <CategoryNav categories={news.categories} refreshing={news.refreshing && error === null} now={now} />
              <main>
                <div ref={listRef} onPointerLeave={onListLeft} onBlur={onListLeft}>
                  <ListView news={news} now={now} isSaved={isSaved} onAction={act} />
                </div>
              </main>
            </>
          )
          : <main><EmptyState state={state} error={error} /></main>}
      <Toast message={message} onDone={dismissMessage} />
      {settingsOpen && <SettingsPanel {...settings} failedIds={failed.map((s) => s.id)} onClose={() => setSettingsOpen(false)} />}
    </div>
  )
}
