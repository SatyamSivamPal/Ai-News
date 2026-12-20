import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { ChangeSettings, SettingsView } from '../api.tsx'
import { EditableList } from './EditableList.tsx'
import { ResetTaste } from './ResetTaste.tsx'

interface Props {
  view: SettingsView | null
  change: ChangeSettings
  resetTaste: () => Promise<string | null>
  failedIds: string[]
  onClose: () => void
}

const EFFECTS: [label: string, value: boolean | null][] = [['Automatic, as set in Windows', null], ['On', true], ['Off', false]]

/** A modal panel. The browser makes the page behind it inert, closes it on Escape and returns focus. */
export function SettingsPanel({ view, change, resetTaste, failedIds, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal() }, [])

  /** Without this, Tab would leave the panel for the browser's own buttons. */
  function keepFocusInside(e: KeyboardEvent) {
    if (e.key !== 'Tab') return
    const buttons = [...dialog.current!.querySelectorAll('button')]
    const [from, to] = e.shiftKey ? [buttons[0], buttons.at(-1)] : [buttons.at(-1), buttons[0]]
    if (document.activeElement === from) { e.preventDefault(); to?.focus() }
  }
  const save = async (patch: Parameters<ChangeSettings>[0]) => setProblem(await change(patch, true))

  return (
    <dialog
      ref={dialog} className="settings" aria-labelledby="settings-title" onClose={onClose} onKeyDown={keepFocusInside}
      onClick={(e) => { if (e.target === dialog.current) dialog.current.close() }}
    >
      <div className="settings-body">
        <header>
          <h2 id="settings-title">Settings</h2>
          <button type="button" className="button" aria-label="Close settings" onClick={() => dialog.current?.close()}>Close</button>
        </header>
        <p role="status" className="problem">{problem}</p>
        {view
          ? <Sections view={view} save={save} change={change} failedIds={failedIds} />
          : <p>Settings cannot be loaded. Check that the dashboard is running, then open them again.</p>}
        <ResetTaste onReset={resetTaste} />
      </div>
    </dialog>
  )
}

interface SectionsProps {
  view: SettingsView
  save: (patch: Parameters<ChangeSettings>[0]) => void
  change: ChangeSettings
  failedIds: string[]
}

function Sections({ view: { settings, sources }, save, change, failedIds }: SectionsProps) {
  const list = (key: 'favourites' | 'blocked') => ({
    items: settings[key],
    onAdd: (text: string) => change((s) => ({ [key]: [...s[key], text] })),
    onRemove: (item: string) => change((s) => ({ [key]: s[key].filter((x) => x !== item) })),
  })
  const setSource = (id: string, on: boolean) => save((s) => ({
    disabledSources: on ? s.disabledSources.filter((x) => x !== id) : [...s.disabledSources, id],
  }))
  return (
    <>
      <EditableList title="Favourites" help="Stories that mention these rank higher." addLabel="Add a favourite" {...list('favourites')} />
      <EditableList title="Blocked words" help="Stories with these words never appear." addLabel="Add a blocked word" {...list('blocked')} />
      <fieldset className="setting">
        <legend>Reduced effects</legend>
        <p>Turns off glow and movement.</p>
        <div className="choices">
          {EFFECTS.map(([label, value]) => (
            <label key={label}>
              <input type="radio" name="reduced-effects" checked={settings.reducedEffects === value} onChange={() => save(() => ({ reducedEffects: value }))} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="setting">
        <legend>Sources</legend>
        <p>Stories from a source you turn off disappear at once.</p>
        <div className="sources">
          {sources.map(({ id, name }) => (
            <label key={id}>
              <input type="checkbox" checked={!settings.disabledSources.includes(id)} onChange={(e) => setSource(id, e.target.checked)} />
              <span>{name}{failedIds.includes(id) && <small> unavailable</small>}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </>
  )
}
