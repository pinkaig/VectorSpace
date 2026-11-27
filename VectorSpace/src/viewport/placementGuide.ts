/**
 * @file        placementGuide.ts
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @brief       The floor colours shown while something is being placed or moved: the floor a
 *              thing can stand on is tinted green, the space kept clear in front of each door is
 *              red (editor/placementRules.ts), and the space the thing itself takes is outlined
 *              under it, green where it fits and red where it doesn't. Above each red zone, a faint
 *              frame at HANG_CLEARANCE shows how high a thing must hang to be over it; a thing lifted
 *              off the floor gets a dashed line down to the floor with its height ("1.6 m up").
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import * as THREE from 'three'
import { HANG_CLEARANCE, type FloorArea } from '../editor/placementRules'

const GREEN = 0x2f9e5b
const RED = 0xd92d20
// how see-through each tint is (0 = invisible, 1 = solid)
const FLOOR_OPACITY = 0.12
const KEEP_CLEAR_OPACITY = 0.28
const FOOTPRINT_OPACITY = 0.4
// just above the floor, so the tints don't flicker into it; the footprint sits over the zones
const LIFT = 0.015
const FOOTPRINT_LIFT = 0.03

// a flat rectangle on the floor: a tinted fill and a solid edge
const patch = (color: number, opacity: number) => {
  const fill = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }),
  )
  const edgeShape = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 0, -0.5), new THREE.Vector3(0.5, 0, 0.5), new THREE.Vector3(-0.5, 0, 0.5), new THREE.Vector3(-0.5, 0, -0.5),
  ])
  const edge = new THREE.Line(edgeShape, new THREE.LineBasicMaterial({ color, transparent: true, opacity: Math.min(1, opacity * 3) }))
  const group = new THREE.Group()
  group.add(fill, edge)
  group.renderOrder = 5
  return { group, fill, edge }
}

const fitTo = (item: THREE.Object3D, area: FloorArea, y: number) => {
  item.position.set((area.minX + area.maxX) / 2, y, (area.minZ + area.maxZ) / 2)
  item.scale.set(Math.max(0.01, area.maxX - area.minX), 1, Math.max(0.01, area.maxZ - area.minZ))
}

// the height label's size, as a share of the view's height (it stays this size at any zoom)
const LABEL_HEIGHT = 0.032

// the clear space above a red zone up to HANG_CLEARANCE: four corner posts and the frame on top
const clearanceFrame = (area: FloorArea, y: number) => {
  const top = y + HANG_CLEARANCE
  const corners = [[area.minX, area.minZ], [area.maxX, area.minZ], [area.maxX, area.maxZ], [area.minX, area.maxZ]]
  const points: THREE.Vector3[] = []
  corners.forEach(([x, z], index) => {
    const [nx, nz] = corners[(index + 1) % 4]
    points.push(new THREE.Vector3(x, top, z), new THREE.Vector3(nx, top, nz)) // the frame on top
    points.push(new THREE.Vector3(x, y, z), new THREE.Vector3(x, top, z)) // a corner post
  })
  const frame = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color: RED, transparent: true, opacity: 0.45, depthWrite: false }),
  )
  frame.renderOrder = 5
  return frame
}

// a pill with the text, as a sprite that keeps its size on screen
const labelSprite = (text: string, color: string) => {
  const font = '700 26px system-ui, sans-serif'
  const measure = document.createElement('canvas').getContext('2d')!
  measure.font = font
  const width = Math.ceil(measure.measureText(text).width) + 36
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = 48
  const ctx = canvas.getContext('2d')!
  ctx.beginPath()
  ctx.roundRect(2, 2, width - 4, 44, 22)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = color
  ctx.stroke()
  ctx.fillStyle = '#1e1b3a'
  ctx.font = font
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, width / 2, 25)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, depthWrite: false, sizeAttenuation: false }))
  sprite.scale.set(LABEL_HEIGHT * (width / 48), LABEL_HEIGHT, 1)
  sprite.renderOrder = 1001
  return sprite
}

const dispose = (item: THREE.Object3D) =>
  item.traverse((child) => {
    const shape = child as THREE.Mesh
    shape.geometry?.dispose()
    const material = shape.material as (THREE.Material & { map?: THREE.Texture | null }) | undefined
    material?.map?.dispose()
    material?.dispose()
  })

export const createPlacementGuide = (scene: THREE.Scene) => {
  const group = new THREE.Group()
  group.visible = false
  scene.add(group)
  const floorPatch = patch(GREEN, FLOOR_OPACITY)
  group.add(floorPatch.group)
  const zones = new THREE.Group()
  group.add(zones)
  const footprint = patch(GREEN, FOOTPRINT_OPACITY)
  footprint.group.visible = false
  scene.add(footprint.group)
  // HEIGHT: a dashed line from the floor up to a lifted thing, and its height as a label
  const heightGroup = new THREE.Group()
  heightGroup.visible = false
  scene.add(heightGroup)
  const heightLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)]),
    new THREE.LineDashedMaterial({ color: GREEN, dashSize: 0.12, gapSize: 0.08, depthTest: false }),
  )
  heightLine.renderOrder = 1000
  heightGroup.add(heightLine)
  let heightLabel: { text: string; color: string; sprite: THREE.Sprite } | null = null
  let zonesKey = ''

  /** Shows the green floor and the red keep-clear zones at floor height `y`, or hides them (null). */
  const showZones = (floor: FloorArea | null, keepClear: readonly FloorArea[], y: number) => {
    group.visible = floor !== null
    if (!floor) return
    fitTo(floorPatch.group, floor, y + LIFT)
    const key = JSON.stringify(keepClear) + y
    if (key === zonesKey) return
    zonesKey = key
    zones.children.forEach(dispose)
    zones.clear()
    for (const area of keepClear) {
      const red = patch(RED, KEEP_CLEAR_OPACITY)
      fitTo(red.group, area, y + LIFT * 2)
      zones.add(red.group, clearanceFrame(area, y))
    }
  }

  /**
   * Outlines the space a thing takes (green when it fits, red when not), or hides it (null). A thing
   * lifted off the floor (area.bottom) also gets its height: a dashed line down to the floor and
   * `heightText` beside it.
   */
  const showFootprint = (area: FloorArea | null, fits: boolean, y: number, heightText?: string) => {
    footprint.group.visible = area !== null
    heightGroup.visible = !!area && !!heightText && (area.bottom ?? 0) > 0
    if (!area) return
    fitTo(footprint.group, area, y + FOOTPRINT_LIFT)
    const color = fits ? GREEN : RED
    ;(footprint.fill.material as THREE.MeshBasicMaterial).color.setHex(color)
    ;(footprint.edge.material as THREE.LineBasicMaterial).color.setHex(color)
    if (!heightGroup.visible || !heightText) return
    const lifted = area.bottom ?? 0
    const x = (area.minX + area.maxX) / 2
    const z = (area.minZ + area.maxZ) / 2
    heightLine.geometry.setFromPoints([new THREE.Vector3(x, y, z), new THREE.Vector3(x, y + lifted, z)])
    heightLine.computeLineDistances()
    ;(heightLine.material as THREE.LineDashedMaterial).color.setHex(color)
    const css = fits ? '#2f9e5b' : '#d92d20'
    if (heightLabel?.text !== heightText || heightLabel.color !== css) {
      if (heightLabel) { heightGroup.remove(heightLabel.sprite); dispose(heightLabel.sprite) }
      heightLabel = { text: heightText, color: css, sprite: labelSprite(heightText, css) }
      heightGroup.add(heightLabel.sprite)
    }
    heightLabel.sprite.position.set(x, y + lifted / 2, z)
  }

  const disposeAll = () => {
    dispose(group)
    dispose(footprint.group)
    dispose(heightGroup)
    scene.remove(group, footprint.group, heightGroup)
  }

  return { showZones, showFootprint, dispose: disposeAll }
}
