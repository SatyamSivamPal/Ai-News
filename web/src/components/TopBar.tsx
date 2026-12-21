import type { Ref } from 'react'
import { updatedText } from '../logic.ts'

interface Props {
  lastRefreshAt: number | null
  loaded: boolean
  refreshing: boolean
  now: number
  /** Why the server cannot be used right now. */
  problem: string | null
  showingSaved: boolean
  savedButton: Ref<HTMLButtonElement>
  onRefresh: () => void
  onSaved: () => void
  onSettings: () => void
}

export function TopBar(props: Props) {
  const { refreshing } = props
  return (
    <header>
      <h1>AI News</h1>
      {/* A problem takes the place of the time, so the stories below do not move */}
      <div className="status">
        {!props.problem && props.loaded && <p>{updatedText(props.lastRefreshAt, props.now)}</p>}
        <p role="status" className="problem">{props.problem}</p>
      </div>
      {/* aria-disabled instead of disabled, so the button keeps keyboard focus while it works */}
      <button type="button" aria-disabled={refreshing} onClick={() => { if (!refreshing) props.onRefresh() }}>
        {refreshing ? 'Refreshing…' : 'Refresh'}
      </button>
      <button type="button" ref={props.savedButton} aria-pressed={props.showingSaved} onClick={props.onSaved}>Saved</button>
      <button type="button" onClick={props.onSettings}>Settings</button>
    </header>
  )
}
