/**
 * @file       tryItView.ts
 * @project    VectorSpace
 * @author     Chloe Lau Rey En
 * @brief      Try it's camera: a front view that fits the thing (or a zone's things) in the middle of the
 *             screen, and a cut-away of any wall, pillar or door standing between that view and the thing.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/

import * as THREE from 'three'
import type { CameraPose } from '../project/model'

// a little from above, so the floor under the thing shows
const LOOK_DOWN = THREE.MathUtils.degToRad(15)
// room round the thing's edges
const PADDING = 1.1

/** Where Try it looks from: in front of the things, just far enough back that every corner of them fits, with their middle in the middle of the screen. */
export const frontViewOf = (things: readonly THREE.Object3D[], camera: THREE.PerspectiveCamera): CameraPose | null => {
  const box = new THREE.Box3()
  things.forEach((thing) => box.expandByObject(thing))
  if (box.isEmpty()) return null
  const centre = box.getCenter(new THREE.Vector3())
  // one thing: the way it faces; a zone's things: the side you're looking from now
  const front = things.length === 1 ? things[0].getWorldDirection(new THREE.Vector3()) : camera.position.clone().sub(centre)
  front.setY(0)
  if (front.lengthSq() < 1e-6) front.set(0, 0, 1)
  front.normalize()
  const back = front.multiplyScalar(Math.cos(LOOK_DOWN)).setY(Math.sin(LOOK_DOWN)) // from the thing towards the camera
  const right = new THREE.Vector3().crossVectors(back, new THREE.Vector3(0, 1, 0)).normalize()
  const up = new THREE.Vector3().crossVectors(right, back).normalize()
  const tanUp = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  const tanAcross = tanUp * camera.aspect
  // each corner of the box needs the camera this far back to stay on screen; take the furthest
  let distance = 0
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    const corner = new THREE.Vector3(x, y, z).sub(centre)
    const towards = corner.dot(back)
    distance = Math.max(distance, towards + (Math.abs(corner.dot(right)) * PADDING) / tanAcross, towards + (Math.abs(corner.dot(up)) * PADDING) / tanUp, towards + 0.5)
  }
  const position = centre.clone().addScaledVector(back, distance)
  return { position: [position.x, position.y, position.z], target: [centre.x, centre.y, centre.z] }
}

/**
 * Cuts away the room (walls, pillars, doors) between `pose`'s camera and the middle of the things, so nothing hides them.
 * The floor stays. The room reloads when Try it ends, which puts everything back.
 */
export const cutAwayInFront = (parts: readonly THREE.Object3D[], things: readonly THREE.Object3D[], pose: CameraPose, floorY: number) => {
  const box = new THREE.Box3()
  things.forEach((thing) => box.expandByObject(thing))
  if (box.isEmpty()) return
  const eye = new THREE.Vector3(...pose.position)
  const centre = box.getCenter(new THREE.Vector3())
  const forward = centre.clone().sub(eye).normalize()
  const inFront = new THREE.Plane().setFromNormalAndCoplanarPoint(forward, centre) // negative side: nearer the camera than the things' middle
  const aboveFloor = new THREE.Plane(new THREE.Vector3(0, -1, 0), floorY + 0.02) // negative side: above the floor
  parts.forEach((part) => part.traverse((child) => {
    const material = (child as THREE.Mesh | THREE.Sprite).material as THREE.Material | THREE.Material[] | undefined
    if (!material) return
    const materials = Array.isArray(material) ? material : [material]
    materials.forEach((item) => {
      item.clippingPlanes = [inFront, aboveFloor]
      item.clipIntersection = true // only what's both in front and above the floor goes
      item.needsUpdate = true
    })
  }))
}