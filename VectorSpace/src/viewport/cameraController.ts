/**
 * @file       cameraController.ts
 * @project    Spatial Experience Builder
 * @author     Goh Pin Kai
 * @brief      Manages 3D camera positioning, orientation, and navigation,
 *             including orbit controls, view snapping, object framing,
 *             perspective and orthographic projections, and visitor
 *             walk movement with sprinting and ground-lock support.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import * as THREE from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { CameraPose } from '../project/model'
import { upFor } from './editing/viewSnap'
import { getVerticalDirection, getWalkDirection, MIN_FLY_HEIGHT, SPRINT_MULTIPLIER, WALK_SPEED } from './viewportTypes'

export interface CameraOrientation {
  yaw: number
  pitch: number
}

export const getCameraPose = (camera: THREE.PerspectiveCamera): CameraPose => {
  const forward = camera.getWorldDirection(new THREE.Vector3())
  const target = camera.position.clone().add(forward.multiplyScalar(6))
  return {
    position: [camera.position.x, camera.position.y, camera.position.z],
    target: [target.x, target.y, target.z],
  }
}

export const applyCameraPose = (
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  pose: CameraPose,
): CameraOrientation => {
  // Poses are always stored Y-up; clear any up left behind by an OctaOrb top/bottom/roll view.
  camera.up.set(0, 1, 0)
  camera.position.set(...pose.position)
  const target = new THREE.Vector3(...pose.target)
  camera.lookAt(target)
  controls.target.copy(target)
  controls.update()
  const forward = target.clone().sub(camera.position).normalize()
  return {
    yaw: Math.atan2(-forward.x, -forward.z),
    pitch: Math.asin(THREE.MathUtils.clamp(forward.y, -1, 1)),
  }
}

// Reorients the camera to look along `direction` with the given `up`, keeping the
// current distance from and pivot around controls.target — shared by every OctaOrb /
// axis-indicator / Home interaction so they all preserve the current zoom level.
export const applyViewOrientation = (
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  direction: THREE.Vector3,
  up: THREE.Vector3,
): CameraOrientation => {
  const distance = camera.position.distanceTo(controls.target)
  camera.up.copy(up)
  camera.position.copy(controls.target).addScaledVector(direction, distance)
  camera.lookAt(controls.target)
  controls.update()
  const forward = controls.target.clone().sub(camera.position).normalize()
  return {
    yaw: Math.atan2(-forward.x, -forward.z),
    pitch: Math.asin(THREE.MathUtils.clamp(forward.y, -1, 1)),
  }
}

// Breathing room around a framed object, so its silhouette doesn't touch the viewport edges.
const FRAME_PADDING = 1.25

// Moves the orbit pivot to `object`'s centre and dollies in/out until its bounding
// sphere fits the view, keeping the current viewing direction and up (so a snapped or
// rolled view survives) — the F "focus selected" shortcut. Fits against the narrower of
// the vertical/horizontal FOV, and the ortho camera derives its frustum from this same
// distance (syncOrthoCamera), so it frames correctly in both projections.
// Returns false when the object has no geometry yet (e.g. a model still loading).
export const frameObject = (
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  object: THREE.Object3D,
): boolean => {
  const box = new THREE.Box3().setFromObject(object)
  return frameBox(camera, controls, box)
}

// Same fit as frameObject, for an arbitrary world-space box — the "Whole room" (H)
// control frames the environment plus every authored object this way.
export const frameBox = (
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  box: THREE.Box3,
): boolean => {
  if (box.isEmpty()) return false
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  const halfVertical = THREE.MathUtils.degToRad(camera.fov / 2)
  const halfHorizontal = Math.atan(Math.tan(halfVertical) * camera.aspect)
  const fitDistance = (Math.max(sphere.radius, 0.01) * FRAME_PADDING) / Math.sin(Math.min(halfVertical, halfHorizontal))
  const distance = THREE.MathUtils.clamp(fitDistance, controls.minDistance, controls.maxDistance)
  const direction = camera.position.clone().sub(controls.target).normalize()
  controls.target.copy(sphere.center)
  camera.position.copy(sphere.center).addScaledVector(direction, distance)
  camera.lookAt(controls.target)
  controls.update()
  return true
}

// Breathing room around the room's floor plan in the Top view.
const PLAN_PADDING = 1.12

// The Top view of a room follows the room map's floor plan and fits the room's bounding box to the viewport
export const frameFloorPlan = (
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  box: THREE.Box3,
): boolean => {
  if (box.isEmpty()) return false
  const size = box.getSize(new THREE.Vector3())
  const centre = box.getCenter(new THREE.Vector3())
  const halfHeight = Math.max(size.z / 2, size.x / 2 / camera.aspect, 0.5) * PLAN_PADDING
  const distance = THREE.MathUtils.clamp(
    halfHeight / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) + size.y,
    controls.minDistance,
    controls.maxDistance,
  )
  controls.target.set(centre.x, box.min.y, centre.z)
  camera.up.set(0, 0, -1)
  camera.position.set(centre.x, box.min.y + distance, centre.z)
  camera.lookAt(controls.target)
  controls.update()
  return true
}

// The Front and Side views of a room: the room's face as seen from `direction` (level, from
// the camera toward the room's middle) fits the viewport, centred, with the same breathing room
// as the Top view. Without this the view kept the old pivot on the floor, so the room sat in
// the top half of the view.
export const frameFaceView = (
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  box: THREE.Box3,
  direction: THREE.Vector3,
): boolean => {
  if (box.isEmpty()) return false
  const size = box.getSize(new THREE.Vector3())
  const centre = box.getCenter(new THREE.Vector3())
  const flat = new THREE.Vector3(direction.x, 0, direction.z).normalize()
  // how wide the room looks from this side, and how deep it goes away from the camera
  const across = Math.abs(flat.z) * size.x + Math.abs(flat.x) * size.z
  const depth = Math.abs(flat.x) * size.x + Math.abs(flat.z) * size.z
  const halfHeight = Math.max(size.y / 2, across / 2 / camera.aspect, 0.5) * PLAN_PADDING
  const distance = THREE.MathUtils.clamp(
    halfHeight / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) + depth / 2,
    controls.minDistance,
    controls.maxDistance,
  )
  controls.target.copy(centre)
  camera.position.copy(centre).addScaledVector(flat, distance)
  camera.lookAt(controls.target)
  controls.update()
  return true
}

// Moves the camera toward (factor < 1) or away from (factor > 1) the orbit pivot along the
// current view direction — the +/- zoom buttons. Clamped to the controls' distance limits.
export const dollyBy = (
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  factor: number,
): void => {
  const offset = camera.position.clone().sub(controls.target)
  const distance = THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance)
  camera.position.copy(controls.target).addScaledVector(offset.normalize(), distance)
  controls.update()
}

// How far off the pole a straight-down/up view is tipped when handed back to OrbitControls.
// Must stay well above Spherical.makeSafe's 1e-6 clamp so theta stays well-defined.
const ORBIT_POLE_TILT = 1e-3

// OrbitControls caches its "which way is up" frame from camera.up once, at construction,
// so it always orbits in world Y-up space. OctaOrb's top/bottom snaps and roll arrows swap
// camera.up to something else, and orbiting in Y-up space while lookAt uses that other up
// goes degenerate as soon as the view swings parallel to it (the camera flips / rolls wildly).
// Call this when an orbit drag starts: it restores world Y-up and, for a straight-down/up
// view, tips the camera a hair off the pole on the side that keeps what's currently "up"
// on screen, so the drag starts from the same picture the user was looking at.
export const realignOrbitUp = (
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
): void => {
  if (camera.up.y > 0.999999) return
  const offset = camera.position.clone().sub(controls.target)
  const distance = offset.length()
  const direction = offset.normalize()
  if (Math.abs(direction.y) > 0.999) {
    const screenUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
    const horizontal = new THREE.Vector3(screenUp.x, 0, screenUp.z).normalize()
    // With Y-up, screen-up above the target points away from the camera's horizontal
    // offset, and below the target it points toward it.
    const pole = Math.sign(direction.y)
    direction
      .copy(horizontal)
      .multiplyScalar(-pole * Math.sin(ORBIT_POLE_TILT))
      .setY(pole * Math.cos(ORBIT_POLE_TILT))
  }
  camera.up.set(0, 1, 0)
  camera.position.copy(controls.target).addScaledVector(direction, distance)
  camera.lookAt(controls.target)
}

// How long the View buttons take to swing the camera to a new view.
const GLIDE_SECONDS = 0.6

interface OrbitState {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  up: THREE.Vector3
  target: THREE.Vector3
}

const readOrbitState = (camera: THREE.PerspectiveCamera, controls: OrbitControls): OrbitState => ({
  position: camera.position.clone(),
  quaternion: camera.quaternion.clone(),
  up: camera.up.clone(),
  target: controls.target.clone(),
})

const writeOrbitState = (camera: THREE.PerspectiveCamera, controls: OrbitControls, state: OrbitState) => {
  camera.position.copy(state.position)
  camera.quaternion.copy(state.quaternion)
  camera.up.copy(state.up)
  controls.target.copy(state.target)
}

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

export interface CameraGlide {
  /** Runs `jump` (any instant camera move), then swings the camera there smoothly instead. */
  start: (jump: () => void) => void
  /** Advances the glide; returns true while it is running (OrbitControls must not update then). */
  update: () => boolean
  /** Stops where it is, e.g. when the user grabs the camera. */
  cancel: () => void
}

