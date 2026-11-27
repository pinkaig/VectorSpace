/**
 * @file        placementRules.ts
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @brief       Where things may stand in a room. The floor in front of every door is kept clear,
 *              so in Play a visitor (who can't walk through things, collision.ts) always has room
 *              to reach the door and click it. Anything placed there, or hanging off the floor, is
 *              refused: the editor shows those parts red while placing and moving, and green where
 *              a thing fits. The teacher's suggested spots and starter objects follow the same rules.
 *
 *              Areas are rectangles on the floor, lined up with the room (doors are always on one of
 *              the four walls), in world metres.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

/**
 * A rectangle on the floor, lined up with the room's walls. A thing's own area can also say how high
 * it reaches (metres above the floor: its lowest and highest point); without them it counts as
 * standing on the floor at a person's height.
 */
export type FloorArea = { minX: number; maxX: number; minZ: number; maxZ: number; bottom?: number; top?: number }

/** Why a thing can't go somewhere: in front of a door, or (partly) off the floor. */
export type PlacementProblem = 'door' | 'outside'

// ---- settings: change these to make the clear space in front of doors bigger or smaller ----
/** How far into the room, from the door, the floor is kept clear (metres). */
export const KEEP_CLEAR_DEPTH = 2.2
/** How wide the clear space is, side to side (metres): the door (2.5 m) plus room either side. */
export const KEEP_CLEAR_WIDTH = 3.5
/** How far back into the wall the clear space starts, so a thing can't squeeze in by the frame. */
const KEEP_CLEAR_BEHIND = 0.3
/**
 * A thing hanging at least this high (its lowest point, metres above the floor) may be over the red:
 * visitors walk under it. Play's collision reaches 2.0 m (eye height 1.7 m plus the 0.3 m capsule,
 * collision.ts); this leaves a little headroom. The door below it can still be clicked.
 */
export const HANG_CLEARANCE = 2.1
/** A thing no taller than this (a rug, a footprint) may lie on the red: visitors step over it (collision.ts STEP). */
export const STEP_OVER = 0.35

/** A thing reaches into the height visitors walk through: not hung above it, not lying flat below it. */
export const inWalkingBand = (area: FloorArea): boolean =>
  !((area.bottom !== undefined && area.bottom >= HANG_CLEARANCE) || (area.top !== undefined && area.top <= STEP_OVER))

/** The floor kept clear in front of a door. `point`: the doorway on the floor; `inward`: the step into the room. */
export const doorKeepClear = (point: { x: number; z: number }, inward: { x: number; z: number }): FloorArea => {
  const half = KEEP_CLEAR_WIDTH / 2
  // across the door runs along the wall: x for a north or south door, z for an east or west one
  const acrossX = Math.abs(inward.z) > Math.abs(inward.x)
  const nearX = point.x - inward.x * KEEP_CLEAR_BEHIND
  const nearZ = point.z - inward.z * KEEP_CLEAR_BEHIND
  const farX = point.x + inward.x * KEEP_CLEAR_DEPTH
  const farZ = point.z + inward.z * KEEP_CLEAR_DEPTH
  return acrossX
    ? { minX: point.x - half, maxX: point.x + half, minZ: Math.min(nearZ, farZ), maxZ: Math.max(nearZ, farZ) }
    : { minX: Math.min(nearX, farX), maxX: Math.max(nearX, farX), minZ: point.z - half, maxZ: point.z + half }
}

/** A square area of `radius` around a point, e.g. a suggested spot's ring. */
export const areaAround = (x: number, z: number, radius: number): FloorArea => ({ minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius })

/** The two areas share some floor (touching edges don't count). */
export const overlaps = (a: FloorArea, b: FloorArea): boolean => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ

// a thing may hang over the floor's edge by this much (models are rarely trimmed tight, and walls are thin)
const EDGE_SLACK = 0.05

