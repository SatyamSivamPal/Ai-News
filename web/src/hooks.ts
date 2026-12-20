import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

const TICK_MS = 30_000
const IDLE_MS = 60_000
const INPUT_EVENTS = ['pointermove', 'pointerdown', 'wheel', 'keydown'] as const

/** The current time, updated often enough for "3 min ago". */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(timer)
  }, [])
  return now
}

/**
 * Tells whether someone is using the list: the pointer is over it or keyboard focus is in it.
 * A minute without any input, or a page that is not visible, counts as not in use, so a parked pointer cannot keep old news on screen.
 */
export function useListInUse() {
  const listRef = useRef<HTMLDivElement>(null)
  const lastInput = useRef(0)
  useEffect(() => {
    const onInput = () => { lastInput.current = Date.now() }
    for (const type of INPUT_EVENTS) document.addEventListener(type, onInput, { passive: true })
    return () => { for (const type of INPUT_EVENTS) document.removeEventListener(type, onInput) }
  }, [])
  const listInUse = useCallback(() => {
    const list = listRef.current
    if (!list || document.hidden || Date.now() - lastInput.current > IDLE_MS) return false
    return list.matches(':hover') || list.querySelector(':focus-visible') !== null
  }, [])
  return { listRef, listInUse }
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)')

function subscribeReducedMotion(onChange: () => void): () => void {
  const query = reducedMotion()
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** The user's own choice, or what Windows asks for. Reduced until the settings are known. */
export function useReducedEffects(choice: boolean | null | undefined): boolean {
  const system = useSyncExternalStore(subscribeReducedMotion, () => reducedMotion().matches)
  const reduced = choice === undefined ? true : choice ?? system
  useEffect(() => { document.documentElement.dataset.effects = reduced ? 'reduced' : 'full' }, [reduced])
  return reduced
}
