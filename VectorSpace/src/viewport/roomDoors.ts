/**
 * @file       roomDoors.ts
 * @project    VectorSpace
 * @author     Goh Pin Kai
 * @brief
 *             Adds doors on walls connected to adjacent rooms (doorsFor).
 *             Each door shows the next room's name and allows navigation
 *             in both Editor and Play mode.
 *             
 *             Door positions are calculated automatically (findDoorway)
 *             based on wall openings and room layout. If no opening exists,
 *             the door is placed at the wall's center.
 *             The entry position is set just inside the door, facing the room.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { CameraPose } from '../project/model'
import { resolveEnvironmentUrl } from '../content/environments'
import { shrinkWhenFar } from './shrinkWhenFar'
import { FADED_OPACITY } from './wallFade'

export type DoorSide = 'north' | 'east' | 'south' | 'west'

/** A door on one side of the room, to the room beside it. */
export type RoomDoor = { side: DoorSide; sceneId: string; label: string }

// The door model (src/content/env/door.glb, bundled like the rooms): 2.5 m wide, 3 m tall
// (the rooms' wall height) and 16 cm thick, so it fills the rooms' doorways.
const DOOR_MODEL_URL = 'env/door.glb'
const DOOR_WIDTH = 2.5
const DOOR_HEIGHT = 3
const DOOR_DEPTH = 0.16
// where there is no wall to set it into, the door stands this far inside the room's edge
const OPEN_INSET = 0.05
// finding the doorway: rays this far apart along the wall, at this height above the floor,
// each looking this deep into the room for the wall; a gap at least this wide is a doorway
const SAMPLE_STEP = 0.15
const MAX_SAMPLES = 160
const RAY_HEIGHT = 1
const WALL_BAND = 1
const MIN_DOORWAY = 0.7
// where a visitor arrives through a door: this far in, looking this far ahead
const ARRIVE_IN = 1.6
const LOOK_AHEAD = 5
const LABEL_HEIGHT = 0.045
const LABEL_RISE = DOOR_HEIGHT + 0.45

const GREEN = '#2e8b57'
const INK = '#1e1b3a'
// a hovered door: its label filled, the door see-through and tinted
const HOVER_FILL = '#dff3e7'
const GREEN_DARK = '#1f6b41'
const HOVER_TINT = '#9fc9c0'

// the unit step into the room from each side's wall
const INWARD: Record<DoorSide, [number, number]> = {
  north: [0, 1],
  south: [0, -1],
  east: [-1, 0],
  west: [1, 0],
}

/** Where a door stands: on the floor in the doorway, and the step into the room from it. */
export type Doorway = { point: THREE.Vector3; inward: THREE.Vector3 }

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/**
 * The doorway on one side of a room. room: the loaded environment (null for an empty room);
 * bounds: its outline. Rays cross the wall from both sides at each step along it (from both
 * sides, so a wall drawn one-sided still counts); where neither meets anything is open.
 */
