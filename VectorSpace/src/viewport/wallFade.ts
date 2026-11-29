/**
 * @file       wallFade.ts
 * @project    VectorSpace
 * @author     Goh Pin Kai
 * @brief      Fades walls obstructing the camera's view using transparent
 *             ghost meshes while keeping floors and other walls opaque. The fade's maths is
 *             in wallFade.glsl; the values to tune are below (FADED_OPACITY .. FADE_SPEED).
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/

import * as THREE from 'three'
// the fade's maths, in GLSL: added into the room's shaders below (patch)
import FADE_GLSL from './wallFade.glsl?raw'

// ===================
// WALL FADE SETTINGS
// ===================

// How much of a faded wall still shows. Doors in the wall use this too (in roomDoors.ts).
//   0 = invisible, 1 = solid.
export const FADED_OPACITY = 0.15

// How quickly a wall fades as the camera moves past it, in metres.
// The wall starts fading when the camera reaches it, and is fully faded this far past it.
//   Smaller = snaps faded straight away (try 0.2). Bigger = fades in gradually (try 1.5).
const FADE_RAMP = 0.6

// How far into the room things fade together with the wall, in metres.
// Pillars or ledges this close to a faded wall fade with it, so they never look half faded.
// The museum's pillars stand 1.6 to 2.1 m in from its walls, so 2.5 fades them too.
//   Try 0.3 to fade only the wall itself (pillars stay solid).
const CUT_DEPTH = 2.5

// A limit on CUT_DEPTH for small rooms, as a share of the room's size (0.3 = 30%).
// Stops a small room from being half cut away. Lower it if small rooms lose too much.
const CUT_SHARE = 0.3

// How quickly the fade turns on and off when switching between the editor camera and
// Walk or Play (per second).   Try 2 for slower, 10 for almost instant.
const FADE_SPEED = 5

// The floor never fades. That line is set in wallFade.glsl (wallFadeAmount).
//===============================

type Mode = 'solid' | 'ghost'

export interface WallFade {
  /** Call once per frame before drawing; `enabled` is false while walking or in play. */
  update: (delta: number, enabled: boolean) => void
  /**
   * How faded (0 solid .. 1 faded) the room is at `point`, for something standing in a wall
   * that isn't part of the room model (a door); `eye` is the camera. The same sum as the
   * walls' shader (wallFadeAmount), so a door fades with its wall.
   */
  fadeAt: (point: THREE.Vector3, eye: THREE.Vector3) => number
  dispose: () => void
}

