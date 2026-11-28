/**
 * @file        InspectView.tsx
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @brief       Look closer: an exhibit on its own, the way a game's inspect screen shows an item.
 *              It stands in the middle of the view over a soft shadow, with its video, picture or
 *              fact card floating on the right. Drag (or the arrow keys) turns it, scroll (or + and -) brings it closer,
 *              and the View bar turns it to Angled, Front, Side, Back or Top. It can be tipped to
 *              look down on its top, and a little under it, but never turned upside down.
 *              In Tour spots the spot bar at the top goes on to the next exhibit without leaving.
 *              Back (or Esc) returns to the room, which is left exactly as it was.
 *
 *              It draws in its own small 3D view. The exhibit is a copy of the one in the room
 *              (Viewport's inspectCopyOf): it shares that one's model, so nothing loads again.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { Box, ChevronLeft, ChevronRight, Diamond, RectangleVertical, Square, SquareDot } from 'lucide-react'
import type { CardMedia } from '../project/model'
import MediaView from './MediaView'
import { markInspectOpen } from './inspectState'

// ---- settings ----
/** How far the camera starts from the exhibit, in exhibit sizes (its bounding sphere's radius). */
const START_DISTANCE = 2.6
/** How close and how far scrolling can go, in the same units. */
const NEAREST = 1.3
const FURTHEST = 4.2
/** The camera looks down on the exhibit this much (radians), so its shadow on the floor shows. */
const CAMERA_TILT = 0.2
/** How far a drag across the whole view turns the exhibit (radians). */
const TURN_PER_VIEW = Math.PI * 2
/** How far it can be tipped: right over to look down on its top, and only a little under it. */
const TIP_UP = Math.PI / 2
const TIP_DOWN = -0.35
/** How much a turn keeps going after the drag is let go (0 = stops at once, near 1 = spins long). */
const SPIN_KEEP = 0.9
/** How quickly a View button turns it (share of the way each frame). */
const VIEW_EASE = 0.16

/** The View bar's turns: how far round (yaw) and how far tipped toward the viewer (tip). */
const VIEWS = {
  angled: { label: 'Angled', yaw: -0.6, tip: 0.32, Icon: Box },
  front: { label: 'Front', yaw: 0, tip: 0, Icon: Square },
  side: { label: 'Side', yaw: -Math.PI / 2, tip: 0, Icon: RectangleVertical },
  back: { label: 'Back', yaw: Math.PI, tip: 0, Icon: SquareDot },
  top: { label: 'Top', yaw: 0, tip: TIP_UP, Icon: Diamond },
} as const
type ViewName = keyof typeof VIEWS

/** What is shown beside the exhibit: its video, picture or fact card. */
export type InspectInfo = { kind: 'video' | 'picture' | 'card'; title?: string; media?: CardMedia; text?: string }

type InspectViewProps = {
  /** The exhibit to show: a copy, which this view may move and turn freely. */
  thing: THREE.Object3D
  name: string
  info?: InspectInfo
  /** Tour spots: the spot bar at the top (where it is in the tour, and on to the one before or after). */
  nav?: { label: string; onPrev?: () => void; onNext?: () => void }
  /** The back button's words ("Back to tour" in Tour spots, else "Back"). */
  backLabel?: string
  /** Play's sound controls (Sound on/off and the volume slider), shown top right so the video's and music's volume can be set here too. */
  sound?: ReactNode
  onClose: () => void
}

// the shortest way round from one angle to another
const turnBetween = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from))

// a soft round shadow, drawn once
const shadowTexture = () => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  const fade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  fade.addColorStop(0, 'rgba(40, 32, 80, 0.35)')
  fade.addColorStop(1, 'rgba(40, 32, 80, 0)')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(canvas)
}