export const findDoorway = (room: THREE.Object3D | null, bounds: THREE.Box3, side: DoorSide): Doorway => {
  const [ix, iz] = INWARD[side]
  const inward = new THREE.Vector3(ix, 0, iz)
  const runsAlongX = side === 'north' || side === 'south'
  const from = runsAlongX ? bounds.min.x : bounds.min.z
  const to = runsAlongX ? bounds.max.x : bounds.max.z
  const edge = side === 'north' ? bounds.min.z : side === 'south' ? bounds.max.z : side === 'east' ? bounds.max.x : bounds.min.x
  const middle = (from + to) / 2
  const height = bounds.min.y + RAY_HEIGHT
  // a point `along` the wall, `depth` in from the room's edge
  const at = (along: number, depth: number, y = height) =>
    runsAlongX ? new THREE.Vector3(along, y, edge + iz * depth) : new THREE.Vector3(edge + ix * depth, y, along)

  if (!room) return { point: at(middle, OPEN_INSET, 0), inward }

  // the rays only ever meet triangles in a thin strip along this wall, so they are cast at
  // just those (one pass over the room) rather than at the whole room, ray after ray
  const near = new THREE.Box3()
    .expandByPoint(at(from - 0.1, -0.1, height - 0.01))
    .expandByPoint(at(to + 0.1, WALL_BAND + 0.1, height + 0.01))
  const strip = trianglesIn(room, near)
  if (!strip) return { point: at(middle, OPEN_INSET, 0), inward }

  const count = Math.max(1, Math.min(MAX_SAMPLES, Math.ceil((to - from) / SAMPLE_STEP)))
  const step = (to - from) / count
  const ray = new THREE.Raycaster()
  ray.far = WALL_BAND + 0.05
  const outward = inward.clone().negate()
  const open: boolean[] = []
  // how deep the wall's middle is, from the room's edge, wherever a wall was met
  const wallMiddles: number[] = []
  for (let index = 0; index < count; index += 1) {
    const along = from + (index + 0.5) * step
    ray.set(at(along, -0.05), inward)
    const outerFace = ray.intersectObject(strip, false)[0]
    ray.set(at(along, WALL_BAND), outward)
    const innerFace = ray.intersectObject(strip, false)[0]
    if (!outerFace && !innerFace) {
      open.push(true)
      continue
    }
    open.push(false)
    const outer = outerFace ? outerFace.distance - 0.05 : null
    const inner = innerFace ? WALL_BAND - innerFace.distance : null
    wallMiddles.push(outer !== null && inner !== null ? (outer + inner) / 2 : (outer ?? inner)!)
  }
  strip.geometry.dispose()
  ;(strip.material as THREE.Material).dispose()

  // nothing on this side at all (no wall there): the middle, at the edge
  if (wallMiddles.length === 0) return { point: at(middle, OPEN_INSET, 0), inward }
  const depth = median(wallMiddles)

  // the gaps wide enough to walk through; the one nearest the middle of the side wins
  let best: number | null = null
  for (let start = 0; start < count; ) {
    if (!open[start]) {
      start += 1
      continue
    }
    let end = start
    while (end + 1 < count && open[end + 1]) end += 1
    const width = (end - start + 1) * step
    const centre = from + ((start + end + 1) / 2) * step
    if (width >= MIN_DOORWAY && (best === null || Math.abs(centre - middle) < Math.abs(best - middle))) best = centre
    start = end + 1
  }
  // a wall with no doorway: against its inside, in the middle
  return best === null
    ? { point: at(middle, depth + 0.15, 0), inward }
    : { point: at(best, depth, 0), inward }
}

/**
 * The room's triangles that reach into `box`, in world space, as one two-sided mesh (null
 * if there are none). Two-sided, so a wall drawn with one face is still met from behind.
 */
const trianglesIn = (room: THREE.Object3D, box: THREE.Box3): THREE.Mesh | null => {
  room.updateMatrixWorld(true)
  const kept: number[] = []
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  const triangle = new THREE.Box3()
  const meshBox = new THREE.Box3()
  room.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (!mesh.isMesh || !mesh.visible) return
    const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined
    if (!position) return
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    // a whole mesh away from the wall (most furniture) is skipped without looking inside
    if (!meshBox.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld).intersectsBox(box)) return
    const index = mesh.geometry.getIndex()
    const corners = index ? index.count : position.count
    for (let i = 0; i + 2 < corners; i += 3) {
      const [ia, ib, ic] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2]
      a.fromBufferAttribute(position, ia).applyMatrix4(mesh.matrixWorld)
      b.fromBufferAttribute(position, ib).applyMatrix4(mesh.matrixWorld)
      c.fromBufferAttribute(position, ic).applyMatrix4(mesh.matrixWorld)
      if (!triangle.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c).intersectsBox(box)) continue
      kept.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
    }
  })
  if (kept.length === 0) return null
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(kept, 3))
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
}

/** Where a visitor stands after coming in through a doorway: a step in, facing the room. */
export const entrancePose = ({ point, inward }: Doorway): CameraPose => {
  const stand = point.clone().addScaledVector(inward, ARRIVE_IN)
  const look = stand.clone().addScaledVector(inward, LOOK_AHEAD)
  return { position: [stand.x, 1.6, stand.z], target: [look.x, 1.6, look.z] }
}

/**
 * Where a visit starts when nobody came in through a door: the middle of the room, facing the
 * way the start view faces (looking north if the start view looks straight down).
 */
