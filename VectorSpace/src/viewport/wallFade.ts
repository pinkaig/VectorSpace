/**
 * @file       wallFade.ts
 * @project    VectorSpace
 * @author     Goh Pin Kai
 * @brief      Fades walls obstructing the camera's view using transparent
 *             ghost meshes while keeping floors and other walls opaque.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/

import * as THREE from 'three'

// How much of a blocking wall stays visible.
const FADED_OPACITY = 0.15
// How far (in metres) past a wall the camera goes before the wall is fully faded.
const FADE_RAMP = 0.6
// How quickly the fade follows the camera mode switching on and off (per second).
const FADE_SPEED = 5

type Mode = 'solid' | 'ghost'

const FADE_GLSL = /* glsl */ `
uniform vec3 uWallFadeCenter;
uniform vec3 uWallFadeHalf;
uniform float uWallFadeOn;
uniform float uWallFadeOpacity;
varying vec3 vWallFadePos;
varying vec3 vWallFadeNormal;
// 0 = the wall is not in the way, 1 = the camera is fully past it.
float wallFadeAmount() {
  vec3 n = normalize(vWallFadeNormal);
  vec2 axis;
  if (abs(n.y) > 0.5) {
    // Flat surfaces: the floor (low down) never fades. A flat surface high up is a wall's top
    // edge, which belongs to the room side it is nearest to.
    float floorTop = uWallFadeCenter.y - uWallFadeHalf.y * 0.5;
    if (vWallFadePos.y < floorTop) return 0.0;
    vec2 edge = abs(vWallFadePos.xz - uWallFadeCenter.xz) / max(uWallFadeHalf.xz, vec2(0.001));
    axis = edge.x > edge.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  } else {
    axis = abs(n.x) > abs(n.z) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  }
  float wall = dot(vWallFadePos.xz, axis);
  float outward = sign(wall - dot(uWallFadeCenter.xz, axis));
  float past = outward * (dot(cameraPosition.xz, axis) - wall);
  return smoothstep(0.0, ${FADE_RAMP.toFixed(2)}, past) * uWallFadeOn;
}
`

export interface WallFade {
  /** Call once per frame before drawing; `enabled` is false while walking or in play. */
  update: (delta: number, enabled: boolean) => void
  dispose: () => void
}

export const createWallFade = (scene: THREE.Scene, environmentGroup: THREE.Group, requestRender: () => void): WallFade => {
  const uniforms = {
    uWallFadeCenter: { value: new THREE.Vector3() },
    uWallFadeHalf: { value: new THREE.Vector3(1, 1, 1) },
    uWallFadeOn: { value: 0 },
    uWallFadeOpacity: { value: FADED_OPACITY },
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
    dispose: () => {
      ghosts.forEach((entry) => disposeGhost(entry.ghost))
      ghosts.clear()
      scene.remove(ghostGroup)
    },
  }
}
