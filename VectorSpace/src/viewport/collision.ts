/**
 * @file       collision.ts
 * @project    VectorSpace
 * @author     Goh Pin Kai
 * @brief      Play mode: the visitor can't walk through the room's walls and pillars, the
 *             exhibits, or the things in the room. Works for every environment and object with
 *             no setup: anything shown is solid.
 *
 *             The visitor is an upright capsule (a stick with rounded ends) RADIUS wide, from
 *             STEP above the floor up to the eyes. After the camera moves, each mesh near it is
 *             searched with its ray index (rayIndex.ts, three-mesh-bvh) for triangles the capsule
 *             overlaps, and the capsule is pushed back out of them, sideways only:
 *               - so the visitor slides along a wall instead of stopping dead
 *               - and the floor never lifts or blocks them (the capsule starts above it, so a
 *                 rug or a low step is walked over)
 *             Triangles are tested in the world, so a moved, turned or stretched object needs
 *             no rebuilding: its index is in its own space and stays good.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import * as THREE from 'three'
import { ExtendedTriangle, type MeshBVH } from 'three-mesh-bvh'
import { indexForRays } from '../content/rayIndex'

/** How wide the visitor is: the closest (metres) they get to a wall or a thing. */
export const RADIUS = 0.3
// the capsule starts this far above the floor: anything lower (a rug, a step) is walked over
const STEP = 0.35
// push-outs per frame: a corner (two walls) needs more than one
const PASSES = 3

export interface CollisionInput {
  environmentGroup: THREE.Group
  objectsGroup: THREE.Group
  // a thing's mesh the visitor may walk through anyway (one left blocking a door, Viewport)
  isPassable?: (mesh: THREE.Mesh) => boolean
}

// shown: it and everything above it visible
const isShown = (object: THREE.Object3D) => {
  for (let item: THREE.Object3D | null = object; item; item = item.parent) if (!item.visible) return false
  return true
}

// see-through (a glass case faded right down, a hidden helper): not solid
const isSeeThrough = (mesh: THREE.Mesh) => {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
  return materials.every((material) => !material || (material.transparent && material.opacity < 0.6))
}

export const createCollision = ({ environmentGroup, objectsGroup, isPassable }: CollisionInput) => {
  const capsule = new THREE.Line3()
  const reach = new THREE.Box3()
  const meshBox = new THREE.Box3()
  const localReach = new THREE.Box3()
  const toLocal = new THREE.Matrix4()
  const worldTriangle = new ExtendedTriangle()
  const onTriangle = new THREE.Vector3()
  const onCapsule = new THREE.Vector3()
  const away = new THREE.Vector3()

  // everything solid: the room's meshes and the shown, non-see-through meshes of the things
  const solidMeshes = () => {
    const meshes: THREE.Mesh[] = []
    const take = (child: THREE.Object3D) => {
      const mesh = child as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry?.attributes.position || !isShown(mesh) || isSeeThrough(mesh)) return
      meshes.push(mesh)
    }
    environmentGroup.traverse(take)
    objectsGroup.traverse((child) => { if (!isPassable?.(child as THREE.Mesh)) take(child) })
    return meshes
  }

  // pushes the capsule sideways out of `mesh`'s triangles it overlaps
  const pushOutOf = (mesh: THREE.Mesh) => {
    const geometry = mesh.geometry
    // models are indexed when they load (modelCache.ts, environments.ts); a primitive is
    // indexed the first time it's met (it's a handful of triangles)
    if (!geometry.boundsTree) indexForRays(mesh)
    if (!geometry.boundsTree) return false
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    // far away: skip it without searching
    meshBox.copy(geometry.boundingBox!).applyMatrix4(mesh.matrixWorld)
    if (!meshBox.intersectsBox(reach)) return false
    toLocal.copy(mesh.matrixWorld).invert()
    localReach.copy(reach).applyMatrix4(toLocal)
    let pushed = false
    ;(geometry.boundsTree as MeshBVH).shapecast({
      intersectsBounds: (box) => box.intersectsBox(localReach),
      intersectsTriangle: (triangle) => {
        worldTriangle.a.copy(triangle.a).applyMatrix4(mesh.matrixWorld)
        worldTriangle.b.copy(triangle.b).applyMatrix4(mesh.matrixWorld)
        worldTriangle.c.copy(triangle.c).applyMatrix4(mesh.matrixWorld)
        worldTriangle.needsUpdate = true
        const distance = worldTriangle.closestPointToSegment(capsule, onTriangle, onCapsule)
        if (distance >= RADIUS) return false
        // out the way the capsule is from the triangle, across the floor only
        away.subVectors(onCapsule, onTriangle).setY(0)
        // touching it (walked right into a thin wall in one frame): out the way it faces
        if (away.lengthSq() < 1e-10) worldTriangle.getNormal(away).setY(0)
        if (away.lengthSq() < 1e-10) return false // a top or an underside, not a side: never in the way
        away.normalize().multiplyScalar(RADIUS - distance)
        capsule.start.add(away)
        capsule.end.add(away)
        pushed = true
        return false
      },
    })
    return pushed
  }

  /**
   * Moves `position` (the visitor's eye) out of any wall or thing it has walked into, across the
   * floor only. `floorY`: the height of the floor walked on. Returns true when it moved.
   */
  const resolve = (position: THREE.Vector3, floorY: number) => {
    const bottom = floorY + STEP
    capsule.start.set(position.x, bottom, position.z)
    capsule.end.set(position.x, Math.max(position.y, bottom + 0.01), position.z)
    const meshes = solidMeshes()
    for (let pass = 0; pass < PASSES; pass += 1) {
      reach.setFromPoints([capsule.start, capsule.end]).expandByScalar(RADIUS)
      let pushed = false
      for (const mesh of meshes) if (pushOutOf(mesh)) pushed = true
      if (!pushed) break
    }
    const moved = capsule.start.x !== position.x || capsule.start.z !== position.z
    position.x = capsule.start.x
    position.z = capsule.start.z
    return moved
  }

  return { resolve }
}

export type Collision = ReturnType<typeof createCollision>
