import { describe, expect, it } from 'vitest'
import { placeStories, spherePoints, storyPoint } from '../../web/src/globe/points.ts'

const COUNT = 900
const id = (n: number) => n.toString(16).padStart(16, '0')
const ids = (n: number) => Array.from({ length: n }, (_, i) => id(i * 7919))

describe('spherePoints', () => {
  const points = spherePoints(COUNT)
  const at = (i: number) => [points[3 * i]!, points[3 * i + 1]!, points[3 * i + 2]!] as const
  const distance = (a: number, b: number) => Math.hypot(...at(a).map((v, axis) => v - at(b)[axis]!))

  it('puts every point on the unit sphere', () => {
    expect(points).toHaveLength(3 * COUNT)
    for (let i = 0; i < COUNT; i++) expect(Math.hypot(...at(i))).toBeCloseTo(1, 5)
  })

  it('spreads them evenly', () => {
    const nearest = Array.from({ length: COUNT }, (_, i) =>
      Math.min(...Array.from({ length: COUNT }, (_, j) => (i === j ? Infinity : distance(i, j)))))
    expect(Math.max(...nearest) / Math.min(...nearest)).toBeLessThan(1.5)
    for (const axis of [0, 1, 2]) {
      const sum = Array.from({ length: COUNT }, (_, i) => at(i)[axis]!).reduce((a, b) => a + b)
      expect(Math.abs(sum / COUNT)).toBeLessThan(0.01)
    }
  })
})

describe('story dots', () => {
  it('gives a story the same point every time', () => {
    for (const story of ids(50)) expect(storyPoint(story, new Set(), COUNT)).toBe(storyPoint(story, new Set(), COUNT))
    expect(new Set(ids(50).map((story) => storyPoint(story, new Set(), COUNT))).size).toBeGreaterThan(40)
  })

  it('moves on to a free point when the first choice is taken', () => {
    const first = storyPoint('a', new Set(), COUNT)
    const second = storyPoint('a', new Set([first]), COUNT)
    expect(second).not.toBe(first)
    expect(second).toBe(storyPoint('a', new Set([first]), COUNT))
  })

  it('never shares a point, even when the globe is full', () => {
    const placed = placeStories(ids(COUNT), COUNT)
    expect(new Set(placed.values()).size).toBe(COUNT)
    for (const point of placed.values()) expect(point >= 0 && point < COUNT && Number.isInteger(point)).toBe(true)
  })

  it('leaves out stories for which there is no room', () => {
    expect(placeStories(ids(COUNT + 5), COUNT).size).toBe(COUNT)
  })

  it('keeps a small set of stories away from the poles, where turning would not show them', () => {
    for (const point of placeStories(ids(100), COUNT).values()) {
      expect(Math.abs(spherePoints(COUNT)[3 * point + 1]!)).toBeLessThanOrEqual(0.8)
    }
  })

  it('does not depend on the order of the stories', () => {
    const stories = ids(200)
    const placed = placeStories(stories, COUNT)
    const reversed = placeStories(stories.toReversed(), COUNT)
    for (const story of stories) expect(reversed.get(story)).toBe(placed.get(story))
  })
})
