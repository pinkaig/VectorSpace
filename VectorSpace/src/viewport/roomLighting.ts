/**
 * @file       roomLighting.ts
 * @project    VectorSpace
 * @author     Goh Pin Kai
 * @brief      The room's lights, set to its lighting mood (SceneData.light, content/roomLighting.ts):
 *               - Bright:   even daylight (a sky light and a key light).
 *               - Warm:     the same two, dimmer and tinted, plus two lamps high on the back wall.
 *               - Dramatic: a dim room, with a soft spotlight on each of the 6 exhibits nearest
 *                           the room's centre.
 *
 *             A mood spotlight is a child of its exhibit, so it moves with it, and when the tour
 *             hides the exhibit (exhibitSpotlight.ts moves it to another layer), its light hides
 *             too: three.js skips lights the camera's layers don't include.
 *
 *             The tour showcase dims the whole room through setLevel(); the sky light never drops
 *             below a quarter of Bright's, so a Dramatic room doesn't go black.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import * as THREE from 'three'
import type { LightMood } from '../project/model'
import { DEFAULT_LIGHT_MOOD } from '../content/roomLighting'

// The sky (hemisphere) and key (directional) light of each mood. Start values from the spec:
// tune by eye.
interface MoodLights {
  sky: number
  skyColor: THREE.ColorRepresentation
  key: number
  keyColor: THREE.ColorRepresentation
}
const MOODS: Record<LightMood, MoodLights> = {
  bright: { sky: 2.2, skyColor: 0xdbe9e7, key: 2.2, keyColor: 0xffffff },
  warm: { sky: 1.4, skyColor: 0xffd9a8, key: 1.4, keyColor: 0xffb866 },
  dramatic: { sky: 0.6, skyColor: 0xdbe9e7, key: 0.5, keyColor: 0xffffff },
}
const GROUND_COLOR = 0x17222d
// The sky light never drops below this while the tour dims the room (a quarter of Bright's)
const SKY_FLOOR = MOODS.bright.sky * 0.25

// Warm: two lamps high on the back (far, -z) wall, a third and two thirds of the way along it
const LAMP_COLOR = 0xffc94d
const LAMP_INTENSITY = 2.5
const LAMP_RANGE = 6     // metres; the light fades out by here
const LAMP_HEIGHT = 2.4  // above the floor (lower in a room not that tall)
const LAMP_INSET = 0.6   // in from the wall, so it lights the wall rather than sitting in it

// Dramatic: one soft spotlight above each exhibit, leaning toward the room's centre
const SPOT_COLOR = 0xfff1d0
const SPOT_INTENSITY = 4
const SPOT_ANGLE = Math.PI / 6 // 30 degrees: the widest a cone gets; a small exhibit's is narrower
const SPOT_MIN_ANGLE = 0.15    // radians (~9 degrees), so even a tiny exhibit gets a visible pool
const SPOT_MARGIN = 0.35       // metres of light around the exhibit's footprint
const SPOT_PENUMBRA = 0.6      // soft edge
const SPOT_RISE = 2            // above the exhibit's top
const SPOT_LEAN = 0.8          // toward the room's centre, so the side visitors see is lit
const MAX_SPOTS = 6
// How often (ms) the lit exhibits are picked and placed again (models load in late, things move)
const RECHECK_MS = 500

export interface RoomLightingInput {
  scene: THREE.Scene
  objectsGroup: THREE.Group
  /** Whether a thing (a child of objectsGroup) is an exhibit. */
  isExhibit: (object: THREE.Object3D) => boolean
}

