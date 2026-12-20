import type { Ref } from 'react'
import { updatedText } from '../logic.ts'

interface Props {
  lastRefreshAt: number | null
  loaded: boolean
  refreshing: boolean
  now: number
  /** Why the server cannot be used right now. */
  problem: string | null
  /** A quiet remark, such as which sources are unavailable. */
  note: string | null
  savedCount: number
  showingSaved: boolean
  savedButton: Ref<HTMLButtonElement>
  onRefresh: () => void
  onSaved: () => void
  onSettings: () => void
}

export function TopBar(props: Props) {
  const { refreshing } = props
  return (
    <header className="topbar">
      <h1>AI News</h1>
      <p className="updated">{props.loaded && updatedText(props.lastRefreshAt, props.now)}</p>
      {/* Part of the bar, so a remark that comes or goes does not move the stories */}
      <p role="status" className={props.problem ? 'note note-problem' : 'note'}>
        {props.problem ?? props.note}
      </p>
      {/* aria-disabled instead of disabled, so the button keeps keyboard focus while it works */}
      <button type="button" className="button" aria-disabled={refreshing} onClick={() => { if (!refreshing) props.onRefresh() }}>
        {refreshing ? 'Refreshing…' : 'Refresh'}
      </button>
      <button type="button" className="button" ref={props.savedButton} aria-pressed={props.showingSaved} onClick={props.onSaved}>
        Saved{props.savedCount > 0 && <span className="button-count"> {props.savedCount}</span>}
      </button>
      <button type="button" className="button" onClick={props.onSettings}>Settings</button>
    </header>
  )
}
