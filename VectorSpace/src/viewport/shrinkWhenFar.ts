/**
 * @file       shrinkWhenFar.ts
 * @project    VectorSpace
 * @author     Goh Pin Kai
 * @brief      Screen-sized labels (door labels, zone names, the teacher's markers) keep one size
 *             on screen at any zoom, which is right up close. Zoomed far out, though, the room
 *             shrinks and they don't, until they cover the whole room. With this a label keeps
 *             its full size while the camera is within FULL_SIZE_WITHIN metres of it, and past
 *             that shrinks with the distance, as the room does.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import * as THREE from 'three'

/** A label is its full size while the camera is this close (metres); a room's width or so. */
export const FULL_SIZE_WITHIN = 16

const labelAt = new THREE.Vector3()
const cameraAt = new THREE.Vector3()

/**
 * Makes a screen-sized sprite (sizeAttenuation off) shrink once the camera is further than
 * `within` metres away. Its scale as given now is its full size. Done just before each draw, so
 * it is always right for the camera drawing it; clicks on it use the same size.
 */
export const shrinkWhenFar = (sprite: THREE.Sprite, within = FULL_SIZE_WITHIN) => {
  const full = sprite.scale.clone()
  sprite.onBeforeRender = (_renderer, _scene, camera) => {
    // an orthographic view has no distance: it keeps its size
    const shrink = (camera as THREE.PerspectiveCamera).isPerspectiveCamera
      ? Math.min(1, within / Math.max(1e-3, sprite.getWorldPosition(labelAt).distanceTo(cameraAt.setFromMatrixPosition(camera.matrixWorld))))
      : 1
    if (sprite.scale.x === full.x * shrink && sprite.scale.y === full.y * shrink) return
    sprite.scale.set(full.x * shrink, full.y * shrink, full.z)
    sprite.updateMatrixWorld() // this draw uses the new size
  }
  return sprite
}