// Swings the orbit camera from where it is to where an instant move would have put it: the
// view direction turns (quaternion slerp) around a pivot that slides, at an eased distance.
export const createCameraGlide = (camera: THREE.PerspectiveCamera, controls: OrbitControls): CameraGlide => {
  let glide: { from: OrbitState; to: OrbitState; fromDistance: number; toDistance: number; startedAt: number } | null = null
  const forward = new THREE.Vector3()
  return {
    start: (jump) => {
      const from = readOrbitState(camera, controls)
      jump()
      const to = readOrbitState(camera, controls)
      writeOrbitState(camera, controls, from)
      glide = {
        from,
        to,
        fromDistance: from.position.distanceTo(from.target),
        toDistance: to.position.distanceTo(to.target),
        startedAt: performance.now(),
      }
    },
    update: () => {
      if (!glide) return false
      const { from, to } = glide
      const t = Math.min((performance.now() - glide.startedAt) / (GLIDE_SECONDS * 1000), 1)
      if (t >= 1) {
        writeOrbitState(camera, controls, to)
        glide = null
        controls.update()
        return false
      }
      const k = easeInOutCubic(t)
      controls.target.lerpVectors(from.target, to.target, k)
      camera.quaternion.slerpQuaternions(from.quaternion, to.quaternion, k)
      const distance = THREE.MathUtils.lerp(glide.fromDistance, glide.toDistance, k)
      forward.set(0, 0, -1).applyQuaternion(camera.quaternion)
      camera.position.copy(controls.target).addScaledVector(forward, -distance)
      // hand the final up over halfway, so a drag mid-glide orbits sensibly
      camera.up.copy(k < 0.5 ? from.up : to.up)
      return true
    },
    cancel: () => { glide = null },
  }
}

