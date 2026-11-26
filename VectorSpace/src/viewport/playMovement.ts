/**
 * @file       playMovement.ts
 * @project    VectorSpace
 * @author     Goh Pin Kai
 * @brief      Play-mode movement that glides the visitor instead of stepping per key:
 *             Tap to go (walk to a tapped floor point, with a ring and dotted path) and
 *             Tour spots (walk to stand in front of an exhibit, turning to face it).
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import * as THREE from 'three'
import type { CameraPose } from '../project/model'
import { WALK_SPEED } from './viewportTypes'

const MARKER_COLOR = 0x5b4bd6
// Walls aren't solid, so a glide stops this far inside the room's outline.
const WALL_MARGIN = 0.4
// Tap to go: a surface counts as floor when it faces at least this much up (1 = straight up),
// and the room's floor mesh may sit this far (metres along the ray) past the floor height
const FLOOR_UP = 0.7
const FLOOR_SLACK = 0.1
// A glide held back by a wall or a thing (collision.ts) gives up after this long (seconds)
// without getting at least STUCK_GAIN (metres) closer, rather than pushing at it forever
const STUCK_TIME = 0.35
const STUCK_GAIN = 0.01
// How far from an exhibit's edge the visitor stands.
const SPOT_STAND_OFF = 1.8
// Tour spots: a spot's number floats this far (metres) above the top of its exhibit, like a hotspot dot
const SPOT_NUMBER_GAP = 0.25
// Where to look for the best view of an exhibit: this many directions around it, at these
// times the distance that fits it on screen.
const SPOT_DIRECTIONS = 16
const SPOT_DISTANCES = [1, 1.25, 0.85, 1.5]
// How much of the view the exhibit fills (of the camera's half-angles), the furthest a stand
// goes back, and how far below its middle the visitor looks (so it sits above the tour bar).
const FRAME_FILL = 0.6
const SPOT_MAX_DISTANCE = 7
const LOOK_DROP = 0.12
// The most the visitor looks up or down (radians), and the most a stand asks of it, so a low
// exhibit (a footprint on the floor) is seen from far enough back to look down at it.
const PITCH_LIMIT = 0.6
const STAND_PITCH = 0.5
// A stand keeps this far from the room's walls and pillars.
const WALL_ROOM = 0.6
// The visitor's own space: a stand closer than this to another thing would be inside it.
const STAND_CLEARANCE = 0.3
const PATH_SPACING = 0.28
// ─────────────────────────────────────────────────────────────────────────────
// OPTIMISE #1 · TIME BUDGET
// Finding a tour spot casts hundreds of rays. Instead of doing it all at once (which froze the
// page when Tour spots was pressed), each frame only spends this many milliseconds on it:
//   JOB_BUDGET_MS      = background work, while nobody is waiting (barely noticeable)
//   JOB_BUDGET_RUSH_MS = when the visitor pressed Tour spots / → and is waiting on that spot
//   PREPARE_EVERY      = how often (in frames) to check for exhibits that need a spot worked out
// A frame at 60 fps is ~16 ms, so 4 ms leaves plenty for drawing.
// ─────────────────────────────────────────────────────────────────────────────
// How long (ms) a frame spends working out tour spots: a little in the background, more when
// the visitor is waiting on one.
const JOB_BUDGET_MS = 4
const JOB_BUDGET_RUSH_MS = 12
// How often (frames) the room's tour exhibits are checked for a spot to start working out.
const PREPARE_EVERY = 15
const MAX_PATH_DOTS = 80
// how see-through Tap to go's preview ring and path are (0 = invisible, 1 = like the real path)
const GHOST_OPACITY = 0.4
// Points per mesh used to find a thing's outline on screen (for placing its card beside it).
const OUTLINE_SAMPLES = 150

// Each geometry's sample of its own points, picked once: the shape never changes, only where it stands.
const outlineSamples = new WeakMap<THREE.BufferAttribute | THREE.InterleavedBufferAttribute, Float32Array>()
const samplesOf = (positions: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Float32Array => {
  let samples = outlineSamples.get(positions)
  if (!samples) {
    const stride = Math.max(1, Math.floor(positions.count / OUTLINE_SAMPLES))
    samples = new Float32Array(Math.ceil(positions.count / stride) * 3)
    for (let index = 0, at = 0; index < positions.count; index += stride, at += 3) {
      samples[at] = positions.getX(index)
      samples[at + 1] = positions.getY(index)
      samples[at + 2] = positions.getZ(index)
    }
    outlineSamples.set(positions, samples)
  }
  return samples
}

// Where a tour spot stands, which way from the exhibit, and what it looks at.
type StandFound = { stand: THREE.Vector3; away: THREE.Vector3; look: THREE.Vector3 }

// Signed shortest turn from one angle to another, in -PI..PI.
const turnBetween = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from))

interface Glide {
  target: THREE.Vector3
  // only tour glides turn the visitor; tap glides keep looking where they look
  facing?: { yaw: number; pitch: number }
  showMarker: boolean
  onArrive?: () => void
  // how close it has got, and for how long it hasn't got closer (blocked by a wall: collision.ts)
  closest?: number
  stuckFor?: number
}

export interface PlayMovementInput {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  mount: HTMLElement
  objectsGroup: THREE.Group
  environmentGroup: THREE.Group
  yaw: { current: number }
  pitch: { current: number }
  eyeHeight: { current: number }
  getStartCamera: () => CameraPose
  /** Height of the room's walkable floor; slab floors sit above 0. */
  getFloorY?: () => number
  /**
   * Whether a thing (a child of objectsGroup) is an exhibit. The other exhibits hide while one
   * is visited (exhibitSpotlight.ts), so they never block its view or its stand.
   */
  isExhibit?: (object: THREE.Object3D) => boolean
}