export const createWallFade = (scene: THREE.Scene, environmentGroup: THREE.Group, requestRender: () => void): WallFade => {
  const uniforms = {
    uWallFadeCenter: { value: new THREE.Vector3() },
    uWallFadeHalf: { value: new THREE.Vector3(1, 1, 1) },
    uWallFadeOn: { value: 0 },
    uWallFadeOpacity: { value: FADED_OPACITY },
    uWallFadeRamp: { value: FADE_RAMP },
    uWallFadeCutDepth: { value: CUT_DEPTH },
    uWallFadeCutShare: { value: CUT_SHARE },
  }
  const patched = new WeakSet<THREE.Material>()
  const ghostGroup = new THREE.Group()
  ghostGroup.name = 'wall-fade-ghosts'
  scene.add(ghostGroup)
  // source mesh -> its ghost, plus the source material the ghost's material was cloned from
  const ghosts = new Map<THREE.Mesh, { ghost: THREE.Mesh; source: THREE.Material | THREE.Material[] }>()

  const patch = (material: THREE.Material, mode: Mode) => {
    if (patched.has(material)) return
    patched.add(material)
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWallFadePos;\nvarying vec3 vWallFadeNormal;')
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvWallFadePos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWallFadeNormal = mat3(modelMatrix) * normal;',
        )
      const apply = mode === 'solid'
        ? 'if (wallFadeAmount() > 0.001) discard;'
        : 'float wallFade = wallFadeAmount();\nif (wallFade <= 0.001) discard;\ngl_FragColor.a *= mix(1.0, uWallFadeOpacity, wallFade);'
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FADE_GLSL}`)
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${apply}`)
    }
    material.customProgramCacheKey = () => `wall-fade-${mode}`
    material.needsUpdate = true
  }

  const ghostMaterialFor = (source: THREE.Material) => {
    const material = source.clone()
    material.transparent = true
    material.depthWrite = false
    patch(material, 'ghost')
    return material
  }
  const disposeGhost = (ghost: THREE.Mesh) => {
    const materials = Array.isArray(ghost.material) ? ghost.material : [ghost.material]
    materials.forEach((material) => material.dispose())
  }

  const sync = () => {
    const seen = new Set<THREE.Mesh>()
    let changed = false
    environmentGroup.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return
      seen.add(child)
      const sourceMaterials = Array.isArray(child.material) ? child.material : [child.material]
      sourceMaterials.forEach((material) => patch(material, 'solid'))
      let entry = ghosts.get(child)
      if (!entry) {
        const ghost = new THREE.Mesh(child.geometry)
        // placed by copying the source's world matrix every frame, never by the scene graph
        ghost.matrixAutoUpdate = false
        ghost.matrixWorldAutoUpdate = false
        ghost.raycast = () => {} // only ever drawn, never picked
        ghost.renderOrder = 10
        ghostGroup.add(ghost)
        entry = { ghost, source: [] }
        ghosts.set(child, entry)
        changed = true
      }
      const { ghost } = entry
      // a new wall/floor style swaps the source's material; follow it
      if (entry.source !== child.material) {
        disposeGhost(ghost)
        ghost.material = Array.isArray(child.material) ? child.material.map(ghostMaterialFor) : ghostMaterialFor(child.material)
        entry.source = child.material
      }
      ghost.geometry = child.geometry
      ghost.matrixWorld.copy(child.matrixWorld)
      ghost.visible = child.visible
      // the Walls: Half / Low cut lives on the source materials
      const ghostMaterials = Array.isArray(ghost.material) ? ghost.material : [ghost.material]
      ghostMaterials.forEach((material, index) => { material.clippingPlanes = sourceMaterials[index]?.clippingPlanes ?? null })
    })
    ghosts.forEach((entry, source) => {
      if (seen.has(source)) return
      ghostGroup.remove(entry.ghost)
      disposeGhost(entry.ghost)
      ghosts.delete(source)
      changed = true
    })
    if (changed) {
      const box = new THREE.Box3().setFromObject(environmentGroup)
      if (!box.isEmpty()) {
        box.getCenter(uniforms.uWallFadeCenter.value)
        box.getSize(uniforms.uWallFadeHalf.value).multiplyScalar(0.5)
      }
    }
  }

  return {
    update: (delta, enabled) => {
      sync()
      const target = enabled ? 1 : 0
      const current = uniforms.uWallFadeOn.value
      if (current !== target) {
        const step = delta * FADE_SPEED
        uniforms.uWallFadeOn.value = Math.abs(target - current) <= step ? target : current + Math.sign(target - current) * step
        requestRender()
      }
    },
    fadeAt: (point, eye) => {
      const on = uniforms.uWallFadeOn.value
      if (on <= 0) return 0
      const centre = uniforms.uWallFadeCenter.value
      const half = uniforms.uWallFadeHalf.value
      // as wallFadeAlong in wallFade.glsl: change one, change the other
      const along = (at: number, middle: number, reach: number, from: number) => {
        const side = Math.sign(from - middle)
        const edge = middle + side * reach
        const past = side * (from - edge)
        const inside = side * (edge - at)
        return inside <= Math.min(CUT_DEPTH, reach * CUT_SHARE * 2) ? THREE.MathUtils.smoothstep(past, 0, FADE_RAMP) : 0
      }
      return Math.max(along(point.x, centre.x, half.x, eye.x), along(point.z, centre.z, half.z, eye.z)) * on
    },
    dispose: () => {
      ghosts.forEach((entry) => disposeGhost(entry.ghost))
      ghosts.clear()
      scene.remove(ghostGroup)
    },
  }
}
