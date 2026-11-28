/**
 * @file       roomEnclosure.ts
 * @project    VectorSpace
 * @author     Goh Pin Kai
 * @brief      What is above the room, seen from inside it (SceneData.sky, picked in "Your rooms" >
 *             Style > Above), so its lighting mood reads as a room and not a courtyard under the
 *             editor's flat blue:
 *               - Ceiling: a ceiling at the top of the walls, with a sky and fog matching the
 *                 mood (Warm dusk, Dramatic night) beyond the doorways. The room GLBs have no
 *                 ceilings, so it is made from the room's bounds. It faces down, so it is only
 *                 drawn from inside: the editor's angled view, from above, looks straight through.
 *               - Day / Sunset / Night: a painted sky all around (a colour gradient, plus stars
 *                 at night), made in code: no images to download, cache or license.
 *             All of it only while the camera is inside the room. Outside (the editor's view
 *             from above) the sky stays the editor's light blue.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import * as THREE from 'three'
import type { LightMood, RoomSky } from '../project/model'
import { DEFAULT_LIGHT_MOOD } from '../content/roomLighting'

// With a ceiling: what the room looks like from inside, per mood. `fog: null` = no fog.
// The ceiling faces down, so the sky light barely reaches it: `ceilingGlow` keeps it from going
// black (it is how much it lights itself).
interface MoodSurroundings {
  sky: THREE.ColorRepresentation
  fog: { near: number; far: number } | null
  ceiling: THREE.ColorRepresentation
  ceilingGlow: THREE.ColorRepresentation
}
const SURROUNDINGS: Record<LightMood, MoodSurroundings> = {
  bright: { sky: 0xdcebfa, fog: null, ceiling: 0xf4f1ea, ceilingGlow: 0xc4c2bc },
  warm: { sky: 0x2a1c14, fog: { near: 7, far: 26 }, ceiling: 0xf2e2cc, ceilingGlow: 0x3a2818 },
  dramatic: { sky: 0x08080c, fog: { near: 5, far: 18 }, ceiling: 0x2a2833, ceilingGlow: 0x1a1922 },
}
// The ceiling sits this far below the walls' top, so it meets them with no gap
const CEILING_DROP = 0.02

// The painted skies: straight up, at the horizon, and below it (seen through a doorway).
// `rise`: how slowly the horizon colour gives way to the top one going up (1 = evenly; higher keeps
// the horizon's colour further up, which is the part seen above the walls).
// `stars`: how many show (0 none). Fog, in Warm and Dramatic, fades into the horizon colour.
interface PaintedSky {
  top: THREE.ColorRepresentation
  horizon: THREE.ColorRepresentation
  ground: THREE.ColorRepresentation
  rise: number
  stars: number
}
const SKIES: Record<Exclude<RoomSky, 'ceiling'>, PaintedSky> = {
  day: { top: 0x3f86d6, horizon: 0xcfe6f7, ground: 0xb9c6cf, rise: 0.55, stars: 0 },
  sunset: { top: 0x5a4a8a, horizon: 0xffa463, ground: 0x3a2a35, rise: 1.8, stars: 0 },
  night: { top: 0x03050f, horizon: 0x1b2340, ground: 0x05060a, rise: 0.55, stars: 1 },
}
// The sky dome follows the camera; it only has to sit inside the camera's far plane (200)
const DOME_RADIUS = 150

const DOME_VERTEX = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    vDirection = position; // the dome is centred on the camera, so this is the view direction
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const DOME_FRAGMENT = /* glsl */ `
  uniform vec3 top;
  uniform vec3 horizon;
  uniform vec3 ground;
  uniform float rise;
  uniform float stars;
  varying vec3 vDirection;
  // a random 0..1 per grid cell (no sin(): it loses its randomness for large cell numbers on GPUs)
  float hash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  void main() {
    vec3 direction = normalize(vDirection);
    float up = direction.y;
    vec3 colour = up >= 0.0 ? mix(horizon, top, pow(up, rise)) : mix(horizon, ground, pow(-up, 0.35));
    // stars: a few cells of a fine grid over the sky light up, more of them higher up
    if (stars > 0.0 && up > 0.05) {
      vec3 cell = floor(direction * 380.0);
      float star = step(1.0 - 0.0025 * stars, hash(cell)) * smoothstep(0.05, 0.35, up);
      colour += vec3(star * (0.6 + 0.4 * hash(cell + 7.0)));
    }
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export interface RoomEnclosureInput {
  scene: THREE.Scene
  /** The editor's sky, put back whenever the camera is outside the room. */
  editorSky: THREE.ColorRepresentation
}

export const createRoomEnclosure = ({ scene, editorSky }: RoomEnclosureInput) => {
  const ceilingMaterial = new THREE.MeshStandardMaterial({ color: SURROUNDINGS.bright.ceiling, emissive: SURROUNDINGS.bright.ceilingGlow, roughness: 0.95, metalness: 0 })
  // a 1 x 1 plane turned to face down, stretched to the room in fit()
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ceilingMaterial)
  ceiling.rotation.x = Math.PI / 2
  ceiling.name = 'room-ceiling'
  ceiling.visible = false
  ceiling.raycast = () => {} // never in the way of a click or the tour's sight lines
  scene.add(ceiling)

  // the painted sky: a big sphere around the camera, seen from inside, drawn behind everything
  const domeUniforms = {
    top: { value: new THREE.Color() },
    horizon: { value: new THREE.Color() },
    ground: { value: new THREE.Color() },
    rise: { value: 1 },
    stars: { value: 0 },
  }
  const domeMaterial = new THREE.ShaderMaterial({
    uniforms: domeUniforms,
    vertexShader: DOME_VERTEX,
    fragmentShader: DOME_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  })
  const dome = new THREE.Mesh(new THREE.SphereGeometry(DOME_RADIUS, 32, 16), domeMaterial)
  dome.name = 'room-sky'
  dome.visible = false
  dome.renderOrder = -1
  dome.frustumCulled = false
  dome.raycast = () => {}
  scene.add(dome)

  const room = new THREE.Box3()
  const background = new THREE.Color(editorSky)
  const fog = new THREE.Fog(0x000000, 1, 2)
  let shown = ''

  /** The loaded room's bounds: the ceiling spans them, at the top of the walls. */
  const fit = (bounds: THREE.Box3) => {
    room.copy(bounds)
    if (!room.isEmpty()) {
      const size = room.getSize(new THREE.Vector3())
      const centre = room.getCenter(new THREE.Vector3())
      ceiling.scale.set(size.x, size.z, 1)
      ceiling.position.set(centre.x, room.max.y - CEILING_DROP, centre.z)
    }
    shown = '' // check again next frame
  }

  /**
   * One frame: the room's mood and what is above it, where the camera is, and whether the room is
   * whole (walls cut to Half or Low in the editor would leave a ceiling floating). Returns true
   * when the view changed.
   */
  const update = (picked: LightMood | undefined, above: RoomSky, eye: THREE.Vector3, wholeRoom: boolean): boolean => {
    const mood = picked ?? DEFAULT_LIGHT_MOOD
    const hasRoom = !room.isEmpty()
    const inside = hasRoom && eye.y < room.max.y - CEILING_DROP
      && eye.x > room.min.x && eye.x < room.max.x && eye.z > room.min.z && eye.z < room.max.z
    const showCeiling = above === 'ceiling' && hasRoom && wholeRoom
    const showDome = above !== 'ceiling' && inside
    if (showDome) dome.position.copy(eye) // it moves with the camera, so it always looks infinitely far
    const state = `${mood}|${above}|${inside}|${showCeiling}`
    if (state === shown) return false
    shown = state

    const look = SURROUNDINGS[mood]
    ceiling.visible = showCeiling
    ceilingMaterial.color.set(look.ceiling)
    ceilingMaterial.emissive.set(look.ceilingGlow)
    dome.visible = showDome

    if (!inside) {
      background.set(editorSky)
      scene.fog = null
    } else if (above === 'ceiling') {
      background.set(look.sky)
      if (look.fog) fog.color.set(look.sky)
    } else {
      const sky = SKIES[above]
      domeUniforms.top.value.set(sky.top)
      domeUniforms.horizon.value.set(sky.horizon)
      domeUniforms.ground.value.set(sky.ground)
      domeUniforms.rise.value = sky.rise
      domeUniforms.stars.value = sky.stars
      background.set(sky.horizon)
      if (look.fog) fog.color.set(sky.horizon) // fade into the horizon, not a colour the sky doesn't have
    }
    if (inside && look.fog) {
      fog.near = look.fog.near
      fog.far = look.fog.far
      scene.fog = fog
    } else {
      scene.fog = null
    }
    scene.background = background
    return true
  }

  const dispose = () => {
    scene.remove(ceiling, dome)
    ceiling.geometry.dispose()
    ceilingMaterial.dispose()
    dome.geometry.dispose()
    domeMaterial.dispose()
    scene.fog = null
    scene.background = new THREE.Color(editorSky)
  }

  return { fit, update, dispose }
}
