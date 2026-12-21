/** How many dots make up the globe. */
export const DOTS = 900

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
const POLE_SHARE = 0.1 // the part of the points at each pole that stories use last

/** Points spread evenly over the unit sphere, as x, y, z. They wind down from the north pole to the south pole. */
export function spherePoints(count: number): Float32Array {
  const points = new Float32Array(3 * count)
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * i + 1) / count
    const r = Math.sqrt(1 - y * y)
    points.set([r * Math.cos(i * GOLDEN_ANGLE), y, r * Math.sin(i * GOLDEN_ANGLE)], 3 * i)
  }
  return points
}

/** FNV-1a. */
function hash(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/**
 * The point for a story: always the same one, or the next free one if that is taken. At least one must be free.
 * The poles come last, because turning the globe hardly moves a dot there.
 */
export function storyPoint(storyId: string, taken: Set<number>, count: number): number {
  const skip = Math.floor(count * POLE_SHARE)
  const middle = count - 2 * skip
  const start = hash(storyId) % middle
  for (let i = 0; ; i++) {
    const point = (skip + (i < middle ? (start + i) % middle : i)) % count
    if (!taken.has(point) || i >= count) return point
  }
}

/** A point for each story. The order of the stories makes no difference. Stories beyond `count` get none. */
export function placeStories(storyIds: readonly string[], count: number): Map<string, number> {
  const taken = new Set<number>()
  const placed = new Map<string, number>()
  for (const id of storyIds.toSorted().slice(0, count)) {
    const point = storyPoint(id, taken, count)
    taken.add(point)
    placed.set(id, point)
  }
  return placed
}
