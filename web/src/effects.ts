export type Effects = 'full' | 'reduced'

const MIN_FPS = 30
const SLOW_SECONDS = 3

/** The user's own setting wins. Otherwise effects are reduced if Windows asks for it or the PC is too slow for them. */
export function chooseEffects({ setting, systemReduced, slow }: {
  setting: boolean | null
  systemReduced: boolean
  slow: boolean
}): Effects {
  return setting ?? (systemReduced || slow) ? 'reduced' : 'full'
}

/**
 * Judges whether animation runs too slowly. Call the result for each frame with the seconds since the one before.
 * It returns true once three whole seconds in a row had too few frames. The first second does not count.
 */
export function createSlowCheck(): (seconds: number) => boolean {
  let warmingUp = true
  let slowSeconds = 0
  let elapsed = 0
  let frames = 0
  return (seconds) => {
    elapsed += seconds
    frames++
    if (elapsed < 1) return false
    const tooFew = Math.round(frames / elapsed) < MIN_FPS // rounded, because frames never arrive exactly on time
    slowSeconds = tooFew && !warmingUp ? slowSeconds + 1 : 0
    warmingUp = false
    elapsed = 0
    frames = 0
    return slowSeconds >= SLOW_SECONDS
  }
}
