const CRUISE = (2 * Math.PI) / 48 // radians a second: a full turn takes 48 seconds
const MAX_TILT = 0.4
/** How firmly the globe is pulled, per second. Higher is faster. */
const TO_STORY = 12 // half a turn is done within 600 ms
const TO_REST = 3

/** How the globe is held: turned about the vertical axis, then tilted towards the viewer. In radians. */
export interface Goal { angle: number; tilt: number }
export interface Pose extends Goal { angleSpeed: number; tiltSpeed: number }

export const STILL: Pose = { angle: 0, tilt: 0, angleSpeed: 0, tiltSpeed: 0 }

/** The pose that brings a point on the unit sphere to the front. Points far up or down stay off centre. */
export function facing(x: number, y: number, z: number): Goal {
  const tilt = Math.atan2(y, Math.hypot(x, z))
  return { angle: Math.atan2(-x, z), tilt: Math.max(-MAX_TILT, Math.min(MAX_TILT, tilt)) }
}

/**
 * Moves towards a goal without overshooting, starting from the current speed, so a new goal never causes a jerk.
 * This is the exact solution of a critically damped spring, so the result does not depend on the frame rate.
 */
function spring(distance: number, speed: number, pull: number, seconds: number): [distance: number, speed: number] {
  const push = (speed + pull * distance) * seconds
  const left = Math.exp(-pull * seconds)
  return [(distance + push) * left, (speed - pull * push) * left]
}

/** The pose a moment later: on the way to the goal by the shortest way, or back to slow turning without one. */
export function advance(pose: Pose, goal: Goal | null, seconds: number): Pose {
  if (!goal) {
    const [tilt, tiltSpeed] = spring(pose.tilt, pose.tiltSpeed, TO_REST, seconds)
    const angleSpeed = CRUISE + (pose.angleSpeed - CRUISE) * Math.exp(-TO_REST * seconds)
    return { angle: pose.angle + angleSpeed * seconds, tilt, angleSpeed, tiltSpeed }
  }
  const away = pose.angle - goal.angle
  const shortest = away - 2 * Math.PI * Math.round(away / (2 * Math.PI))
  const [angleLeft, angleSpeed] = spring(shortest, pose.angleSpeed, TO_STORY, seconds)
  const [tiltLeft, tiltSpeed] = spring(pose.tilt - goal.tilt, pose.tiltSpeed, TO_STORY, seconds)
  return { angle: pose.angle - shortest + angleLeft, tilt: goal.tilt + tiltLeft, angleSpeed, tiltSpeed }
}
