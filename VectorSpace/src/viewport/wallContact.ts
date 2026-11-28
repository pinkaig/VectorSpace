/**
 * @file       wallContact.ts
 * @project    VectorSpace
 * @author     Goh Pin Kai
 * @brief      Whether a thing's space would cut into the room's walls (or pillars, or anything
 *             else the room model is made of), for the editor's placing rules (placementRules.ts):
 *             a thing may not be placed or moved through a wall, as visitors can't walk through
 *             one in Play (collision.ts).
 *
 *             A room's walls are often one mesh, whose box is the whole room, so boxes can't be
 *             compared: the wall TRIANGLES near the thing are tested instead, found quickly with
 *             each mesh's index (rayIndex.ts, three-mesh-bvh), as collision.ts does.
 *
 *             A small thing can sit wholly INSIDE a pillar or a thick wall without touching any of
 *             its surfaces, so its middle is also tested: looking out from inside a solid, the
 *             first surface met in any direction is seen from its back. If most of a few
 *             directions meet a back first, the thing is inside.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'
import { indexForRays } from '../content/rayIndex'

/** Whether a box (world space) cuts into, or sits inside, the room's walls: see createWallContact. */
export type WallContact = (box: THREE.Box3) => boolean

// the directions looked in from a thing's middle: the four sideways ones and up (not down, where
// the floor is). Inside a solid when at least INSIDE_VOTES of them meet a surface's back first, so
// a thin one-sided wall seen from behind (one direction) doesn't count.
const LOOK = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0)]
const INSIDE_VOTES = 3

/** Tests boxes against the room model in `environmentGroup` (whatever is loaded at the time). */
export const createWallContact = (environmentGroup: THREE.Group): WallContact => {
  const meshBox = new THREE.Box3()
  const localBox = new THREE.Box3()
  const toLocal = new THREE.Matrix4()
  const worldTriangle = new THREE.Triangle()

  const meshes = (): THREE.Mesh[] => {
    const found: THREE.Mesh[] = []
    environmentGroup.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (!mesh.isMesh || !mesh.visible) return
      if (!mesh.geometry.boundsTree) indexForRays(mesh)
      if (mesh.geometry.boundsTree) found.push(mesh)
    })
    return found
  }

  // the first surface met looking from `point` along `direction` (world): whether it is seen from
  // its back (null: nothing that way)
  const localRay = new THREE.Ray()
  const localDirection = new THREE.Vector3()
  const hitPoint = new THREE.Vector3()
  const firstSeenFromBehind = (all: THREE.Mesh[], point: THREE.Vector3, direction: THREE.Vector3): boolean | null => {
    let nearest = Infinity
    let behind: boolean | null = null
    for (const mesh of all) {
      toLocal.copy(mesh.matrixWorld).invert()
      localRay.origin.copy(point).applyMatrix4(toLocal)
      localDirection.copy(direction).transformDirection(toLocal) // unit length, in the mesh's space
      localRay.direction.copy(localDirection)
      const hit = (mesh.geometry.boundsTree as MeshBVH).raycastFirst(localRay, THREE.DoubleSide)
      if (!hit?.face) continue
      const distance = hitPoint.copy(hit.point).applyMatrix4(mesh.matrixWorld).distanceTo(point)
      if (distance >= nearest) continue
      nearest = distance
      behind = hit.face.normal.dot(localDirection) > 0 // facing the same way as the look: its back
    }
    return behind
  }

  return (box: THREE.Box3) => {
    if (box.isEmpty()) return false
    environmentGroup.updateMatrixWorld()
    // wholly inside a pillar or a thick wall
    const all = meshes()
    const middle = box.getCenter(new THREE.Vector3())
    if (LOOK.filter((direction) => firstSeenFromBehind(all, middle, direction) === true).length >= INSIDE_VOTES) return true
    let hit = false
    environmentGroup.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (hit || !mesh.isMesh || !mesh.visible) return
      const geometry = mesh.geometry
      if (!geometry.boundsTree) indexForRays(mesh)
      if (!geometry.boundsTree) return
      if (!geometry.boundingBox) geometry.computeBoundingBox()
      // far away: skip it without searching
      meshBox.copy(geometry.boundingBox!).applyMatrix4(mesh.matrixWorld)
      if (!meshBox.intersectsBox(box)) return
      toLocal.copy(mesh.matrixWorld).invert()
      localBox.copy(box).applyMatrix4(toLocal) // a little bigger than the box when turned: only narrows the search
      ;(geometry.boundsTree as MeshBVH).shapecast({
        intersectsBounds: (bounds) => bounds.intersectsBox(localBox),
        intersectsTriangle: (triangle) => {
          worldTriangle.a.copy(triangle.a).applyMatrix4(mesh.matrixWorld)
          worldTriangle.b.copy(triangle.b).applyMatrix4(mesh.matrixWorld)
          worldTriangle.c.copy(triangle.c).applyMatrix4(mesh.matrixWorld)
          if (box.intersectsTriangle(worldTriangle)) hit = true
          return hit // true stops the search
        },
      })
    })
    return hit
  }
}