export const centrePose = (bounds: THREE.Box3, start: CameraPose): CameraPose => {
  const centre = bounds.getCenter(new THREE.Vector3())
  const facing = new THREE.Vector3(start.target[0] - start.position[0], 0, start.target[2] - start.position[2])
  if (facing.lengthSq() < 1e-6) facing.set(0, 0, -1)
  facing.normalize()
  return {
    position: [centre.x, 1.6, centre.z],
    target: [centre.x + facing.x * LOOK_AHEAD, 1.6, centre.z + facing.z * LOOK_AHEAD],
  }
}

// just the room's name: "Fossil lab"
const labelText = (door: RoomDoor) => door.label

// A label's picture: white with a green ring, or (hovered) filled light green.
const labelTexture = (text: string, hovered: boolean) => {
  const font = '700 16px system-ui, sans-serif'
  const measure = document.createElement('canvas').getContext('2d')!
  measure.font = font
  const width = Math.ceil(measure.measureText(text).width) + 40
  const height = 36
  const canvas = document.createElement('canvas')
  canvas.width = width * 2
  canvas.height = height * 2
  const ctx = canvas.getContext('2d')!
  ctx.scale(2, 2)
  ctx.beginPath()
  ctx.roundRect(1.5, 1.5, width - 3, height - 3, (height - 3) / 2)
  ctx.fillStyle = hovered ? HOVER_FILL : '#ffffff'
  ctx.fill()
  ctx.lineWidth = 2.5
  ctx.strokeStyle = GREEN
  ctx.stroke()
  ctx.fillStyle = hovered ? GREEN_DARK : INK
  ctx.font = font
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, width / 2, height / 2 + 1)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return { texture, aspect: width / height }
}

const labelSprite = (text: string) => {
  const normal = labelTexture(text, false)
  const hovered = labelTexture(text, true)
  const material = new THREE.SpriteMaterial({ map: normal.texture, depthTest: false, depthWrite: false, sizeAttenuation: false })
  const sprite = new THREE.Sprite(material)
  sprite.scale.set(LABEL_HEIGHT * normal.aspect, LABEL_HEIGHT, 1)
  shrinkWhenFar(sprite) // zoomed far out, smaller, so the labels don't cover the room
  sprite.renderOrder = 1000
  // swapped in on hover (setHovered); disposeGroup frees both
  sprite.userData.looks = { normal: normal.texture, hovered: hovered.texture }
  return sprite
}

// door.glb, loaded once and shared by every door. It is turned a quarter (its width runs
// along its own z) so it spans the doorway with its face into the room (the holder's +z),
// centred on the doorway with its base on the floor. Null if it fails to load (the doors still
// work: their hit box and label stay).
let doorModel: Promise<THREE.Object3D | null> | null = null
const loadDoorModel = () => {
  doorModel ??= new GLTFLoader().loadAsync(resolveEnvironmentUrl(DOOR_MODEL_URL)).then((gltf) => {
    const model = gltf.scene
    model.rotation.y = Math.PI / 2
    const placed = new THREE.Group()
    placed.add(model)
    const box = new THREE.Box3().setFromObject(placed)
    const centre = box.getCenter(new THREE.Vector3())
    model.position.set(-centre.x, -box.min.y, -centre.z)
    return placed as THREE.Object3D
  }).catch(() => null)
  return doorModel
}

// A door's look before hover (see applyHover): each door has its own copy of the model's
// materials, so hovering one door doesn't change the others.
type DoorLook = { material: THREE.Material & { color?: THREE.Color }; color: THREE.Color | null; opacity: number; transparent: boolean }

type DoorState = { outline: THREE.LineSegments; looks: DoorLook[]; on: boolean; fade: number }

// A door's look from its two states: hovered (see-through and tinted, with an outline) and how
// faded its wall is (editor, wallFade.ts: a door in a wall faded out of the way fades with it)
const applyLook = (door: THREE.Object3D) => {
  const state = door.userData.hover as DoorState
  state.outline.visible = state.on
  const keep = THREE.MathUtils.lerp(1, FADED_OPACITY, state.fade)
  for (const look of state.looks) {
    const transparent = state.on || look.transparent || keep < 1
    if (look.material.transparent !== transparent) {
      look.material.transparent = transparent
      look.material.needsUpdate = true
    }
    look.material.opacity = (state.on ? 0.55 : look.opacity) * keep
    if (look.color && look.material.color) look.material.color.copy(state.on ? new THREE.Color(HOVER_TINT) : look.color)
  }
}