/** Whether a thing taking up `footprint` may stand there: null if it may, else why not. */
export const placementProblem = (footprint: FloorArea, floor: FloorArea | null, keepClear: readonly FloorArea[]): PlacementProblem | null => {
  // a thing hung high enough to walk under, or flat enough to step over, never blocks a door
  if (inWalkingBand(footprint) && keepClear.some((area) => overlaps(footprint, area))) return 'door'
  if (floor && (footprint.minX < floor.minX - EDGE_SLACK || footprint.maxX > floor.maxX + EDGE_SLACK || footprint.minZ < floor.minZ - EDGE_SLACK || footprint.maxZ > floor.maxZ + EDGE_SLACK)) return 'outside'
  return null
}

// how far past the red a thing moved out of a door's way ends up (metres)
const PUSH_GAP = 0.05

const shifted = (area: FloorArea, dx: number, dz: number): FloorArea => ({ ...area, minX: area.minX + dx, maxX: area.maxX + dx, minZ: area.minZ + dz, maxZ: area.maxZ + dz })

/**
 * The smallest move (x, z) that takes a thing out of every door's way while keeping it on the
 * floor: [0, 0] if it isn't in the way, null if there is nowhere it fits (too big for the room
 * with its doors). Tries leaving each red patch it is in by each of its four sides, and then a
 * second patch's sides on top, so a thing caught between two doors can still find a way out.
 */
export const clearOfDoorways = (footprint: FloorArea, floor: FloorArea | null, keepClear: readonly FloorArea[]): [number, number] | null => {
  if (placementProblem(footprint, floor, keepClear) === null) return [0, 0]
  // the moves that take `area` just out of `zone` by one of its sides
  const exits = (area: FloorArea, zone: FloorArea): [number, number][] => [
    [zone.maxX - area.minX + PUSH_GAP, 0],
    [zone.minX - area.maxX - PUSH_GAP, 0],
    [0, zone.maxZ - area.minZ + PUSH_GAP],
    [0, zone.minZ - area.maxZ - PUSH_GAP],
  ]
  let best: [number, number] | null = null
  const consider = (dx: number, dz: number) => {
    if (placementProblem(shifted(footprint, dx, dz), floor, keepClear) !== null) return
    if (!best || Math.hypot(dx, dz) < Math.hypot(best[0], best[1])) best = [dx, dz]
  }
  for (const zone of keepClear.filter((area) => overlaps(footprint, area))) {
    for (const [dx, dz] of exits(footprint, zone)) {
      consider(dx, dz)
      // still in another door's way: leave that one too
      const moved = shifted(footprint, dx, dz)
      for (const other of keepClear.filter((area) => area !== zone && overlaps(moved, area))) {
        for (const [ex, ez] of exits(moved, other)) consider(dx + ex, dz + ez)
      }
    }
  }
  return best
}

// "the Bench", "the Bench and spot 2", "the Bench, Mammoth and spot 2"
const listOf = (names: readonly string[]) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

/** What to tell the user after things (by name) were moved out of the way of a new door; null if none were. */
export const clearedDoorwayMessage = (names: readonly string[]): string | null =>
  names.length === 0 ? null : `Moved ${listOf(names)} out of the way of the new door.`

/** For things too big to move clear of a door that's already there (visitors can walk through them in Play). */
export const stuckDoorwayMessage = (names: readonly string[]): string =>
  `${listOf(names)} ${names.length === 1 ? 'is' : 'are'} too big to move out of the way of a door. Visitors can walk through in Play, but move or shrink ${names.length === 1 ? 'it' : 'them'} to clear the door.`

/** Why a room can't be added on a side: these things would block its door and can't be moved clear. */
export const blockedDoorwayMessage = (names: readonly string[]): string =>
  `Can't add a room there: ${listOf(names)} ${names.length === 1 ? 'is' : 'are'} too big to move out of the way of its door. Move or shrink ${names.length === 1 ? 'it' : 'them'} first.`

/** What to tell the user when a place is refused. */
export const placementMessage = (problem: PlacementProblem): string =>
  problem === 'door'
    ? `Too close to a door: visitors need that space to get through. Put it somewhere green, or hang it at least ${HANG_CLEARANCE} m up.`
    : "That's off the floor. Put it somewhere green."
