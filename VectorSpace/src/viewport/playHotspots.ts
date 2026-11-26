/**
 * @file       playHotspots.ts
 * @project    VectorSpace
 * @author     Sherman Goh Wee Hao
 * @brief      Play-mode hotspots drawn inside the 3D room: a pulsing dot over every thing a
 *             visitor can interact with (Weian Ching's hotspot design, moved out of HTML).
 *
 * @responsibility
 * The GPU places each dot, and walls and other things in front of it hide it through the
 * depth test, so there is no per-frame projection of the thing's points and no sight ray.
 * A dot keeps the same size on screen at any distance. Clicking one is clicking its thing:
 * Viewport.tsx asks `pick` before the things themselves. Other features turn dots off and on
 * through hotspotSwitches.ts, and `list` says which things have one.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import * as THREE from 'three'
import type { HotspotSwitches } from './hotspotSwitches'

// On-screen sizes in CSS pixels, matching the old HTML button: a 44px dot inside a 68px pulsing ring.
const DOT_PX = 44
const RING_PX = 68
const FOCUSED_SCALE = 1.35
// Between a thing's top and the bottom of its dot (world units).
const GAP_ABOVE = 0.25
const PULSE_SECONDS = 1.8
const RED = '#E0436B'
// A dot this close to the visitor would fill the screen, so it is not drawn.
const NEAREST = 0.35

export interface HotspotEntry {
  id: string
  /** A sign already floats above this thing (inRoomMedia.ts), so its dot sits on the thing instead. */
  hasSign: boolean
}

/** One hotspot as other features see it (ViewportHandle.listHotspots). */
export interface HotspotInfo {
  objectId: string
  /** Drawn in the last frame: Play is on, its thing is shown and in front of the visitor, nothing hides it. Walls can still cover it. */
  drawn: boolean
  /** Why it is switched off (hotspotSwitches.ts), plus 'card-open' while its thing's card is showing. */
  hiddenBy: string[]
}

export interface PlayHotspots {
  /** Which things get a dot; cheap when the list hasn't changed. */
  set(entries: readonly HotspotEntry[]): void
  /** The things' models were rebuilt or moved: measure them again. */
  invalidate(): void
  /** One frame. `hidden` holds things that get no dot right now (their card is open). */
  update(opts: { camera: THREE.PerspectiveCamera; viewportHeight: number; time: number; active: boolean; hidden: ReadonlySet<string> }): void
  /** The nearest drawn dot under the ray, as its thing's id and distance. */
  pick(raycaster: THREE.Raycaster): { objectId: string; distance: number } | null
  /** Every thing that gets a hotspot in this room, in the room's order. */
  list(): HotspotInfo[]
  /** Called when the set of things with a hotspot changes (not every frame); returns the unsubscribe. */
  onListChange(listener: () => void): () => void
  /** Keyboard focus is on this thing's hotspot button: draw its dot larger. */
  focus(objectId: string | null): void
  dispose(): void
}

const drawTexture = (draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  draw(canvas.getContext('2d')!, 128)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

// White rim, red fill, white centre, with a faint dark edge so it reads on a white wall.
const dotTexture = () => drawTexture((ctx, size) => {
  const c = size / 2
  const unit = size / DOT_PX
  const disc = (radius: number, fill: string) => {
    ctx.beginPath()
    ctx.arc(c, c, radius, 0, Math.PI * 2)
    ctx.fillStyle = fill
    ctx.fill()
  }
  disc(c, 'rgba(31, 27, 58, 0.25)')
  disc(c - unit, '#FFFFFF')
  disc(c - 5 * unit, RED)
  disc(6 * unit, '#FFFFFF')
})

const ringTexture = () => drawTexture((ctx, size) => {
  const line = (4 * size) / RING_PX
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, size / 2 - line / 2, 0, Math.PI * 2)
  ctx.lineWidth = line
  ctx.strokeStyle = RED
  ctx.stroke()
})

const spriteMaterial = (map: THREE.Texture) => new THREE.SpriteMaterial({
  map,
  transparent: true,
  depthWrite: false,
  toneMapped: false,
  // constant size on screen; `update` turns pixels into the sprite's scale
  sizeAttenuation: false,
})

interface Item {
  entry: HotspotEntry
  dot: THREE.Sprite
  ring: THREE.Sprite
  // the thing's box, kept while its model hasn't moved
  box: THREE.Box3
  measuredAt: THREE.Matrix4 | null
}

