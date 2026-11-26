/**
 * @file       exhibitSpotlight.ts
 * @project    VectorSpace
 * @author     Goh Pin Kai
 * @brief      Tour spots showcase: a spotlight on the exhibit being visited, the room's own
 *             lights dimmed, and the room's other exhibits (and anything else blocking the
 *             view, like a bench in front of it) hidden until the tour moves on.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import * as THREE from 'three'

// Hidden exhibits move to this layer: the camera doesn't draw it and rays (clicks, the
// tour's sight lines) don't hit it. Their `visible` is left alone, as rules and syncing own it.
const HIDDEN_LAYER = 1
// How much the room's own lights fade while an exhibit is spotlit (0 none, 1 dark).
const ROOM_DIM = 0.6
const SPOT_INTENSITY = 7
// The light hangs this high above the exhibit's top, leaning toward the visitor.
const SPOT_RISE = 2.4
const SPOT_LEAN = 1.2
// The fade in and out, per second.
const FADE_SPEED = 3
// How often (ms) what blocks the view is checked again during a visit.
const RECHECK_MS = 1000

export interface ExhibitSpotlightInput {
  scene: THREE.Scene
  objectsGroup: THREE.Group
  /** The room's own lights, dimmed around the spotlight. */
  roomLights: THREE.Light[]
  /** Whether a thing (a child of objectsGroup, named by its id) is an exhibit. */
  isExhibit: (object: THREE.Object3D) => boolean
  /** The other things (by id) that block the view of this exhibit from its tour spot. */
  inTheWayOf: (focusId: string) => string[]
}

export const createExhibitSpotlight = ({ scene, objectsGroup, roomLights, isExhibit, inTheWayOf }: ExhibitSpotlightInput) => {
  const baseIntensity = roomLights.map((light) => light.intensity)
  const spot = new THREE.SpotLight(0xfff4e0, 0, 0, Math.PI / 8, 0.55, 0)
  spot.visible = false
  scene.add(spot, spot.target)
  let amount = 0
  let lastFocus: THREE.Object3D | null = null
  // what blocks the focused exhibit's view, worked out once per visit (and again if it changes)
  let blocking = { focusId: '', ids: new Set<string>(), checked: 0 }

  const setLayer = (object: THREE.Object3D, hidden: boolean) => {
    object.traverse((child) => {
      if (hidden) child.layers.set(HIDDEN_LAYER)
      else child.layers.set(0)
    })
  }

  /**
   * One frame. `focusId` is the exhibit being visited (null: no showcase); `eye` is where the
   * visitor is. Returns true while the lights are still fading, so the frame should be drawn.
   */
  const update = (delta: number, focusId: string | null, eye: THREE.Vector3) => {
    const focus = focusId ? objectsGroup.getObjectByName(focusId) ?? null : null
    const box = focus ? new THREE.Box3().setFromObject(focus) : null
    const showing = !!focus && !!box && !box.isEmpty()

    // re-checked every second or so, as models load in late and change its size
    const now = performance.now()
    if (showing && focusId && (blocking.focusId !== focusId || now - blocking.checked > RECHECK_MS)) {
      blocking = { focusId, ids: new Set(inTheWayOf(focusId)), checked: now }
    }
    // the other exhibits, and anything else in the way: hidden while one is spotlit
    // (re-applied each frame, as models load in late)
    if (showing || lastFocus) {
      for (const child of objectsGroup.children) setLayer(child, showing && child !== focus && (isExhibit(child) || blocking.ids.has(child.name)))
    }
    lastFocus = showing ? focus : null

    const goal = showing ? 1 : 0
    const was = amount
    amount = goal > amount ? Math.min(goal, amount + delta * FADE_SPEED) : Math.max(goal, amount - delta * FADE_SPEED)
    roomLights.forEach((light, index) => { light.intensity = baseIntensity[index] * (1 - ROOM_DIM * amount) })

    if (showing && box) {
      const centre = box.getCenter(new THREE.Vector3())
      const size = box.getSize(new THREE.Vector3())
      const toward = new THREE.Vector3(eye.x - centre.x, 0, eye.z - centre.z)
      if (toward.lengthSq() > 1e-4) toward.normalize()
      spot.position.set(centre.x, box.max.y + SPOT_RISE, centre.z).addScaledVector(toward, SPOT_LEAN)
      spot.target.position.copy(centre)
      // the cone just covers the exhibit, with a soft edge
      const reach = Math.max(size.x, size.y, size.z) / 2 + 0.35
      spot.angle = THREE.MathUtils.clamp(Math.atan2(reach, spot.position.distanceTo(centre)), 0.15, Math.PI / 3)
    }
    spot.intensity = SPOT_INTENSITY * amount
    spot.visible = amount > 0
    return amount !== was
  }

  const dispose = () => {
    for (const child of objectsGroup.children) setLayer(child, false)
    roomLights.forEach((light, index) => { light.intensity = baseIntensity[index] })
    scene.remove(spot, spot.target)
    spot.dispose()
  }

  return { update, dispose }
}
