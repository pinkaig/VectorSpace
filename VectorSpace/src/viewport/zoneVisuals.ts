/**
 * @file        zoneVisuals.ts
 * @project     VectorSpace
 * @author      Chloe Lau Rey En
 * @author      Goh Pin Kai
 * @brief       Draws each zone in the editor as a see-through dome on the floor, with a dashed
 *              ring and its name on a label chip, as in the approved prototype.
 * @responsibility
 *              Purely a rendering aid: zones stay data (ZoneDefinition) read by the zone tracker,
 *              and nothing here affects matching or dispatch. Domes pop in when a zone appears,
 *              follow their things live (even mid-drag) and are hidden in Play.
 * @documentation
 *              Larger system guide: https://github.com/gsherman01/Project5_Team17_DoReMi-yaki/wiki/When-Do-Dispatch-Engine
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { ZoneDefinition } from '../../packages/project/src/index'
import { shrinkWhenFar } from './shrinkWhenFar'

const DOME_COLOR = 0xf2a93b // --amber-500
const LINE_COLOR = 0xc98414 // the Zones tip's amber outline
const FILL_OPACITY = 0.12 // see-through, so the things inside stay clear
const SELECTED_FILL_OPACITY = 0.24 // the selected zone stands out
const FADED = 0.3 // while a zone is selected, every other zone is drawn this faint, so a busy room isn't cluttered
const POP_MS = 280 // the quick pop-in when a zone appears
const LABEL_HEIGHT = 0.045 // the label chip's height as a share of the view's height, so it stays readable at any zoom

// where a zone's middle is right now from its things' meshes, and how high its tallest thing reaches; null = use the saved position
export type LiveCentre = (objectIds: readonly string[]) => { centre: [number, number, number]; top: number } | null

export interface ZoneVisualsHandle {
  /** Redraws every zone from the data. Call only when the zone list itself changed. */
  rebuild(zones: readonly ZoneDefinition[]): void
  /** Every frame: places, pops in and highlights the domes; true while one is still popping in. focusZoneIds: the selected thing's zones. */
  update(now: number, liveCentre: LiveCentre, selectedZoneId: string | null, floorY: number, focusZoneIds?: readonly string[]): boolean
  /** Kept for the Play loop; zones are hidden in Play, so it has nothing to show. */
  setOccupied(occupiedZoneIds: ReadonlySet<string>): void
  /** Frees every dome's GPU resources and empties the group. */
  dispose(): void
}

interface ZoneVisual {
  root: THREE.Group // moves and pops in as one
  dome: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  dashed: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  solid: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  label: THREE.Sprite
  radius: number // for lifting the label chip clear of the dome
  objectIds?: readonly string[]
  zoneIds?: readonly string[] // zones inside this one, which stay clear when it's selected
  position: [number, number, number]
}

// how far a zone reaches from its middle along the floor
const zoneRadius = (shape: ZoneDefinition['shape']): number =>
  shape.kind === 'sphere' ? shape.radius : Math.max(shape.size[0], shape.size[2]) / 2

// a flat ring on the floor; dashed = a ring of short pieces, as in the prototype
const createRing = (radius: number, dashed: boolean): THREE.BufferGeometry => {
  const inner = radius - 0.035
  const outer = radius + 0.035
  if (!dashed) return new THREE.RingGeometry(inner, outer, 96).rotateX(-Math.PI / 2)
  const dashes = Math.max(16, Math.round((2 * Math.PI * radius) / 0.3)) // about one dash every 30 cm
  const step = (2 * Math.PI) / dashes
  const pieces = Array.from({ length: dashes }, (_, index) => new THREE.RingGeometry(inner, outer, 4, 1, index * step, step * 0.55)) // 55% dash, 45% gap
  const ring = mergeGeometries(pieces)
  pieces.forEach((piece) => piece.dispose())
  return ring.rotateX(-Math.PI / 2) // lie flat on the floor
}

const lineMaterial = (): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({ color: LINE_COLOR, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 })

// a white pill with an amber edge and the zone's name, drawn once into a texture
const createLabel = (name: string): THREE.Sprite => {
  const sharp = 2 // drawn at twice the size so the text stays crisp
  const font = `800 ${15 * sharp}px Nunito, system-ui, sans-serif`
  const measure = document.createElement('canvas').getContext('2d')!
  measure.font = font
  const height = 30 * sharp
  const width = Math.ceil(measure.measureText(name).width + 24 * sharp)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const edge = 2 * sharp
  context.fillStyle = '#FFFFFF'
  context.strokeStyle = '#C98414'
  context.lineWidth = edge
  context.beginPath()
  context.roundRect(edge / 2, edge / 2, width - edge, height - edge, height / 2)
  context.fill()
  context.stroke()
  context.font = font
  context.fillStyle = '#1F1B3A'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(name, width / 2, height / 2 + sharp)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, sizeAttenuation: false }))
  label.scale.set(LABEL_HEIGHT * (width / height), LABEL_HEIGHT, 1)
  shrinkWhenFar(label) // zoomed far out, smaller, so it doesn't cover the room
  label.center.set(0.5, 0) // sits on top of the dome, not through it
  label.renderOrder = 10 // drawn over the room
  label.raycast = () => {} // never steals a click from the things under it
  return label
}

