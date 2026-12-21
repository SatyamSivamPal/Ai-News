import { useEffect, useRef } from 'react'
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Group, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer,
} from 'three'
import { createSlowCheck } from '../effects.ts'
import type { Effects } from '../effects.ts'
import { advance, facing, STILL } from './motion.ts'
import type { Pose } from './motion.ts'
import { DOTS, placeStories, spherePoints } from './points.ts'

interface Props {
  storyIds: readonly string[]
  activeStoryId: string | null
  effects: Effects
  /** Called once if this PC draws too slowly for a moving globe. */
  onSlow: () => void
  /** Called once if the globe cannot be drawn any more. */
  onFail: () => void
}

const QUIET = [0x9b / 255, 0xa9 / 255, 0xbf / 255]
const BRIGHT = [0x9c / 255, 0xc4 / 255, 0xff / 255]
const VIEW = 1.09 // half the visible width, in globe radii: the globe fills 92% of the canvas
const MAX_PIXEL_RATIO = 1.5
const RESTORE_WAIT_MS = 3000
const MAX_FRAME_SECONDS = 0.1

/** Round dots that fade towards the back of the globe. `aSize` scales a dot; 0 leaves it out. */
const vertexShader = `
  attribute float aSize;
  uniform float uSize;
  uniform float uBack;
  varying float vAlpha;
  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    float front = (normalize(normalMatrix * position).z + 1.0) * 0.5; // 1 facing the viewer, 0 at the back
    vAlpha = mix(uBack, 1.0, front * front) * step(0.001, aSize);
    gl_PointSize = uSize * aSize * (0.6 + 0.6 * front);
    gl_Position = projectionMatrix * view;
  }`
const fragmentShader = `
  uniform vec3 uColor;
  uniform float uAlpha;
  varying float vAlpha;
  void main() {
    float edge = length(gl_PointCoord - 0.5);
    float alpha = uAlpha * vAlpha * (1.0 - smoothstep(0.38, 0.5, edge));
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(uColor, alpha);
  }`

function dots(positions: Float32Array, sizes: Float32Array, color: number[], alpha: number, back: number) {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setAttribute('aSize', new BufferAttribute(sizes, 1))
  const material = new ShaderMaterial({
    vertexShader, fragmentShader, transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uColor: { value: color }, uAlpha: { value: alpha }, uBack: { value: back }, uSize: { value: 1 } },
  })
  return new Points(geometry, material)
}

