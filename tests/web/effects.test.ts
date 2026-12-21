import { describe, expect, it } from 'vitest'
import { chooseEffects, createSlowCheck } from '../../web/src/effects.ts'

describe('chooseEffects', () => {
  it.each([
    [true, false, false, 'reduced'], [true, true, true, 'reduced'],
    [false, false, false, 'full'], [false, true, false, 'full'], [false, false, true, 'full'],
    [null, false, false, 'full'], [null, true, false, 'reduced'], [null, false, true, 'reduced'],
  ] as const)('setting %s, system %s, slow %s gives %s', (setting, systemReduced, slow, effects) => {
    expect(chooseEffects({ setting, systemReduced, slow })).toBe(effects)
  })
})

describe('createSlowCheck', () => {
  /** Feeds frames for some seconds and returns when the check first said slow, or null. */
  function slowAfter(isSlow: (seconds: number) => boolean, fps: number, seconds: number): number | null {
    for (let i = 1; i <= Math.round(seconds * fps); i++) if (isSlow(1 / fps)) return i / fps
    return null
  }

  it('says slow after 3 seconds under 30 frames a second, not counting the first second', () => {
    expect(slowAfter(createSlowCheck(), 20, 10)).toBeCloseTo(4, 0)
    expect(slowAfter(createSlowCheck(), 2, 10)).toBeCloseTo(4, 0)
  })

  it.each([30, 60, 144])('accepts %d frames a second', (fps) => expect(slowAfter(createSlowCheck(), fps, 20)).toBeNull())

  it('forgives a slow start and short dips', () => {
    const isSlow = createSlowCheck()
    expect(slowAfter(isSlow, 5, 1)).toBeNull()
    for (let i = 0; i < 5; i++) {
      expect(slowAfter(isSlow, 60, 1.5)).toBeNull()
      expect(slowAfter(isSlow, 15, 1.5)).toBeNull()
    }
  })

  it('does not take one long pause for slowness', () => {
    const isSlow = createSlowCheck()
    expect(slowAfter(isSlow, 60, 2)).toBeNull()
    expect(isSlow(30)).toBe(false)
    expect(slowAfter(isSlow, 60, 5)).toBeNull()
  })
})