export default function InspectView({ thing, name, info, nav, backLabel = 'Back', sound, onClose }: InspectViewProps) {
  const mountRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose }, [onClose])
  // the View button that's on (none once it has been dragged), and how the 3D view is told to turn
  const [view, setView] = useState<ViewName | null>('angled')
  const turnToRef = useRef<(name: ViewName) => void>(() => {})

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a80b0, 2.4))
    const key = new THREE.DirectionalLight(0xffffff, 2.2)
    key.position.set(3, 5, 4)
    scene.add(key)
    const fill = new THREE.DirectionalLight(0xdcd6ff, 0.9)
    fill.position.set(-4, 2, -3)
    scene.add(fill)

    // the exhibit, facing its own front (not turned the way it stands in the room), centred on a
    // pivot that the drag turns
    const pivot = new THREE.Group()
    const model = thing.clone(true) // this view's own, to move freely (it still shares the model's geometry)
    model.position.set(0, 0, 0)
    model.rotation.set(0, 0, 0)
    // every part shown and on the normal layer: Tour spots hides the exhibits it isn't at by moving
    // them to another layer (exhibitSpotlight.ts), and the copy can be taken before it brings one back.
    // A Dramatic room's spotlight on the exhibit (roomLighting.ts) stays behind: this view has its own lights
    model.traverse((part) => {
      part.visible = !(part as THREE.Light).isLight
      part.layers.set(0)
    })
    model.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(model)
    const centre = box.getCenter(new THREE.Vector3())
    const radius = Math.max(0.1, box.getBoundingSphere(new THREE.Sphere()).radius)
    model.position.sub(centre)
    pivot.add(model)
    scene.add(pivot)

    // its shadow on the floor, below however it's turned
    const texture = shadowTexture()
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }))
    shadow.rotation.x = -Math.PI / 2
    shadow.position.y = -radius * 1.02
    shadow.scale.set(radius * 1.15, radius * 0.75, 1)
    scene.add(shadow)

    const camera = new THREE.PerspectiveCamera(32, 1, radius * 0.05, radius * 20)
    let distance = START_DISTANCE
    let yaw: number = VIEWS.angled.yaw
    let tip: number = VIEWS.angled.tip
    let spin = 0 // left over from a drag, slowing down
    let target: { yaw: number; tip: number } | null = null // a View button's turn, being eased to
    turnToRef.current = (name) => {
      target = { yaw: VIEWS[name].yaw, tip: VIEWS[name].tip }
      spin = 0
    }

    const resize = () => {
      const { clientWidth: width, clientHeight: height } = mount
      renderer.setSize(width, height)
      camera.aspect = width / Math.max(1, height)
      camera.updateProjectionMatrix()
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(mount)

    let frame = 0
    const draw = () => {
      frame = requestAnimationFrame(draw)
      if (target) {
        yaw += turnBetween(yaw, target.yaw) * VIEW_EASE
        tip += (target.tip - tip) * VIEW_EASE
        if (Math.abs(turnBetween(yaw, target.yaw)) < 0.001 && Math.abs(target.tip - tip) < 0.001) target = null
      } else if (Math.abs(spin) > 0.0001) {
        yaw += spin
        spin *= SPIN_KEEP
      }
      pivot.rotation.set(tip, yaw, 0, 'XYZ')
      const away = distance * radius
      camera.position.set(0, Math.sin(CAMERA_TILT) * away, Math.cos(CAMERA_TILT) * away)
      camera.lookAt(0, 0, 0)
      renderer.render(scene, camera)
    }
    draw()

    const tipBy = (amount: number) => { tip = THREE.MathUtils.clamp(tip + amount, TIP_DOWN, TIP_UP) }
    const handTurned = () => { target = null; setView(null) }

    // DRAG to turn: sideways spins it round, up and down tips it toward or away
    let dragging: { x: number; y: number } | null = null
    const onDown = (event: PointerEvent) => {
      dragging = { x: event.clientX, y: event.clientY }
      spin = 0
      renderer.domElement.setPointerCapture(event.pointerId)
    }
    const onMove = (event: PointerEvent) => {
      if (!dragging) return
      const width = Math.max(1, mount.clientWidth)
      const dx = ((event.clientX - dragging.x) / width) * TURN_PER_VIEW
      const dy = ((event.clientY - dragging.y) / width) * TURN_PER_VIEW
      if (dx !== 0 || dy !== 0) handTurned()
      yaw += dx
      tipBy(dy)
      spin = dx
      dragging = { x: event.clientX, y: event.clientY }
    }
    const onUp = () => { dragging = null }
    // SCROLL to bring it closer or further
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      distance = THREE.MathUtils.clamp(distance * Math.exp(event.deltaY * 0.0012), NEAREST, FURTHEST)
    }
    const reset = () => { distance = START_DISTANCE; turnToRef.current('angled'); setView('angled') }
    const canvas = renderer.domElement
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.addEventListener('dblclick', reset)

    // KEYS: taken before the Play view's own (Esc there leaves Play; an info card's closes it)
    const onKey = (event: KeyboardEvent) => {
      const step = 0.2
      if (event.key === 'Escape' || event.key === 'Backspace') onCloseRef.current()
      else if (event.key === 'ArrowLeft') { handTurned(); yaw -= step; spin = 0 }
      else if (event.key === 'ArrowRight') { handTurned(); yaw += step; spin = 0 }
      else if (event.key === 'ArrowUp') { handTurned(); tipBy(-step) }
      else if (event.key === 'ArrowDown') { handTurned(); tipBy(step) }
      else if (event.key === '+' || event.key === '=') distance = THREE.MathUtils.clamp(distance / 1.15, NEAREST, FURTHEST)
      else if (event.key === '-') distance = THREE.MathUtils.clamp(distance * 1.15, NEAREST, FURTHEST)
      else if (event.key === 'r' || event.key === 'R') reset()
      else return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKey, true)
    // an info card underneath leaves Esc to this while it's open (TextPanelHost)
    const markClosed = markInspectOpen()
    closeRef.current?.focus()

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('keydown', onKey, true)
      markClosed()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('dblclick', reset)
      turnToRef.current = () => {}
      pivot.remove(model)
      shadow.geometry.dispose()
      ;(shadow.material as THREE.Material).dispose()
      texture.dispose()
      // the copy shares the room's geometry and materials, so only this view's own GPU copies go
      renderer.dispose()
      renderer.forceContextLoss()
      mount.removeChild(canvas)
    }
  }, [thing])

  const pickView = (name: ViewName) => {
    setView(name)
    turnToRef.current(name)
  }

  return (
    <div className="inspect-view" role="dialog" aria-modal="true" aria-label={`Look closer: ${name}`}>
      <div className="inspect-back-row">
        <button type="button" ref={closeRef} className="inspect-back" onClick={onClose}>
          <ChevronLeft size={18} strokeWidth={2.6} aria-hidden="true" /> {backLabel}
        </button>
        <span className="inspect-esc">or press <kbd>Esc</kbd></span>
      </div>
      {/* styled as Play's banner (play-banner), so the controls look the same */}
      {sound && <div className="play-banner inspect-sound">{sound}</div>}

      {nav ? (
        <div className="inspect-nav">
          <button type="button" className="inspect-nav-prev" onClick={nav.onPrev} disabled={!nav.onPrev} aria-label="Previous spot">
            <ChevronLeft size={20} />
          </button>
          <div className="inspect-nav-spot">
            <span>{nav.label}</span>
            <strong>{name}</strong>
          </div>
          <button type="button" className="inspect-nav-next" onClick={nav.onNext} disabled={!nav.onNext} aria-label="Next spot">
            <ChevronRight size={20} />
          </button>
        </div>
      ) : (
        <div className="inspect-nav inspect-nav-name"><strong>{name}</strong></div>
      )}

      <div className="inspect-main">
        <div className="inspect-stage" ref={mountRef} />
        {info && (
          <aside className="inspect-info">
            <span className="inspect-info-kind">{info.kind === 'video' ? 'Video' : info.kind === 'picture' ? 'Picture' : 'Fact card'}</span>
            {info.title && <h2>{info.title}</h2>}
            {info.media && <MediaView key={info.media.assetId} media={info.media} />}
            {info.text && <p>{info.text}</p>}
          </aside>
        )}
      </div>

      <div className="inspect-views" role="toolbar" aria-label="View">
        <span className="inspect-views-label">View</span>
        {(Object.keys(VIEWS) as ViewName[]).map((key) => {
          const { label, Icon } = VIEWS[key]
          return (
            <button key={key} type="button" className={view === key ? 'inspect-view-btn on' : 'inspect-view-btn'} aria-pressed={view === key} onClick={() => pickView(key)}>
              <Icon size={15} strokeWidth={2.2} aria-hidden="true" /> {label}
            </button>
          )
        })}
        <span className="inspect-views-hint"><b>Drag</b> to turn it</span>
      </div>
    </div>
  )
}
