/**
 * @file        placementGuide.ts
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @brief       The floor colours shown while something is being placed or moved: the floor a
 *              thing can stand on is tinted green, the space kept clear in front of each door is
 *              red (editor/placementRules.ts), and the space the thing itself takes is outlined
 *              under it, green where it fits and red where it doesn't.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import * as THREE from 'three'
import type { FloorArea } from '../editor/placementRules'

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

const dispose = (item: THREE.Object3D) =>
  item.traverse((child) => {
    const shape = child as THREE.Mesh
    shape.geometry?.dispose()
    ;(shape.material as THREE.Material | undefined)?.dispose()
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
      zones.add(red.group)
    }
  }

  /** Outlines the space a thing takes (green when it fits, red when not), or hides it (null). */
  const showFootprint = (area: FloorArea | null, fits: boolean, y: number) => {
    footprint.group.visible = area !== null
    if (!area) return
    fitTo(footprint.group, area, y + FOOTPRINT_LIFT)
    const color = fits ? GREEN : RED
    ;(footprint.fill.material as THREE.MeshBasicMaterial).color.setHex(color)
    ;(footprint.edge.material as THREE.LineBasicMaterial).color.setHex(color)
  }

  const disposeAll = () => {
    dispose(group)
    dispose(footprint.group)
    scene.remove(group, footprint.group)
  }

  return { showZones, showFootprint, dispose: disposeAll }
}