export const snapCameraTo = (
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  direction: THREE.Vector3,
): CameraOrientation => applyViewOrientation(camera, controls, direction, upFor(direction))

// Orthographic camera mirrors the perspective camera's live position/rotation every
// frame, only swapping the projection — so toggling projection never requires
// re-binding OrbitControls or any interaction/raycasting code to a different camera type.
export const syncOrthoCamera = (
  perspective: THREE.PerspectiveCamera,
  ortho: THREE.OrthographicCamera,
  target: THREE.Vector3,
): void => {
  const distance = Math.max(perspective.position.distanceTo(target), 0.01)
  const halfHeight = distance * Math.tan(THREE.MathUtils.degToRad(perspective.fov / 2))
  const halfWidth = halfHeight * perspective.aspect
  ortho.left = -halfWidth
  ortho.right = halfWidth
  ortho.top = halfHeight
  ortho.bottom = -halfHeight
  ortho.near = perspective.near
  ortho.far = perspective.far
  ortho.position.copy(perspective.position)
  ortho.quaternion.copy(perspective.quaternion)
  ortho.updateProjectionMatrix()
}

export interface WalkCameraOptions {
  // Run simulation only: pins the camera's Y to this eye height every frame instead of
  // using keys 'X' and 'C' fly the camera up/down, so the visitor's walk stays ground-locked instead
  // of floating or flying. Editor walk-mode preview keeps free fly (in interactionController's VERTICAL_KEYS)
  groundLocked: boolean
  eyeHeight: number
  // Play mode's on-screen joystick, each axis -1..1, added to the keys. A part-pushed
  // stick walks slower; keys (and a full push) walk at full speed.
  joystick?: { x: number; z: number }
}

export const updateWalkCamera = (
  camera: THREE.PerspectiveCamera,
  pressedKeys: Iterable<string>,
  delta: number,
  yaw: number,
  { groundLocked, eyeHeight, joystick }: WalkCameraOptions,
): void => {
  const keys = getWalkDirection(pressedKeys)
  const dx = keys.x + (joystick?.x ?? 0)
  const dz = keys.z + (joystick?.z ?? 0)
  const isSprinting = Array.from(pressedKeys).some((key) => key === 'ShiftLeft' || key === 'ShiftRight')
  const speed = isSprinting ? WALK_SPEED * SPRINT_MULTIPLIER : WALK_SPEED
  if (dx !== 0 || dz !== 0) {
    // never faster than one key's worth, but a small joystick push stays small
    const length = Math.max(1, Math.hypot(dx, dz))
    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))
    const step = (speed * delta) / length
    camera.position.addScaledVector(forward, dz * step)
    camera.position.addScaledVector(right, dx * step)
  }
  if (groundLocked) {
    camera.position.y = eyeHeight
    return
  }
  const dy = getVerticalDirection(pressedKeys)
  if (dy !== 0) camera.position.y = Math.max(MIN_FLY_HEIGHT, camera.position.y + dy * speed * delta)
}