const applyHover = (door: THREE.Object3D, on: boolean) => {
  ;(door.userData.hover as DoorState).on = on
  applyLook(door)
}

const doorMesh = (onLoaded: () => void) => {
  const door = new THREE.Group()
  // what a click or hover hits: the whole doorway, not only the model's solid parts. Hidden,
  // but rays still meet it (three.js picks hidden meshes).
  const hitBox = new THREE.Mesh(
    new THREE.BoxGeometry(DOOR_WIDTH, DOOR_HEIGHT, Math.max(DOOR_DEPTH, 0.3)),
    new THREE.MeshBasicMaterial(),
  )
  hitBox.position.y = DOOR_HEIGHT / 2
  hitBox.visible = false
  // hovered: a dashed green outline round the doorway, drawn over everything
  const outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(DOOR_WIDTH + 0.08, DOOR_HEIGHT + 0.04, DOOR_DEPTH + 0.08)),
    new THREE.LineDashedMaterial({ color: GREEN, dashSize: 0.12, gapSize: 0.08, depthTest: false }),
  )
  outline.position.set(0, DOOR_HEIGHT / 2 + 0.02, 0)
  outline.computeLineDistances()
  outline.renderOrder = 999
  outline.visible = false
  // never picked: three.js picks lines from up to a metre away (Raycaster.params.Line), which
  // made the space round a door count as the door
  outline.raycast = () => {}
  door.add(hitBox, outline)
  door.userData.hover = { outline, looks: [] as DoorLook[], on: false, fade: 0 } satisfies DoorState
  // the model goes in once it has loaded (straight away after the first time)
  void loadDoorModel().then((model) => {
    if (!model || door.userData.disposed) return
    const copy = model.clone(true)
    const looks: DoorLook[] = []
    copy.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (!mesh.isMesh) return
      // geometry and textures stay shared with the loaded model; disposeGroup leaves them be
      mesh.userData.sharedModel = true
      mesh.userData.doorSceneId = door.userData.doorSceneId
      const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material).clone() as DoorLook['material']
      mesh.material = material
      looks.push({ material, color: material.color?.clone() ?? null, opacity: material.opacity, transparent: material.transparent })
    })
    door.add(copy)
    const state = door.userData.hover as DoorState
    state.looks = looks
    if (state.on || state.fade > 0) applyLook(door)
    onLoaded()
  })
  return door
}

const disposeGroup = (group: THREE.Group) => {
  group.traverse((child) => {
    // a door still loading its model must not add it after this
    child.userData.disposed = true
    const looks = child.userData.looks as { normal: THREE.Texture; hovered: THREE.Texture } | undefined
    looks?.normal.dispose()
    looks?.hovered.dispose()
    const item = child as THREE.Mesh
    // door.glb's copies: only their own (copied) material is theirs to free
    if (item.userData.sharedModel) {
      ;(item.material as THREE.Material).dispose()
      return
    }
    item.geometry?.dispose()
    const material = item.material as (THREE.Material & { map?: THREE.Texture | null }) | undefined
    material?.map?.dispose()
    material?.dispose()
  })
  group.clear()
}

/**
 * Adds a door layer to the scene; `onChange` runs when a door's model has loaded in (draw again). update() redraws the doors in their doorways; pickDoor()
 * is the room whose door or label a ray hits (null for none); dispose() removes them.
 */