export const createRoomLighting = ({ scene, objectsGroup, isExhibit }: RoomLightingInput) => {
  const sky = new THREE.HemisphereLight(MOODS.bright.skyColor, GROUND_COLOR, MOODS.bright.sky)
  const key = new THREE.DirectionalLight(MOODS.bright.keyColor, MOODS.bright.key)
  key.position.set(4, 8, 5)
  scene.add(sky, key)
  // decay 0 + a range: full strength nearby, fading smoothly to nothing at LAMP_RANGE
  const lamps = [1, 2].map(() => {
    const lamp = new THREE.PointLight(LAMP_COLOR, 0, LAMP_RANGE, 0)
    lamp.visible = false
    scene.add(lamp)
    return lamp
  })
  // exhibit node -> its mood spotlight (Dramatic only)
  const spots = new Map<THREE.Object3D, THREE.SpotLight>()

  let mood: LightMood = DEFAULT_LIGHT_MOOD
  let level = 1 // 1 = full; the tour showcase lowers it
  const room = new THREE.Box3() // the loaded room's bounds; empty until fit()
  let checked = -Infinity

  // puts the mood's strengths on every light, at the current level
  const apply = () => {
    const lights = MOODS[mood]
    sky.color.set(lights.skyColor)
    key.color.set(lights.keyColor)
    sky.intensity = Math.max(lights.sky * level, Math.min(lights.sky, SKY_FLOOR))
    key.intensity = lights.key * level
    for (const lamp of lamps) {
      lamp.visible = mood === 'warm' && !room.isEmpty()
      lamp.intensity = LAMP_INTENSITY * level
    }
    spots.forEach((spot) => { spot.intensity = SPOT_INTENSITY * level })
  }

  const roomCentre = () => (room.isEmpty() ? new THREE.Vector3() : room.getCenter(new THREE.Vector3()).setY(0))

  const removeSpot = (node: THREE.Object3D, spot: THREE.SpotLight) => {
    spot.parent?.remove(spot)
    spot.target.parent?.remove(spot.target)
    spot.dispose()
    spots.delete(node)
  }
  const clearSpots = () => spots.forEach((spot, node) => removeSpot(node, spot))

  // above the exhibit's top, leaning toward the room's centre, aimed at its middle, its cone just
  // covering the exhibit (up to 30°). The light is the exhibit's child, so world points are turned
  // into the exhibit's own space. Returns whether it moved.
  const placeSpot = (node: THREE.Object3D, spot: THREE.SpotLight): boolean => {
    const box = new THREE.Box3().setFromObject(node)
    if (box.isEmpty()) return false // its model hasn't loaded yet
    const centre = box.getCenter(new THREE.Vector3())
    const toward = roomCentre().sub(centre).setY(0)
    if (toward.lengthSq() > 1e-4) toward.normalize()
    const at = new THREE.Vector3(centre.x, box.max.y + SPOT_RISE, centre.z).addScaledVector(toward, SPOT_LEAN)
    const size = box.getSize(new THREE.Vector3())
    const reach = Math.max(size.x, size.z) / 2 + SPOT_MARGIN
    const angle = THREE.MathUtils.clamp(Math.atan2(reach, at.distanceTo(centre)), SPOT_MIN_ANGLE, SPOT_ANGLE)
    node.updateWorldMatrix(true, false)
    const position = node.worldToLocal(at)
    const target = node.worldToLocal(centre)
    if (position.distanceToSquared(spot.position) < 1e-6 && target.distanceToSquared(spot.target.position) < 1e-6 && Math.abs(angle - spot.angle) < 1e-4) return false
    spot.angle = angle
    spot.position.copy(position)
    spot.target.position.copy(target)
    return true
  }

  // Dramatic: light the 6 exhibits nearest the room's centre. Returns whether anything changed.
  const pickSpots = (): boolean => {
    const centre = roomCentre()
    const where = new THREE.Vector3()
    const lit = objectsGroup.children
      .filter((node) => isExhibit(node))
      .map((node) => ({ node, distance: node.getWorldPosition(where).setY(0).distanceToSquared(centre) }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MAX_SPOTS)
      .map((item) => item.node)
    const keep = new Set(lit)
    let changed = false
    // an exhibit no longer among the nearest, deleted, or rebuilt loses its light
    spots.forEach((spot, node) => {
      if (keep.has(node) && spot.parent === node) return
      removeSpot(node, spot)
      changed = true
    })
    for (const node of lit) {
      let spot = spots.get(node)
      if (!spot) {
        spot = new THREE.SpotLight(SPOT_COLOR, 0, 0, SPOT_ANGLE, SPOT_PENUMBRA, 0)
        spot.name = 'mood-spotlight'
        node.add(spot, spot.target)
        spots.set(node, spot)
        changed = true
      }
      if (placeSpot(node, spot)) changed = true
    }
    return changed
  }

  /**
   * One frame, with the room's picked mood. Returns true when the lights changed, so the frame
   * should be drawn.
   */
  const update = (picked: LightMood = DEFAULT_LIGHT_MOOD): boolean => {
    let changed = false
    if (picked !== mood) {
      mood = picked
      if (mood !== 'dramatic') clearSpots()
      checked = -Infinity
      changed = true
    }
    const now = performance.now()
    if (mood === 'dramatic' && now - checked > RECHECK_MS) {
      checked = now
      if (pickSpots()) changed = true
    }
    if (changed) apply()
    return changed
  }

  /** The loaded room's bounds and floor height: hangs the lamps and re-picks the lit exhibits. */
  const fit = (bounds: THREE.Box3, floorY: number) => {
    room.copy(bounds)
    if (!room.isEmpty()) {
      const y = Math.min(floorY + LAMP_HEIGHT, room.max.y - 0.3)
      const z = room.min.z + LAMP_INSET
      lamps.forEach((lamp, index) => lamp.position.set(THREE.MathUtils.lerp(room.min.x, room.max.x, (index + 1) / 3), y, z))
    }
    checked = -Infinity
    apply()
  }

  /** How bright the room is, 0..1 of the mood's own strength (the tour showcase dims it). */
  const setLevel = (next: number) => {
    if (next === level) return
    level = next
    apply()
  }

  const dispose = () => {
    clearSpots()
    scene.remove(sky, key, ...lamps)
    sky.dispose()
    key.dispose()
    lamps.forEach((lamp) => lamp.dispose())
  }

  return { update, fit, setLevel, dispose }
}
