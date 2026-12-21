import { useCallback, useEffect, useRef, useState } from 'react'
import type { Settings, Story } from '../../shared/types.ts'
import { isSaved, mayApply, pollDelay, savedIdsFor, visibleSaved, withoutHidden, withSaveChange } from './logic.ts'
import type { News, SaveChange, StoryAction } from './types.ts'

const TIMEOUT_MS = 10_000
export const NOT_RUNNING = 'Dashboard is not running'

class RequestError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Sends one request to the dashboard's own server. Errors carry a message fit to show. */
async function request(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<Response> {
  let res: Response
  try {
    res = await fetch(path, {
      method,
      headers: {
        ...(method === 'GET' ? {} : { 'X-Dashboard': '1' }),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      keepalive: method === 'POST', // recording a visit must survive the page losing focus or closing
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new RequestError(0, NOT_RUNNING)
  }
  if (res.ok) return res
  const answer = (await res.json().catch(() => null)) as { error?: unknown } | null
  throw new RequestError(res.status, typeof answer?.error === 'string' ? answer.error : `The dashboard answered with error ${res.status}`)
}

const getJson = async <T,>(path: string): Promise<T> => (await request('GET', path)).json() as Promise<T>
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err))

async function sendAction(action: StoryAction, id: string): Promise<void> {
  try {
    await request('POST', `/api/stories/${encodeURIComponent(id)}/${action}`)
  } catch (err) {
    // Already gone from the server, so the wanted result is there.
    const gone = err instanceof RequestError && err.status === 404
    if (!(gone && (action === 'hide' || action === 'unsave'))) throw err
  }
}

const FAILED: Record<Exclude<StoryAction, 'open'>, string> = {
  save: 'Could not save that story',
  unsave: 'Could not remove that story from Saved',
  hide: 'Could not hide that story, so it is back in the list',
}

export interface Message {
  text: string
  /** A failure is shown on screen; anything else is only announced to screen readers. */
  failure: boolean
}

/**
 * Loads the news, keeps it current and applies the user's actions at once.
 * `listInUse` says whether the pointer or keyboard is in the list: new data then waits, so cards do not jump.
 */
export function useNews(listInUse: () => boolean) {
  const [latest, setLatest] = useState<News | null>(null)
  const [shown, setShown] = useState<News | null>(null)
  const [saved, setSaved] = useState<Story[]>([])
  const [saveChanges, setSaveChanges] = useState<SaveChange[]>([])
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<Message | null>(null)
  const [loads, setLoads] = useState(0)
  const latestRef = useRef<News | null>(null)
  const shownRef = useRef<News | null>(null)
  const savedRef = useRef<Story[]>([])
  const newestLoad = useRef(0)
  const actionCount = useRef(0) // goes up when an action starts and when it ends
  const pendingActions = useRef(0)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const refreshAsked = useRef(false)

  /** Puts the latest fetched stories on screen, unless the list is in use. */
  const showLatest = useCallback(() => {
    if (!mayApply(shownRef.current, listInUse())) return
    shownRef.current = latestRef.current
    setShown(latestRef.current)
  }, [listInUse])

  const reload = useCallback(async () => {
    const load = ++newestLoad.current
    const actionsBefore = actionCount.current
    try {
      const [news, savedNow] = await Promise.all([getJson<News>('/api/news'), getJson<Story[]>('/api/saved')])
      if (load !== newestLoad.current) return
      setError(null)
      if (refreshAsked.current && !news.refreshing) {
        refreshAsked.current = false
        setMessage({ text: 'Refresh finished', failure: false })
      }
      // An action ran meanwhile, so this answer may be out of date. The action reloads when it is done.
      if (actionsBefore !== actionCount.current) return
      latestRef.current = news
      savedRef.current = savedNow
      setLatest(news)
      setSaved(savedNow)
      if (pendingActions.current === 0) setSaveChanges([])
      showLatest()
    } catch (err) {
      if (load === newestLoad.current) setError(errorText(err))
    } finally {
      setLoads((n) => n + 1)
    }
  }, [showLatest])

  useEffect(() => { void reload() }, [reload])

  const delay = pollDelay(latest, error !== null)
  useEffect(() => {
    // A hidden tab does not ask; showing it again asks at once (below) and starts the timer again.
    const timer = setTimeout(() => { if (!document.hidden) void reload() }, delay)
    return () => clearTimeout(timer)
  }, [reload, delay, loads])

  useEffect(() => {
    const onVisible = () => (document.hidden ? showLatest() : void reload())
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [reload, showLatest])

  const refresh = useCallback(async () => {
    try {
      await request('POST', '/api/refresh')
      refreshAsked.current = true
      await reload()
    } catch (err) {
      setError(errorText(err))
    }
  }, [reload])

  const act = useCallback((story: Story, action: StoryAction) => {
    if (action === 'open') {
      // The article opens either way, so a failure here is not worth a message.
      void sendAction('open', story.id).catch(() => {})
      return
    }
    const ids = [story.id, ...story.memberIds]
    const change: SaveChange = { story, saved: action === 'save' }
    if (action === 'hide') {
      setHidden((old) => new Set([...old, ...ids]))
      setMessage({ text: `Hidden: ${story.title}`, failure: false })
    } else {
      setSaveChanges((old) => withSaveChange(old, change))
    }
    actionCount.current++
    pendingActions.current++
    // One at a time, so a quick save and unsave reach the server in that order.
    queue.current = queue.current.then(async () => {
      try {
        for (const id of action === 'unsave' ? savedIdsFor(story, savedRef.current) : [story.id]) await sendAction(action, id)
      } catch (err) {
        if (action === 'hide') setHidden((old) => new Set([...old].filter((id) => !ids.includes(id))))
        else setSaveChanges((old) => old.filter((c) => c !== change))
        setMessage({ text: `${FAILED[action]}. ${errorText(err)}.`, failure: true })
      } finally {
        actionCount.current++
        pendingActions.current--
        if (pendingActions.current === 0) void reload()
      }
    })
  }, [reload])

  // Stories may be held back, but the refresh state is always the newest.
  const news = shown && latest ? withoutHidden({ ...latest, categories: shown.categories, top: shown.top }, hidden) : null

  return {
    news, latest, error, refresh, act, reload, showLatest, message,
    dismissMessage: useCallback(() => setMessage(null), []),
    saved: visibleSaved(saved, saveChanges),
    isSaved: (story: Story) => isSaved(story, saved, saveChanges),
  }
}

export interface SettingsView {
  settings: Settings
  sources: { id: string; name: string }[]
}

type SettingsPatch = (current: Settings) => Partial<Settings>

/**
 * Loads and changes settings. Changes return null, or the reason they were refused.
 * `latestNews` is the newest loaded news: when it changes the server works, so settings that never arrived are asked for again.
 */
export function useSettings(onChanged: () => void, latestNews: News | null) {
  const [confirmed, setConfirmed] = useState<SettingsView | null>(null)
  const [pending, setPending] = useState<SettingsPatch[]>([])
  const confirmedRef = useRef<SettingsView | null>(null)
  const missing = useRef(false) // the last load failed and there are no settings yet
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const update = useCallback((next: SettingsView) => {
    confirmedRef.current = next
    setConfirmed(next)
  }, [])

  const load = useCallback(() => {
    missing.current = false
    getJson<SettingsView>('/api/settings').then(update, () => { // the news request reports a stopped server
      missing.current = confirmedRef.current === null
    })
  }, [update])

  useEffect(load, [load])
  useEffect(() => { if (latestNews && missing.current) load() }, [latestNews, load])

  /** Saves a change. Switches show it at once; text entries appear when the server has accepted them. */
  const change = useCallback((patch: SettingsPatch, showAtOnce = false): Promise<string | null> => {
    if (showAtOnce) setPending((old) => [...old, patch])
    // One at a time: each change builds on the settings the one before it left.
    const result = queue.current.then(async () => {
      if (!confirmedRef.current) return NOT_RUNNING
      try {
        update(await (await request('PUT', '/api/settings', patch(confirmedRef.current.settings))).json() as SettingsView)
        onChanged()
        return null
      } catch (err) {
        return errorText(err)
      } finally {
        setPending((old) => old.filter((p) => p !== patch))
      }
    })
    queue.current = result
    return result
  }, [onChanged, update])

  const resetTaste = useCallback(async (): Promise<string | null> => {
    try {
      await request('POST', '/api/taste/reset')
      onChanged()
      return null
    } catch (err) {
      return errorText(err)
    }
  }, [onChanged])

  const view = confirmed && {
    ...confirmed, settings: pending.reduce<Settings>((now, patch) => ({ ...now, ...patch(now) }), confirmed.settings),
  }
  return { view, load, change, resetTaste }
}

export type ChangeSettings = ReturnType<typeof useSettings>['change']