export const createPlayHotspots = (scene: THREE.Scene, objectsGroup: THREE.Group, switches: HotspotSwitches): PlayHotspots => {
  const group = new THREE.Group()
  group.name = 'play-hotspots'
  group.visible = false
  scene.add(group)
  const dotMaterial = spriteMaterial(dotTexture())
  const ringMaterial = spriteMaterial(ringTexture())
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const items = new Map<string, Item>()
  let signature = ''
  let focused: string | null = null
  let lastHidden: ReadonlySet<string> = new Set()
  const listListeners = new Set<() => void>()
  // scratch values reused every frame
  const anchor = new THREE.Vector3()
  const inView = new THREE.Vector3()
  const toCamera = new THREE.Vector3()
  const sphere = new THREE.Sphere()

  const remove = (item: Item) => {
    group.remove(item.dot, item.ring)
  }

  // the thing's root node, shown only if it and every parent are switched on (Try it hides things this way)
  const shownNode = (objectId: string): THREE.Object3D | null => {
    const node = objectsGroup.getObjectByName(objectId)
    if (!node) return null
    for (let at: THREE.Object3D | null = node; at && at !== objectsGroup; at = at.parent) if (!at.visible) return null
    return node
  }

  return {
    set(entries) {
      const next = JSON.stringify(entries)
      if (next === signature) return
      signature = next
      const wanted = new Set(entries.map((entry) => entry.id))
      for (const [id, item] of items) {
        if (wanted.has(id)) continue
        remove(item)
        items.delete(id)
      }
      for (const entry of entries) {
        const current = items.get(entry.id)
        if (current) {
          current.entry = entry
          continue
        }
        const dot = new THREE.Sprite(dotMaterial)
        const ring = new THREE.Sprite(ringMaterial)
        ring.raycast = () => {} // the dot takes the clicks
        dot.renderOrder = ring.renderOrder = 20
        dot.userData.objectId = entry.id
        group.add(dot, ring)
        items.set(entry.id, { entry, dot, ring, box: new THREE.Box3(), measuredAt: null })
      }
      listListeners.forEach((listener) => listener())
    },

    invalidate() {
      for (const item of items.values()) item.measuredAt = null
    },

    update({ camera, viewportHeight, time, active, hidden }) {
      lastHidden = hidden
      group.visible = active && items.size > 0
      if (!group.visible) return
      // world size of one pixel at one unit in front of the camera; sizeAttenuation=false scales by depth itself
      const unit = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(viewportHeight, 1)
      const phase = reducedMotion ? 0.5 : (Math.sin((time / PULSE_SECONDS) * Math.PI * 2) + 1) / 2
      ringMaterial.opacity = 0.6 - 0.3 * phase
      const ringPulse = 0.88 + 0.18 * phase
      camera.updateMatrixWorld()
      for (const item of items.values()) {
        const node = hidden.has(item.entry.id) || switches.isHidden(item.entry.id) ? null : shownNode(item.entry.id)
        if (node && (!item.measuredAt || !item.measuredAt.equals(node.matrixWorld))) {
          item.box.setFromObject(node)
          item.measuredAt = (item.measuredAt ?? new THREE.Matrix4()).copy(node.matrixWorld)
        }
        if (!node || item.box.isEmpty()) {
          item.dot.visible = item.ring.visible = false
          continue
        }
        const size = item.entry.id === focused ? FOCUSED_SCALE : 1
        if (item.entry.hasSign) {
          // on the thing, brought forward to its front so the thing itself doesn't hide it
          item.box.getBoundingSphere(sphere)
          toCamera.copy(camera.position).sub(sphere.center)
          const distance = toCamera.length()
          anchor.copy(sphere.center).addScaledVector(toCamera.normalize(), Math.min(sphere.radius, Math.max(0, distance - NEAREST)))
        } else {
          item.box.getCenter(anchor)
          anchor.y = item.box.max.y + GAP_ABOVE
        }
        const depth = -inView.copy(anchor).applyMatrix4(camera.matrixWorldInverse).z
        if (depth < NEAREST) {
          item.dot.visible = item.ring.visible = false
          continue
        }
        // a dot above its thing stands on that point, so lift it by half its own height
        if (!item.entry.hasSign) anchor.y += (DOT_PX / 2) * size * unit * depth
        item.dot.position.copy(anchor)
        item.ring.position.copy(anchor)
        item.dot.scale.setScalar(DOT_PX * size * unit)
        item.ring.scale.setScalar(RING_PX * size * ringPulse * unit)
        item.dot.visible = item.ring.visible = true
      }
    },

    pick(raycaster) {
      if (!group.visible) return null
      const dots = [...items.values()].map((item) => item.dot).filter((dot) => dot.visible)
      const hit = raycaster.intersectObjects(dots, false)[0]
      return hit ? { objectId: hit.object.userData.objectId as string, distance: hit.distance } : null
    },

    list() {
      return [...items.values()].map((item) => ({
        objectId: item.entry.id,
        drawn: group.visible && item.dot.visible,
        hiddenBy: [...switches.reasonsFor(item.entry.id), ...(lastHidden.has(item.entry.id) ? ['card-open'] : [])],
      }))
    },

    onListChange(listener) {
      listListeners.add(listener)
      return () => { listListeners.delete(listener) }
    },

    focus(objectId) {
      focused = objectId
    },

    dispose() {
      for (const item of items.values()) remove(item)
      items.clear()
      listListeners.clear()
      dotMaterial.map?.dispose()
      ringMaterial.map?.dispose()
      dotMaterial.dispose()
      ringMaterial.dispose()
      scene.remove(group)
    },
  }
}
