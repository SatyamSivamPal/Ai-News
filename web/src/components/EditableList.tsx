import { useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'

interface Props {
  title: string
  help: string
  addLabel: string
  items: string[]
  /** Both resolve to null, or to the reason the change was refused. */
  onAdd: (text: string) => Promise<string | null>
  onRemove: (item: string) => Promise<string | null>
}

/** A list of words that can be added and removed. */
export function EditableList({ title, help, addLabel, items, onAdd, onRemove }: Props) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  async function add(e: FormEvent) {
    e.preventDefault()
    const refused = await onAdd(text)
    setProblem(refused)
    if (refused === null) setText('')
  }
  async function remove(item: string) {
    input.current?.focus() // the pressed button is about to disappear
    setProblem(await onRemove(item))
  }

  return (
    <section className="setting" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>{title}</h3>
      <p>{help}</p>
      <ul className="words">
        {items.map((item) => (
          <li key={item}>
            {item}
            <button type="button" aria-label={`Remove ${item}`} onClick={() => void remove(item)}>
              <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7m0-7l-7 7" /></svg>
            </button>
          </li>
        ))}
      </ul>
      <form className="add" onSubmit={(e) => void add(e)}>
        <label htmlFor={`${id}-input`}>{addLabel}</label>
        <input
          id={`${id}-input`} ref={input} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off"
          aria-invalid={problem !== null} aria-describedby={`${id}-problem`}
        />
        <button type="submit" className="button">Add</button>
      </form>
      <p id={`${id}-problem`} role="status" className="problem">{problem}</p>
    </section>
  )
}