/** The slowly turning globe of dots. Each bright dot is a story; the active one comes to the front. */
export default function Globe({ storyIds, activeStoryId, effects, onSlow, onFail }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const latest = useRef({ storyIds, activeStoryId, effects, onSlow, onFail })
  latest.current = { storyIds, activeStoryId, effects, onSlow, onFail }
  /** Draws a frame, or keeps drawing while effects are full. Set by the effect below. */
  const wake = useRef<() => void>(() => {})

  useEffect(() => {
    const canvas = canvasRef.current!
    const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'low-power' })
    renderer.setClearColor(0x000000, 0)
    const scene = new Scene()
    const camera = new OrthographicCamera(-VIEW, VIEW, VIEW, -VIEW, 0.1, 10)
    camera.position.z = 3
    const globe = new Group()
    scene.add(globe)

    const points = spherePoints(DOTS)
    const quietSizes = new Float32Array(DOTS).fill(1)
    const quiet = dots(points, quietSizes, QUIET, 0.9, 0.12)
    const storySizes = new Float32Array(DOTS)
    const stories = dots(points, storySizes, BRIGHT, 1, 0.35)
    globe.add(quiet, stories)

    let pose: Pose = { ...STILL }
    let placed = new Map<string, number>()
    let shownKey = ''
    let frame = 0
    let last = 0
    let slowCheck = createSlowCheck()
    let slow = false
    let lostTimer = 0
    let lost = false

    const setPixels = () => {
      const width = canvas.clientWidth
      if (!width) return
      const ratio = Math.min(devicePixelRatio || 1, MAX_PIXEL_RATIO)
      renderer.setPixelRatio(ratio)
      renderer.setSize(width, width, false)
      // Diameters, matching the chosen mockup: quiet dots about 2.8px and story dots about 12px on a 460px globe
      quiet.material.uniforms.uSize.value = Math.max(2, width / 165) * ratio
      stories.material.uniforms.uSize.value = Math.max(7, width / 38) * ratio
    }

    /** Matches the bright dots to the stories on screen. */
    const placeDots = () => {
      const { storyIds, activeStoryId } = latest.current
      const key = storyIds.join() + '|' + (activeStoryId ?? '')
      if (key === shownKey) return
      shownKey = key
      placed = placeStories(storyIds, DOTS)
      storySizes.fill(0)
      quietSizes.fill(1)
      for (const [id, point] of placed) {
        storySizes[point] = id === activeStoryId ? 1.6 : 1
        quietSizes[point] = 0
      }
      stories.geometry.attributes.aSize!.needsUpdate = true
      quiet.geometry.attributes.aSize!.needsUpdate = true
      canvas.dataset.dots = String(placed.size)
    }

    const goal = () => {
      const point = latest.current.activeStoryId === null ? undefined : placed.get(latest.current.activeStoryId)
      if (point === undefined) return null
      return facing(points[3 * point]!, points[3 * point + 1]!, points[3 * point + 2]!)
    }

    const draw = () => {
      globe.rotation.set(pose.tilt, pose.angle, 0, 'XYZ')
      canvas.dataset.turn = (pose.angle * 180 / Math.PI).toFixed(2)
      renderer.render(scene, camera)
    }

    const moving = () => latest.current.effects === 'full' && !document.hidden && !renderer.getContext().isContextLost()

    const tick = (time: number) => {
      frame = 0
      const seconds = last ? Math.min((time - last) / 1000, MAX_FRAME_SECONDS) : 0
      last = time
      placeDots()
      pose = advance(pose, goal(), seconds)
      draw()
      if (seconds > 0 && !slow && slowCheck(seconds)) {
        slow = true
        latest.current.onSlow()
      }
      if (moving()) frame = requestAnimationFrame(tick)
    }

    wake.current = () => {
      if (renderer.getContext().isContextLost()) return
      if (moving()) {
        if (!frame) { last = 0; slowCheck = createSlowCheck(); frame = requestAnimationFrame(tick) }
        return
      }
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      placeDots()
      draw() // still: the active dot only grows and brightens
    }

    /**
     * Gives up on a lost context only after the tab has been visible a while without it getting it back:
     * a PC waking from sleep often resets the graphics card while the tab is in the background.
     */
    const waitForRestore = () => {
      clearTimeout(lostTimer)
      if (lost && !document.hidden) lostTimer = window.setTimeout(() => latest.current.onFail(), RESTORE_WAIT_MS)
    }
    const onVisibility = () => (lost ? waitForRestore() : wake.current())
    const onLost = (event: Event) => {
      event.preventDefault()
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      lost = true
      waitForRestore()
    }
    const onRestored = () => {
      lost = false
      clearTimeout(lostTimer)
      shownKey = ''
      setPixels()
      wake.current()
    }
    const resize = new ResizeObserver(() => { setPixels(); wake.current() })

    canvas.addEventListener('webglcontextlost', onLost)
    canvas.addEventListener('webglcontextrestored', onRestored)
    document.addEventListener('visibilitychange', onVisibility)
    resize.observe(canvas)
    setPixels()
    wake.current()

    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(lostTimer)
      resize.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      quiet.geometry.dispose()
      quiet.material.dispose()
      stories.geometry.dispose()
      stories.material.dispose()
      renderer.dispose()
      renderer.forceContextLoss() // frees the context now, not at garbage collection
      wake.current = () => {}
    }
  }, [])

  // A new topic, active story or effects setting: draw it, or start or stop moving.
  useEffect(() => wake.current(), [storyIds, activeStoryId, effects])

  return <canvas ref={canvasRef} className="globe" />
}