export const createRoomDoors = (scene: THREE.Scene, onChange: () => void = () => {}) => {
  const group = new THREE.Group()
  scene.add(group)
  // each door's label and door, by the room it leads to
  const labels = new Map<string, THREE.Sprite>()
  const frames = new Map<string, THREE.Group>()
  let hovered: string | null = null

  const update = (doors: readonly RoomDoor[], doorwayOn: (side: DoorSide) => Doorway) => {
    disposeGroup(group)
    labels.clear()
    frames.clear()
    hovered = null
    for (const door of doors) {
      const { point, inward } = doorwayOn(door.side)
      const holder = new THREE.Group()
      holder.position.copy(point)
      // the door's front (+z) faces into the room
      holder.rotation.y = Math.atan2(inward.x, inward.z)
      const frame = doorMesh(onChange)
      frames.set(door.sceneId, frame)
      holder.add(frame)
      const label = labelSprite(labelText(door))
      label.position.y = LABEL_RISE
      holder.add(label)
      labels.set(door.sceneId, label)
      holder.traverse((child) => { child.userData.doorSceneId = door.sceneId })
      group.add(holder)
    }
  }

  /**
   * The nearest door or label a ray meets: the room it leads to, how far along the ray, and
   * whether it was the label. labelOnly: only labels count (the editor). Null for none.
   */
  const pickDoor = (raycaster: THREE.Raycaster, labelOnly = false): { sceneId: string; distance: number; label: boolean } | null => {
    // only the door's shape (its hit box, its model) and its label: never a line
    const hit = raycaster.intersectObjects(group.children, true)
      .find((item) => item.object.userData.doorSceneId
        && (item.object instanceof THREE.Sprite || (!labelOnly && (item.object as THREE.Mesh).isMesh)))
    if (!hit) return null
    return { sceneId: hit.object.userData.doorSceneId as string, distance: hit.distance, label: hit.object instanceof THREE.Sprite }
  }

  /**
   * Shows the door to `sceneId` as hovered (null: none). Its label fills light green; with
   * `whole`, the door itself goes see-through with a dashed outline too (Play, where the door
   * opens; the editor's labels are all that open there). Returns true when the look changed.
   */
  const setHovered = (sceneId: string | null, whole: boolean) => {
    const key = sceneId ? `${sceneId}|${whole}` : null
    if (key === hovered) return false
    hovered = key
    for (const [id, label] of labels) {
      const looks = label.userData.looks as { normal: THREE.Texture; hovered: THREE.Texture }
      label.material.map = id === sceneId ? looks.hovered : looks.normal
    }
    for (const [id, frame] of frames) applyHover(frame, id === sceneId && whole)
    return true
  }

  /** Where the label of the door to `sceneId` is, in the world (null: no such door). */
  const labelPoint = (sceneId: string): THREE.Vector3 | null => {
    const label = labels.get(sceneId)
    return label ? label.getWorldPosition(new THREE.Vector3()) : null
  }

  /**
   * The front of the door to `sceneId`, in the world: points spread over it (3 across, 5 up),
   * the bottom middle and which way it faces (into the room). Null: no such door.
   */
  const doorFace = (sceneId: string): { points: THREE.Vector3[]; base: THREE.Vector3; facing: THREE.Vector3 } | null => {
    const frame = frames.get(sceneId)
    if (!frame) return null
    frame.updateWorldMatrix(true, false)
    const points: THREE.Vector3[] = []
    for (const across of [-0.4, 0, 0.4]) {
      for (const up of [0.1, 0.3, 0.5, 0.7, 0.95]) {
        points.push(new THREE.Vector3(across * DOOR_WIDTH, up * DOOR_HEIGHT, DOOR_DEPTH / 2).applyMatrix4(frame.matrixWorld))
      }
    }
    const base = frame.getWorldPosition(new THREE.Vector3())
    const facing = new THREE.Vector3(0, 0, 1).transformDirection(frame.matrixWorld)
    return { points, base, facing }
  }

  /**
   * Editor: each door fades with the wall it stands in. `fadeFor` says how faded (0..1) the room
   * is at a door's foot (wallFade.fadeAt). Labels stay as they are, so a faded door's label still
   * works. Returns true when a door's look changed (draw again).
   */
  const setFade = (fadeFor: (point: THREE.Vector3) => number) => {
    let changed = false
    for (const frame of frames.values()) {
      const state = frame.userData.hover as DoorState
      const fade = fadeFor(frame.getWorldPosition(new THREE.Vector3()))
      if (Math.abs(fade - state.fade) < 0.01 && (fade === 0) === (state.fade === 0)) continue
      state.fade = fade
      applyLook(frame)
      changed = true
    }
    return changed
  }

  const dispose = () => {
    labels.clear()
    disposeGroup(group)
    scene.remove(group)
  }

  return { update, pickDoor, setHovered, labelPoint, doorFace, setFade, dispose }
}