// eases from 60% to full size with a small overshoot, for the pop-in
const popScale = (t: number): number => {
  const back = 1.70158
  const eased = 1 + (back + 1) * (t - 1) ** 3 + back * (t - 1) ** 2
  return 0.6 + 0.4 * eased
}

/** Owns a dedicated THREE.Group (added to the scene by the caller) for the zone domes. */
export const createZoneVisuals = (group: THREE.Group): ZoneVisualsHandle => {
  const visuals = new Map<string, ZoneVisual>()
  const bornAt = new Map<string, number>() // when each zone first appeared, for its pop-in; kept across rebuilds

  const disposeVisual = ({ dome, dashed, solid, label }: ZoneVisual): void => {
    for (const mesh of [dome, dashed, solid]) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    label.material.map?.dispose()
    label.material.dispose()
  }
  const disposeAll = (): void => {
    visuals.forEach(disposeVisual)
    visuals.clear()
    group.clear()
  }

  return {
    rebuild(zones) {
      disposeAll()
      const now = performance.now()
      const ids = new Set(zones.map((zone) => zone.id))
      for (const id of [...bornAt.keys()]) if (!ids.has(id)) bornAt.delete(id) // a deleted zone pops in again if undo brings it back
      for (const zone of zones) {
        if (!bornAt.has(zone.id)) bornAt.set(zone.id, now)
        const radius = zoneRadius(zone.shape)
        const root = new THREE.Group()
        root.name = `zone-visual-${zone.id}`
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(radius, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), // top half only: a dome on the floor
          new THREE.MeshBasicMaterial({ color: DOME_COLOR, transparent: true, opacity: FILL_OPACITY, depthWrite: false, side: THREE.DoubleSide }),
        )
        const dashed = new THREE.Mesh(createRing(radius, true), lineMaterial())
        const solid = new THREE.Mesh(createRing(radius, false), lineMaterial()) // shown instead of the dashes while selected
        dashed.position.y = 0.015 // just above the floor so it never flickers into it
        solid.position.y = 0.015
        const label = createLabel(zone.name)
        label.position.y = radius + 0.12 // just above the dome's top
        for (const part of [dome, dashed, solid]) part.raycast = () => {} // clicks pass through to the things inside
        root.add(dome, dashed, solid, label)
        group.add(root)
        visuals.set(zone.id, { root, dome, dashed, solid, label, radius, objectIds: zone.objectIds, zoneIds: zone.zoneIds, position: zone.position })
      }
    },
    update(now, liveCentre, selectedZoneId, floorY, focusZoneIds = []) {
      let popping = false
      // the selected zone and every zone inside it stay clear, or else the zones around the selected thing; with neither, none fade
      const clear = new Set<string>(selectedZoneId ? [] : focusZoneIds)
      const waiting = selectedZoneId ? [selectedZoneId] : []
      while (waiting.length > 0) {
        const id = waiting.pop() as string
        if (clear.has(id)) continue
        clear.add(id)
        waiting.push(...(visuals.get(id)?.zoneIds ?? []))
      }
      for (const [id, visual] of visuals) {
        const t = Math.min(1, (now - (bornAt.get(id) ?? 0)) / POP_MS)
        if (t < 1) popping = true
        visual.root.scale.setScalar(popScale(t))
        const live = visual.objectIds ? liveCentre(visual.objectIds) : null // follows a thing mid-drag, before its move is saved
        const [x, , z] = live?.centre ?? visual.position
        visual.root.position.set(x, floorY, z) // always on the room's floor, even when the thing stands on a pedestal
        const height = Math.max(visual.radius, live ? live.top - floorY + 0.15 : 0) // tall enough to cover the tallest thing inside
        visual.dome.scale.y = height / visual.radius // stretches the dome upwards; the floor ring keeps its size
        visual.label.position.y = Math.max(height + 0.12, live ? live.top - floorY + 0.45 : 0) // above the dome, or above the tallest thing and its lock pin
        const selected = id === selectedZoneId
        const fade = clear.size > 0 && !clear.has(id) ? FADED : 1
        visual.dome.material.opacity = (selected ? SELECTED_FILL_OPACITY : FILL_OPACITY) * fade
        visual.dashed.material.opacity = 0.9 * fade
        visual.label.material.opacity = fade
        visual.dashed.visible = !selected
        visual.solid.visible = selected
      }
      return popping
    },
    setOccupied() {}, // zones are hidden in Play, so there is no inside/outside colour to show
    dispose: disposeAll,
  }
}