import { useEffect } from 'react'
import type { Message } from '../api.tsx'

const VISIBLE_MS = 7000

/** A short message. Failures are visible; the rest is only read out by screen readers. */
export function Toast({ message, onDone }: { message: Message | null; onDone: () => void }) {
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(onDone, VISIBLE_MS)
    return () => clearTimeout(timer)
  }, [message, onDone])
  return (
    <div role="status" className={message?.failure ? 'toast' : 'visually-hidden'}>{message?.text}</div>
  )
}
