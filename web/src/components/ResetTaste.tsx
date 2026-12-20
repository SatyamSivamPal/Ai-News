import { useEffect, useRef, useState } from 'react'

type Step = 'ready' | 'asking' | 'finished'

/** Clears what the dashboard learned, after a question inside the page. */
export function ResetTaste({ onReset }: { onReset: () => Promise<string | null> }) {
  const [step, setStep] = useState<Step>('ready')
  const [result, setResult] = useState('')
  const keep = useRef<HTMLButtonElement>(null)
  const reset = useRef<HTMLButtonElement>(null)

  // The pressed button is replaced at each step, so focus moves to its successor.
  useEffect(() => {
    if (step === 'asking') keep.current?.focus()
    if (step === 'finished') reset.current?.focus()
  }, [step])

  async function confirm() {
    const refused = await onReset()
    setResult(refused ?? 'Taste was reset')
    setStep('finished')
  }

  return (
    <section className="setting" aria-labelledby="taste-title">
      <h3 id="taste-title">Taste</h3>
      <p>The order of stories follows what you save, hide and open. Resetting forgets that. Saved and hidden stories stay as they are.</p>
      {step === 'asking'
        ? (
          <div className="confirm">
            <p>Forget everything learned so far?</p>
            <button type="button" className="button button-strong" onClick={() => void confirm()}>Yes, reset taste</button>
            <button type="button" className="button" ref={keep} onClick={() => { setResult(''); setStep('finished') }}>Keep it</button>
          </div>
        )
        : <button type="button" className="button" ref={reset} onClick={() => setStep('asking')}>Reset taste</button>}
      <p role="status" className="result">{step === 'finished' && result}</p>
    </section>
  )
}
