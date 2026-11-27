/**
 * @file       rayIndex.ts
 * @project    VectorSpace
 * @author     Goh Pin Kai
 * @brief      Fast ray tests on big models (three-mesh-bvh). By default three.js tests a ray
 *             against EVERY triangle of a mesh; a room model is one mesh of 50,000-390,000
 *             triangles, so the tour's sight lines (playMovement.ts) took 1-10 ms per ray and
 *             froze the page. An index (a "bounds tree") built once when a room loads lets each
 *             ray only test the triangles near it: about 0.01 ms per ray.
 *
 *             Importing this file switches it on for every mesh: a mesh with an index uses it,
 *             a mesh without one is tested the normal way, so nothing else has to change.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import * as THREE from 'three'
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh'

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree
THREE.Mesh.prototype.raycast = acceleratedRaycast

/** Builds the ray index for every mesh in `object` that doesn't have one yet (a room as it loads). */
export const indexForRays = (object: THREE.Object3D) => {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (mesh.isMesh && mesh.geometry?.attributes.position && !mesh.geometry.boundsTree) mesh.geometry.computeBoundsTree()
  })
}

/** Frees the ray indexes in `object` (a room being unloaded). */
export const freeRayIndex = (object: THREE.Object3D) => {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (mesh.isMesh && mesh.geometry?.boundsTree) mesh.geometry.disposeBoundsTree()
  })
}