export const createPlayMovement = ({ scene, camera, mount, objectsGroup, environmentGroup, yaw, pitch, eyeHeight, getStartCamera, getFloorY = () => 0, isExhibit = () => false }: PlayMovementInput) => {
  let glide: Glide | null = null
  // a tour spot waiting for its exhibit to load (see goToSpot)
  let pendingSpot: { objectId: string; onArrive?: () => void } | null = null
  // the tour spot last gone to (and whether the visitor got there), so the tour can carry on
  // when a room finishes loading and puts the visitor at its door (resumeAfterRoomLoad)
  let tourTarget: { objectId: string; onArrive?: () => void; arrived: boolean } | null = null
  // Tap to go's check of what a click really hit (tapFloor)
  const tapRay = new THREE.Raycaster()

  // The tap target: a soft disc, a ring and a centre dot, flat on the floor.
  const markerMaterial = new THREE.MeshBasicMaterial({ color: MARKER_COLOR, side: THREE.DoubleSide })
  const fillMaterial = new THREE.MeshBasicMaterial({ color: MARKER_COLOR, side: THREE.DoubleSide, transparent: true, opacity: 0.18 })
  const marker = new THREE.Group()
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.33, 40), markerMaterial)
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.09, 24), markerMaterial)
  const fill = new THREE.Mesh(new THREE.CircleGeometry(0.26, 40), fillMaterial)
  for (const mesh of [fill, ring, dot]) {
    mesh.rotation.x = -Math.PI / 2
    marker.add(mesh)
  }
  marker.visible = false
  scene.add(marker)

  // The path to it: a row of small dots from under the visitor to the ring.
  const pathDots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.045, 12), markerMaterial, MAX_PATH_DOTS)
  pathDots.count = 0
  pathDots.frustumCulled = false
  scene.add(pathDots)
  // TAP TO GO PREVIEW: before a tap, where the pointer is on the floor gets a faint ring and
  // dotted path (hoverFloor), so the visitor sees where a tap would take them
  const ghostMaterial = new THREE.MeshBasicMaterial({ color: MARKER_COLOR, side: THREE.DoubleSide, transparent: true, opacity: GHOST_OPACITY, depthWrite: false })
  const ghostMarker = new THREE.Group()
  for (const mesh of [new THREE.Mesh(ring.geometry, ghostMaterial), new THREE.Mesh(dot.geometry, ghostMaterial)]) {
    mesh.rotation.x = -Math.PI / 2
    ghostMarker.add(mesh)
  }
  ghostMarker.visible = false
  scene.add(ghostMarker)
  const ghostDots = new THREE.InstancedMesh(pathDots.geometry, ghostMaterial, MAX_PATH_DOTS)
  ghostDots.count = 0
  ghostDots.frustumCulled = false
  scene.add(ghostDots)
  // where a tap would go now (null: the pointer isn't over the floor)
  let hoverTarget: THREE.Vector3 | null = null
  const dotMatrix = new THREE.Matrix4()
  const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0))
  const unitScale = new THREE.Vector3(1, 1, 1)

  // Keeps a point inside the environment's outline; an empty environment has none.
  const keepInRoom = (point: THREE.Vector3) => {
    const box = new THREE.Box3().setFromObject(environmentGroup)
    if (box.isEmpty()) return point
    point.x = THREE.MathUtils.clamp(point.x, box.min.x + WALL_MARGIN, Math.max(box.min.x + WALL_MARGIN, box.max.x - WALL_MARGIN))
    point.z = THREE.MathUtils.clamp(point.z, box.min.z + WALL_MARGIN, Math.max(box.min.z + WALL_MARGIN, box.max.z - WALL_MARGIN))
    return point
  }

  const startGlide = (x: number, z: number, options: Omit<Glide, 'target'>) => {
    const target = keepInRoom(new THREE.Vector3(x, eyeHeight.current, z))
    glide = { target, ...options }
    marker.position.set(target.x, getFloorY() + 0.02, target.z)
  }

  const facingFrom = (from: THREE.Vector3, at: THREE.Vector3) => {
    const toward = at.clone().sub(from)
    return {
      yaw: Math.atan2(-toward.x, -toward.z),
      pitch: THREE.MathUtils.clamp(Math.atan2(toward.y, Math.hypot(toward.x, toward.z)), -PITCH_LIMIT, PITCH_LIMIT),
    }
  }

  // Tour spots: where to stand for a CLEAR VIEW of an exhibit
  // Raycasting is used to check whether the sight lines from a stand to the exhibit are blocked by anything else in the room.
  const raycaster = new THREE.Raycaster()
  const isShown = (object: THREE.Object3D) => {
    for (let item: THREE.Object3D | null = object; item; item = item.parent) if (!item.visible) return false
    return true
  }
  const isSeeThrough = (mesh: THREE.Mesh) => {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    return materials.every((material) => !material || (material.transparent && material.opacity < 0.6))
  }
  // OPTIMISE #2 · FEWER THINGS FOR EACH RAY TO TEST
  // three.js tests a ray against EVERY triangle of every mesh it's given. Scanned exhibits have
  // huge numbers of triangles, so the rays are only given what can actually block the view:
  // the room (walls, pillars) and the non-exhibit things (benches, signs...). The exhibit
  // itself and the other exhibits (hidden during the visit anyway) are left out.
  // And the room itself has a ray index (content/rayIndex.ts, three-mesh-bvh, built when it
  // loads), so a ray only tests the room's triangles near it: ~0.01 ms a ray instead of 1-10 ms
  // (a room is one mesh of 50,000-390,000 triangles). Without it one stand took 26-211 ms.
  //
  // What can block an exhibit's view: the room's walls and pillars, and the things that stay
  // shown while it is visited (not the exhibit itself, nor the other exhibits, which hide).
  // Rays skip the exhibit's own mesh entirely, which keeps big scanned models quick.
  const blockersFor = (exhibit: THREE.Object3D) => [
    environmentGroup,
    ...objectsGroup.children.filter((child) => child !== exhibit && isShown(child) && !isExhibit(child)),
  ]
  // how many of the sight lines from `eye` reach their points with nothing in the way
  const clearLines = (eye: THREE.Vector3, targets: THREE.Vector3[], blockers: THREE.Object3D[]) => {
    let clear = 0
    for (const target of targets) {
      const toward = target.clone().sub(eye)
      const distance = toward.length()
      raycaster.set(eye, toward.normalize())
      raycaster.far = distance
      const blocked = raycaster.intersectObjects(blockers, true).some(({ object }) =>
        (object as THREE.Mesh).isMesh && isShown(object) && !isSeeThrough(object as THREE.Mesh))
      if (!blocked) clear += 1
    }
    return clear
  }
  // the thing (a child of objectsGroup) a mesh belongs to, or null for the room itself
  const thingOf = (object: THREE.Object3D) => {
    let item: THREE.Object3D | null = object
    while (item && item.parent !== objectsGroup) item = item.parent
    return item
  }
  // The things still in the way from the stand (a bench in front of its legs): sight lines to
  // a 5 x 4 grid over the exhibit. They hide while it is visited, like the other exhibits. The
  // room's walls and pillars can't hide, so the stand search keeps clear of those itself; and
  // a thing it stands on (its pedestal) never hides.
  const inTheWay = (exhibit: THREE.Object3D, box: THREE.Box3, eye: THREE.Vector3) => {
    const centre = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    const toward = centre.clone().sub(eye).setY(0)
    if (toward.lengthSq() < 1e-6) return []
    toward.normalize()
    const across = new THREE.Vector3(-toward.z, 0, toward.x)
    const width = Math.abs(across.x) * size.x + Math.abs(across.z) * size.z
    const things = objectsGroup.children.filter((child) => child !== exhibit && isShown(child) && !isExhibit(child))
    const found = new Set<string>()
    for (const x of [-0.45, -0.22, 0, 0.22, 0.45]) {
      for (const y of [-0.42, -0.15, 0.15, 0.4]) {
        const target = centre.clone().addScaledVector(across, width * x).setY(centre.y + size.y * y)
        const line = target.clone().sub(eye)
        raycaster.set(eye, line.clone().normalize())
        raycaster.far = line.length()
        for (const { object } of raycaster.intersectObjects(things, true)) {
          if (!(object as THREE.Mesh).isMesh || !isShown(object) || isSeeThrough(object as THREE.Mesh)) continue
          const thing = thingOf(object)
          if (!thing) continue
          const under = new THREE.Box3().setFromObject(thing)
          // its stand: under it (starts below it, tops out below its middle; the exhibit may sink
          // into its top a little) and overlapping it across the floor
          const holdsIt = under.min.y < box.min.y && under.max.y < box.getCenter(new THREE.Vector3()).y
            && under.min.x < box.max.x && under.max.x > box.min.x && under.min.z < box.max.z && under.max.z > box.min.z
          if (!holdsIt) found.add(thing.name)
          break
        }
      }
    }
    return [...found]
  }

  // a stand right up against a wall or pillar: the view would be half wall
  const pressedToWall = (stand: THREE.Vector3) => {
    for (let step = 0; step < 8; step += 1) {
      const angle = (step / 8) * Math.PI * 2
      raycaster.set(stand, new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)))
      raycaster.far = WALL_ROOM
      if (raycaster.intersectObject(environmentGroup, true).some(({ object }) => (object as THREE.Mesh).isMesh && isShown(object))) return true
    }
    return false
  }

  // Which way an exhibit faces: its front is its +Z, turned with it (the glTF convention, so a
  // teacher turns an exhibit in the editor to choose its front). Null when it faces up or down.
  const frontOf = (exhibit: THREE.Object3D) => {
    const front = new THREE.Vector3(0, 0, 1).applyQuaternion(exhibit.getWorldQuaternion(new THREE.Quaternion()))
    front.y = 0
    return front.lengthSq() > 0.05 ? front.normalize() : null
  }

  // The exhibit's own box (in its turned frame) as three world-space edges, so the width it
  // shows from any side can be worked out: a skull is long side-on and narrow end-on.
  const edgesOf = (exhibit: THREE.Object3D) => {
    exhibit.updateWorldMatrix(true, true)
    const toLocal = exhibit.matrixWorld.clone().invert()
    const local = new THREE.Box3()
    exhibit.traverse((child) => {
      const geometry = (child as THREE.Mesh).isMesh ? (child as THREE.Mesh).geometry : null
      if (!geometry) return
      if (!geometry.boundingBox) geometry.computeBoundingBox()
      if (geometry.boundingBox) local.union(geometry.boundingBox.clone().applyMatrix4(toLocal.clone().multiply(child.matrixWorld)))
    })
    if (local.isEmpty()) return null
    const size = local.getSize(new THREE.Vector3())
    const elements = exhibit.matrixWorld.elements
    return [
      new THREE.Vector3(elements[0], elements[1], elements[2]).multiplyScalar(size.x),
      new THREE.Vector3(elements[4], elements[5], elements[6]).multiplyScalar(size.y),
      new THREE.Vector3(elements[8], elements[9], elements[10]).multiplyScalar(size.z),
    ]
  }
  // how wide the exhibit looks, and how deep it is, seen along `away`
  const spanAcross = (edges: THREE.Vector3[] | null, box: THREE.Box3, away: THREE.Vector3) => {
    const across = new THREE.Vector3(away.z, 0, -away.x)
    if (!edges) {
      const size = box.getSize(new THREE.Vector3())
      return { width: Math.abs(across.x) * size.x + Math.abs(across.z) * size.z, depth: Math.abs(away.x) * size.x + Math.abs(away.z) * size.z }
    }
    return {
      width: edges.reduce((sum, edge) => sum + Math.abs(edge.dot(across)), 0),
      depth: edges.reduce((sum, edge) => sum + Math.abs(edge.x * away.x + edge.z * away.z), 0),
    }
  }

  // Works out the best way to SHOWCASE one exhibit. Every direction round it, at the distance
  // that fits it on screen (and a little nearer and further), is scored on:
  //   - a clear view: sight lines that reach it with nothing in the way (counts most)
  //   - how much of it shows: its widest side (a skull side-on, not end-on)
  //   - its front: the way it faces in the editor
  //   - the room behind it: the visitor stands in the open room, the exhibit against a wall
  //   - the right distance: not squeezed closer by a wall
  // A clear view always wins over the rest: the others only choose between equally clear views.
  // A stand inside something else, or against a wall, is never used.
  // OPTIMISE #3 · THE SEARCH CAN PAUSE (a "generator", see the `function*` and `yield` below)
  // A normal function has to run to the end before the page can draw again. A generator can
  // stop part way (at each `yield`) and carry on later from the same place. Here it pauses
  // after each stand it tries, so runJobs (#6) can spread one search over several frames.
  //
  // A generator: it pauses (yields) after each stand it tries, so the work can be spread over
  // frames (see `jobs`) rather than freezing the page while it casts its rays.
  const findStand = function* (exhibit: THREE.Object3D, box: THREE.Box3): Generator<void, StandFound> {
    const start = getStartCamera()
    const centre = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    const floorY = getFloorY()
    const front = frontOf(exhibit)
    const edges = edgesOf(exhibit)
    const roomBox = new THREE.Box3().setFromObject(environmentGroup)
    const toRoom = roomBox.isEmpty() ? null : roomBox.getCenter(new THREE.Vector3()).sub(centre).setY(0)
    if (toRoom && toRoom.lengthSq() > 1e-4) toRoom.normalize()
    const blockers = blockersFor(exhibit)
    const others = objectsGroup.children.filter((child) => child !== exhibit && isShown(child) && !isExhibit(child))
      .map((child) => new THREE.Box3().setFromObject(child).expandByScalar(STAND_CLEARANCE))
      .filter((other) => !other.isEmpty())
    // the camera's view, for fitting the exhibit on screen
    const halfTall = THREE.MathUtils.degToRad(camera.fov) / 2
    const halfWide = Math.atan(Math.tan(halfTall) * camera.aspect)
    // the exhibit sits a little above the middle of the screen, clear of the tour bar
    const look = new THREE.Vector3(centre.x, Math.max(centre.y - size.y * LOOK_DROP, floorY + 0.15), centre.z)

    const directions = Array.from({ length: SPOT_DIRECTIONS }, (_, step) => {
      const angle = (step / SPOT_DIRECTIONS) * Math.PI * 2
      const away = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle))
      return { away, ...spanAcross(edges, box, away) }
    })
    const widest = Math.max(...directions.map((item) => item.width))
    const narrowest = Math.min(...directions.map((item) => item.width))

    // far enough back to look down (or up) at it without tilting past the limit
    const tiltRoom = Math.abs(eyeHeight.current - look.y) / Math.tan(STAND_PITCH)

    // OPTIMISE #4 · CHEAP CHECKS FIRST, COSTLY RAYS LAST, STOP EARLY
    // Step 1 (here, no rays): score every stand on the cheap things (how much of the exhibit
    //         shows, its front, the open room, the distance) and drop stands inside things.
    // Step 2 (the sort below): put the best-scoring stands first.
    // Step 3 (the loop after): only now cast rays, best stand first, and STOP at the first one
    //         with a fully clear view (the `break`). A clear view is worth more than all the
    //         cheap scores together, so no later stand could beat it. Usually only a few of the
    //         ~70 stands ever need rays.
    //
    // Every candidate stand, with its score from everything but the sight lines (cheap to work
    // out). They are tried best first: sight lines are costly, and as each clear line outweighs
    // all the rest put together, the first fully clear stand can't be beaten by a later one.
    const candidates: { stand: THREE.Vector3; away: THREE.Vector3; width: number; depth: number; actual: number; rest: number }[] = []
    for (const { away, width, depth } of directions) {
      // far enough back that its height and its width fit in the frame, and to look at it
      const fit = THREE.MathUtils.clamp(
        Math.max((size.y / 2) / Math.tan(halfTall * FRAME_FILL), (width / 2) / Math.tan(halfWide * FRAME_FILL), tiltRoom) + depth / 2,
        depth / 2 + 0.7, SPOT_MAX_DISTANCE)
      const shows = widest - narrowest > 1e-3 ? (width - narrowest) / (widest - narrowest) : 1
      const faces = front ? (away.dot(front) + 1) / 2 : 0.5
      const open = toRoom ? (away.dot(toRoom) + 1) / 2 : 0.5
      for (const scale of SPOT_DISTANCES) {
        const stand = keepInRoom(centre.clone().addScaledVector(away, fit * scale))
        stand.y = eyeHeight.current
        const actual = Math.hypot(stand.x - centre.x, stand.z - centre.z)
        // pushed back onto the exhibit by a wall, or inside something else
        if (actual < depth / 2 + 0.5) continue
        if (others.some((other) => other.containsPoint(new THREE.Vector3(stand.x, Math.min(stand.y, other.max.y - 0.01), stand.z)) && other.min.y < stand.y)) continue
        const distance = 1 - Math.min(1, Math.abs(actual - fit) / fit)
        // (at most 1.5 + 0.8 + 0.6 + 1, less than one clear sight line)
        const rest = 1.5 * shows + 0.8 * faces + 0.6 * open + 1 * distance
        candidates.push({ stand, away, width, depth, actual, rest })
      }
    }
    candidates.sort((one, two) => two.rest - one.rest) // OPTIMISE #4, step 2: best first

    let best: { stand: THREE.Vector3; away: THREE.Vector3; look: THREE.Vector3; score: number } | null = null
    for (const { stand, away, width, depth, actual, rest } of candidates) {
      yield // OPTIMISE #3: pause here; runJobs carries on from this line next time
      // never right up against a wall or pillar
      if (pressedToWall(stand)) continue
      // sight lines to a 4 x 3 grid across the exhibit (on its near face), and to either side
      // of it at the edges of the view, so a pillar in front of one end, or filling half the
      // screen beside it, counts
      const across = new THREE.Vector3(away.z, 0, -away.x)
      const face = centre.clone().addScaledVector(away, depth * 0.3)
      const targets: THREE.Vector3[] = []
      for (const x of [-0.45, -0.15, 0.15, 0.45]) {
        for (const y of [-0.4, 0, 0.35]) {
          targets.push(face.clone().addScaledVector(across, width * x).setY(Math.max(centre.y + size.y * y, floorY + 0.15)))
        }
      }
      // (these stop part way there, so a wall beside the exhibit doesn't count against it)
      const partWay = stand.clone().lerp(new THREE.Vector3(centre.x, look.y, centre.z), 0.6)
      const frameSide = Math.tan(halfWide * 0.85) * actual * 0.6
      targets.push(partWay.clone().addScaledVector(across, frameSide), partWay.clone().addScaledVector(across, -frameSide))
      const clear = clearLines(stand, targets, blockers)
      const score = 10 * clear + rest
      if (!best || score > best.score) best = { stand, away, look, score }
      if (clear === targets.length) break // OPTIMISE #4, step 3: fully clear, stop searching
    }
    if (best) return best
    // nowhere to stand at all (a tiny room): back from it toward the start view
    const away = new THREE.Vector3(start.position[0] - centre.x, 0, start.position[2] - centre.z)
    if (away.lengthSq() < 1e-4) away.set(0, 0, 1)
    away.normalize()
    const stand = keepInRoom(centre.clone().addScaledVector(away, Math.max(size.x, size.z) / 2 + SPOT_STAND_OFF))
    stand.y = eyeHeight.current
    return { stand, away, look }
  }

  // OPTIMISE #5 · REMEMBER THE ANSWERS (cache)
  // Each exhibit's spot is worked out once and kept in standCache. It is only worked out again
  // when its `key` changes: the exhibit moved/turned/resized, or the room's things or walls
  // changed (e.g. a model finished loading). roomKeyNow builds the room part of that key only
  // once per frame, rather than once for every spot every frame.
  //
  // The search casts a lot of rays, so each exhibit's stand is remembered until it, or the
  // room's things or walls, change (a model finishing loading counts as a change).
  const standCache = new Map<string, { key: string; stand: THREE.Vector3; away: THREE.Vector3; look: THREE.Vector3; hide: string[] }>()
  const boxKey = (box: THREE.Box3) => box.isEmpty() ? 'empty' : [...box.min.toArray(), ...box.max.toArray()].map((value) => value.toFixed(2)).join(',')

  // What the whole room's key is built from, worked out once a frame, not once per spot.
  let frameCount = 0
  let roomKey = { frame: -1, value: '' }
  const roomKeyNow = () => {
    if (roomKey.frame !== frameCount) {
      roomKey = { frame: frameCount, value: [boxKey(new THREE.Box3().setFromObject(objectsGroup)), boxKey(new THREE.Box3().setFromObject(environmentGroup)), objectsGroup.children.length, camera.aspect.toFixed(1)].join('|') }
    }
    return roomKey.value
  }
  // OPTIMISE #6 · THE WORK QUEUE (jobs + runJobs)
  // `jobs` = the searches in progress, one per exhibit (each is a paused findStand, see #3).
  // runJobs is called once a frame (see #9). It keeps calling `steps.next()` (= "carry on until
  // the next pause") until the frame's time budget (#1) is used up, then stops until next frame.
  // The spot the visitor is waiting for (`first`) goes to the front and gets the bigger budget.
  // When a search finishes, its answer goes into standCache (#5) and the job is removed.
  //
  // Spots being worked out, a few milliseconds a frame (update), so nothing ever freezes: as
  // soon as a room is open in Play its tour spots start (prepare), and a spot gone to before
  // it is ready (goToSpot) goes first and is walked to the moment it is done.
  // the room's tour exhibits, asked again now and then as they load (and when the room changes)
  let preparing: readonly string[] = []
  const jobs = new Map<string, { key: string; steps: Generator<void, StandFound>; mesh: THREE.Object3D; box: THREE.Box3 }>()
  const runJobs = (first: string | null) => {
    const until = performance.now() + (first && jobs.has(first) ? JOB_BUDGET_RUSH_MS : JOB_BUDGET_MS)
    const order = first && jobs.has(first) ? [first, ...[...jobs.keys()].filter((id) => id !== first)] : [...jobs.keys()]
    for (const objectId of order) {
      const job = jobs.get(objectId)
      while (job && performance.now() < until) {
        const step = job.steps.next()
        if (!step.done) continue
        jobs.delete(objectId)
        const { stand, away, look } = step.value
        standCache.set(objectId, { key: job.key, stand, away, look, hide: inTheWay(job.mesh, job.box, stand) })
        break
      }
      if (performance.now() >= until) return
    }
  }

  // OPTIMISE #7 · ASKING FOR A SPOT NEVER WAITS
  // spotFor answers straight away from the cache (#5). If the answer isn't there yet, it does
  // NOT work it out on the spot (that was the freeze): it adds a job to the queue (#6) and
  // returns null. Callers handle null: goToSpot waits (#8).
  //
  // Where an exhibit's tour spot stands and what it looks at.
  // Null until the spot is worked out (it is then started, if it isn't already).
  const spotFor = (objectId: string) => {
    const start = getStartCamera()
    const mesh = objectsGroup.getObjectByName(objectId)
    if (!mesh) return null
    const box = new THREE.Box3().setFromObject(mesh)
    if (box.isEmpty()) return null
    const key = [boxKey(box), roomKeyNow(), start.position.join(','), mesh.getWorldQuaternion(new THREE.Quaternion()).toArray().map((value) => value.toFixed(3)).join(',')].join('|')
    const found = standCache.get(objectId)
    if (!found || found.key !== key) {
      if (jobs.get(objectId)?.key !== key) jobs.set(objectId, { key, steps: findStand(mesh, box), mesh, box })
      return null
    }
    const stand = found.stand.clone()
    stand.y = eyeHeight.current
    return { stand, look: found.look.clone(), hide: found.hide }
  }

  // a row of dots on the floor from under the visitor to `target` (none for null)
  const drawDots = (dots: THREE.InstancedMesh, target: THREE.Vector3 | null) => {
    if (!target) {
      dots.count = 0
      return
    }
    // drawn just above the room's floor, or a slab floor hides the dots
    const y = getFloorY() + 0.02
    const from = new THREE.Vector3(camera.position.x, y, camera.position.z)
    const to = new THREE.Vector3(target.x, y, target.z)
    // stop at the ring's edge rather than running through it
    const length = Math.max(0, from.distanceTo(to) - 0.33)
    const count = Math.min(MAX_PATH_DOTS, Math.floor(length / PATH_SPACING))
    const step = to.clone().sub(from).normalize().multiplyScalar(PATH_SPACING)
    const point = from.clone()
    for (let index = 0; index < count; index += 1) {
      point.add(step)
      dots.setMatrixAt(index, dotMatrix.compose(point, flat, unitScale))
    }
    dots.count = count
    dots.instanceMatrix.needsUpdate = true
  }
  const drawPath = () => {
    drawDots(pathDots, glide?.showMarker ? glide.target : null)
    // the preview, unless it's where the visitor is already going
    const preview = hoverTarget && !(glide?.showMarker && hoverTarget.distanceTo(glide.target) < 0.3) ? hoverTarget : null
    drawDots(ghostDots, preview)
    ghostMarker.visible = !!preview
    if (preview) ghostMarker.position.set(preview.x, getFloorY() + 0.02, preview.z)
  }

  /**
   * Where a ray from the pointer meets the room's floor, or null if it meets something else first
   * (a wall, a pillar's side, the ceiling): the floor behind it isn't where the visitor pointed.
   * Anything facing up counts as floor (the room's own floor, a step).
   */
  const floorUnder = (ray: THREE.Ray): THREE.Vector3 | null => {
    const point = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -getFloorY()), new THREE.Vector3())
    if (!point) return null
    tapRay.set(ray.origin, ray.direction)
    tapRay.far = ray.origin.distanceTo(point) + FLOOR_SLACK
    const first = tapRay.intersectObject(environmentGroup, true).find(({ object }) => (object as THREE.Mesh).isMesh && isShown(object))
    if (first) {
      const up = first.face ? first.face.normal.clone().transformDirection(first.object.matrixWorld).y : 0
      if (up < FLOOR_UP) return null
    }
    return point
  }

  return {
    /**
     * Tap to go: walk to where the ray meets the room's floor. Only a click on the floor walks:
     * a click on a wall or pillar does nothing (the floor behind it isn't where the visitor
     * pointed). Anything facing up counts as floor (the room's own floor, a step).
     */
    tapFloor: (ray: THREE.Ray) => {
      const point = floorUnder(ray)
      if (!point) return
      hoverTarget = null // the real path takes over from the preview
      startGlide(point.x, point.z, { showMarker: true })
    },
    /**
     * Tap to go's preview: the floor under the pointer (a ray from it) gets a faint ring and dotted
     * path from the visitor, where a tap would go. Null, or a ray that isn't on the floor (a wall,
     * a pillar), hides it.
     */
    hoverFloor: (ray: THREE.Ray | null) => {
      const point = ray ? floorUnder(ray) : null
      hoverTarget = point ? keepInRoom(point) : null
    },
    /** Tour spots: walk to a spot and turn to face it; onArrive runs once there. */
    goToSpot: (objectId: string, onArrive?: () => void) => {
      tourTarget = { objectId, onArrive, arrived: false }
      const spot = spotFor(objectId)
      // OPTIMISE #8 · GO WHEN READY: if the spot isn't worked out yet, remember it as
      // `pendingSpot`; update (#9) starts the walk the moment the answer arrives.
      // not worked out yet (or not loaded: a room just walked into): go once it is (update)
      pendingSpot = spot ? null : { objectId, onArrive }
      if (!spot) return
      startGlide(spot.stand.x, spot.stand.z, { showMarker: false, facing: facingFrom(spot.stand, spot.look), onArrive })
    },
    /**
     * Walk to `stand` on the floor like any other tap (Tap to go toward a far door): the
     * visitor keeps looking where they were looking, so the camera never locks onto the door.
     */
    walkTo: (stand: THREE.Vector3) => {
      startGlide(stand.x, stand.z, { showMarker: true })
    },
    /**
     * OPTIMISE #9a · GET AHEAD: called when a room opens in Play (RuntimeView), in any mode.
     * Queues every exhibit's spot so they're usually ready before Tour spots is even pressed.
     *
     * Starts working out these exhibits' tour spots in the background (a room opened in Play).
     */
    prepare: (objectIds: readonly string[]) => {
      preparing = objectIds
      for (const objectId of objectIds) spotFor(objectId)
    },
    /** The things (by id) that hide while this exhibit is visited, as they'd block its view. */
    inTheWayOf: (objectId: string) => spotFor(objectId)?.hide ?? [],
    /**
     * Where a spot's number sits, in viewport pixels: just above the top of its exhibit, where
     * its hotspot dot would be (the number takes the dot's place in Tour spots). The bottom of
     * the number goes here. Null when it's behind the visitor or the exhibit isn't shown. Needs
     * no stand worked out, so the numbers show as soon as Tour spots opens.
     */
    spotScreenPoint: (objectId: string) => {
      const mesh = objectsGroup.getObjectByName(objectId)
      if (!mesh || !isShown(mesh)) return null
      const box = new THREE.Box3().setFromObject(mesh)
      if (box.isEmpty()) return null
      const top = box.getCenter(new THREE.Vector3()).setY(box.max.y + SPOT_NUMBER_GAP)
      if (top.clone().applyMatrix4(camera.matrixWorldInverse).z > -0.3) return null
      const ndc = top.project(camera)
      return { x: ((ndc.x + 1) / 2) * mount.clientWidth, y: ((1 - ndc.y) / 2) * mount.clientHeight }
    },
    /** A thing's outline in viewport pixels, or null when none of it is on screen. */
    objectScreenBox: (objectId: string) => {
      const mesh = objectsGroup.getObjectByName(objectId)
      if (!mesh) return null
      const box = new THREE.Box3().setFromObject(mesh)
      if (box.isEmpty()) return null
      const centre = box.getCenter(new THREE.Vector3())
      if (centre.applyMatrix4(camera.matrixWorldInverse).z > -0.3) return null
      const outline = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }
      // a sample of the thing's own points: up close, the corners of its box reach far past what is seen
      const point = new THREE.Vector3()
      const toView = new THREE.Matrix4()
      mesh.traverse((child) => {
        const positions = (child as THREE.Mesh).isMesh ? (child as THREE.Mesh).geometry.getAttribute('position') : undefined
        if (!positions) return
        const samples = samplesOf(positions)
        toView.multiplyMatrices(camera.matrixWorldInverse, child.matrixWorld)
        for (let at = 0; at < samples.length; at += 3) {
          point.set(samples[at], samples[at + 1], samples[at + 2]).applyMatrix4(toView)
          // a point behind the visitor has no place on screen
          if (point.z > -0.1) continue
          point.applyMatrix4(camera.projectionMatrix)
          const x = ((point.x + 1) / 2) * mount.clientWidth
          const y = ((1 - point.y) / 2) * mount.clientHeight
          outline.left = Math.min(outline.left, x)
          outline.right = Math.max(outline.right, x)
          outline.top = Math.min(outline.top, y)
          outline.bottom = Math.max(outline.bottom, y)
        }
      })
      // only the part on screen counts; none of it there is the same as out of sight
      outline.left = Math.max(0, outline.left)
      outline.right = Math.min(mount.clientWidth, outline.right)
      outline.top = Math.max(0, outline.top)
      outline.bottom = Math.min(mount.clientHeight, outline.bottom)
      if (outline.left >= outline.right || outline.top >= outline.bottom) return null
      return outline
    },
    cancel: () => {
      glide = null
      pendingSpot = null
      tourTarget = null
    },
    /**
     * A room has finished loading and is about to put the visitor at its door: stops any
     * movement, and gives back a function to call once they are there, which carries on to the
     * tour spot they were going to (or were at). In a room already loaded once, its exhibits are
     * ready first, so the tour has already set off by now and would otherwise be lost.
     */
    resumeAfterRoomLoad: () => {
      const target = tourTarget
      glide = null
      pendingSpot = null
      return () => {
        if (!target) return
        // arrived already: don't run its "on arrive" (its click rules) a second time
        const onArrive = target.arrived ? undefined : target.onArrive
        tourTarget = { ...target, onArrive }
        const spot = spotFor(target.objectId)
        pendingSpot = spot ? null : { objectId: target.objectId, onArrive }
        if (spot) startGlide(spot.stand.x, spot.stand.z, { showMarker: false, facing: facingFrom(spot.stand, spot.look), onArrive })
      }
    },
    /** One frame: move and turn toward the glide's end. `steering` (keys or joystick) cancels it. */
    update: (delta: number, playing: boolean, steering: boolean) => {
      // ── OPTIMISE #9b · EVERY FRAME, a small slice of the work ──────────────────────
      // 1. count the frame (used by roomKeyNow, #5)
      // 2. if the visitor is waiting on a spot (#8) and it's now ready, start walking
      // 3. every PREPARE_EVERY frames, re-check the room's exhibits (models that just loaded
      //    get queued, #9a)
      // 4. run the queue for this frame's time budget (#1, #6)
      // 5. leaving Play throws the queue away
      frameCount += 1
      // a tour spot gone to before it was worked out (or its exhibit had loaded)
      if (pendingSpot && playing) {
        const spot = spotFor(pendingSpot.objectId)
        if (spot) {
          const { onArrive } = pendingSpot
          pendingSpot = null
          startGlide(spot.stand.x, spot.stand.z, { showMarker: false, facing: facingFrom(spot.stand, spot.look), onArrive })
        }
      } else if (!playing) pendingSpot = null
      if (playing && frameCount % PREPARE_EVERY === 0) for (const objectId of preparing) spotFor(objectId)
      // a little more of the spots being worked out
      if (playing && jobs.size > 0) runJobs(pendingSpot?.objectId ?? null)
      else if (!playing) jobs.clear()
      // ── end of OPTIMISE #9b ─────────────────────────────────────────────────────────
      if (!playing || steering) glide = null
      if (glide) {
        const toTarget = glide.target.clone().sub(camera.position)
        toTarget.y = 0
        const distance = toTarget.length()
        const step = WALK_SPEED * 1.2 * delta
        // blocked on the way (the visitor slides along walls, but can't get round a corner): stop there
        if (distance > step) {
          if (distance < (glide.closest ?? Infinity) - STUCK_GAIN) {
            glide.closest = distance
            glide.stuckFor = 0
          } else glide.stuckFor = (glide.stuckFor ?? 0) + delta
        }
        if ((glide.stuckFor ?? 0) > STUCK_TIME) glide = null
      }
      if (glide) {
        const toTarget = glide.target.clone().sub(camera.position)
        toTarget.y = 0
        const distance = toTarget.length()
        const step = WALK_SPEED * 1.2 * delta
        if (distance > step) camera.position.addScaledVector(toTarget, step / distance)
        else camera.position.set(glide.target.x, camera.position.y, glide.target.z)
        let turned = true
        if (glide.facing) {
          const ease = Math.min(1, delta * 4)
          yaw.current += turnBetween(yaw.current, glide.facing.yaw) * ease
          pitch.current += (glide.facing.pitch - pitch.current) * ease
          camera.rotation.order = 'YXZ'
          camera.rotation.set(pitch.current, yaw.current, 0)
          turned = Math.abs(turnBetween(yaw.current, glide.facing.yaw)) < 0.01 && Math.abs(glide.facing.pitch - pitch.current) < 0.01
        }
        if (distance <= step && turned) {
          const arrived = glide
          glide = null
          if (arrived.facing && tourTarget) tourTarget.arrived = true
          arrived.onArrive?.()
        }
      }
      marker.visible = !!glide?.showMarker
      drawPath()
    },
    dispose: () => {
      standCache.clear()
      jobs.clear()
      scene.remove(marker, pathDots, ghostMarker, ghostDots)
      for (const mesh of [ring, dot, fill]) mesh.geometry.dispose()
      pathDots.geometry.dispose()
      pathDots.dispose()
      ghostDots.dispose()
      markerMaterial.dispose()
      fillMaterial.dispose()
      ghostMaterial.dispose()
    },
  }
}
