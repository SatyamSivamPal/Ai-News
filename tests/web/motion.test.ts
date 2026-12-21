import { describe, expect, it } from 'vitest'
import { advance, facing, STILL } from '../../web/src/globe/motion.ts'
import type { Pose } from '../../web/src/globe/motion.ts'

const TURN = 2 * Math.PI

/** The angle between two directions, at most half a turn. */
const apart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))

function run(pose: Pose, goal: Parameters<typeof advance>[1], seconds: number, fps = 60): Pose {
  for (let i = 0; i < Math.round(seconds * fps); i++) pose = advance(pose, goal, 1 / fps)
  return pose
}

/** Where a point ends up on screen: x to the right, y up, z towards the viewer. */
function shown([x, y, z]: readonly [number, number, number], { angle, tilt }: { angle: number; tilt: number }) {
  const turnedZ = z * Math.cos(angle) - x * Math.sin(angle)
  return {
    x: x * Math.cos(angle) + z * Math.sin(angle),
    y: y * Math.cos(tilt) - turnedZ * Math.sin(tilt),
    z: y * Math.sin(tilt) + turnedZ * Math.cos(tilt),
  }
}

describe('facing', () => {
  it.each([[1, 0, 0], [-1, 0, 0], [0, 0, -1], [0.6, 0, -0.8], [-0.48, 0.6, 0.64], [0.36, -0.8, -0.48]] as const)(
    'brings the point %d, %d, %d to the front', (x, y, z) => {
      const point = [x, y, z] as const
      const pose = facing(x, y, z)
      expect(shown(point, pose).x).toBeCloseTo(0)
      expect(shown(point, pose).z).toBeGreaterThan(0.85)
      expect(Math.abs(pose.tilt)).toBeLessThanOrEqual(0.4)
    })
})

describe('turning', () => {
  it('takes about 48 seconds for a full turn', () => {
    const start = run(STILL, null, 5)
    expect(run(start, null, 48).angle - start.angle).toBeCloseTo(TURN, 1)
  })

  it.each([20, 30, 60, 144])('brings a dot from the far side to the front within 600 ms at %d frames a second', (fps) => {
    const pose = run(run(STILL, null, 5), { angle: 4, tilt: -0.3 }, 0.6, fps)
    expect(apart(pose.angle, 4)).toBeLessThan(0.05)
    expect(Math.abs(pose.tilt + 0.3)).toBeLessThan(0.05)
  })

  it('takes the shortest way, also across a full turn', () => {
    const before = { ...STILL, angle: 3 * TURN + 0.2 }
    const after = run(before, { angle: -0.2, tilt: 0 }, 1)
    expect(after.angle).toBeCloseTo(3 * TURN - 0.2, 2)
  })

  it('never changes speed abruptly while the goal jumps about, and resumes from where it is', () => {
    const goals = [{ angle: 2, tilt: 0.3 }, { angle: -1, tilt: -0.4 }, null, { angle: 3, tilt: 0 }, null]
    let pose = run(STILL, null, 3, 240)
    for (const goal of goals) {
      for (let i = 0; i < 24; i++) {
        const next = advance(pose, goal, 1 / 240)
        expect(Math.abs(next.angleSpeed - pose.angleSpeed)).toBeLessThan(3)
        expect(Math.abs(next.angle - pose.angle)).toBeLessThan(0.1)
        pose = next
      }
    }
    const settled = run(pose, null, 5)
    expect(settled.angleSpeed).toBeCloseTo(TURN / 48, 3)
    expect(settled.tilt).toBeCloseTo(0, 2)
  })
})
