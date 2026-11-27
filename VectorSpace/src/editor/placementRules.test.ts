import { describe, expect, it } from 'vitest'
import { areaAround, clearOfDoorways, doorKeepClear, HANG_CLEARANCE, KEEP_CLEAR_DEPTH, KEEP_CLEAR_WIDTH, overlaps, placementProblem, STEP_OVER } from './placementRules'

const floor = { minX: -8, maxX: 8, minZ: -6, maxZ: 6 }

describe('placement rules', () => {
  it('keeps the floor in front of a north door clear, into the room', () => {
    // a north door at the top wall (z = -6), the room is toward +z
    const area = doorKeepClear({ x: 2, z: -6 }, { x: 0, z: 1 })
    expect(area.maxX - area.minX).toBeCloseTo(KEEP_CLEAR_WIDTH)
    expect(area.minX).toBeCloseTo(2 - KEEP_CLEAR_WIDTH / 2)
    expect(area.maxZ).toBeCloseTo(-6 + KEEP_CLEAR_DEPTH)
    expect(area.minZ).toBeLessThan(-6) // a little into the wall too
  })

  it('turns the clear space for an east door (along z, into -x)', () => {
    const area = doorKeepClear({ x: 8, z: 0 }, { x: -1, z: 0 })
    expect(area.maxZ - area.minZ).toBeCloseTo(KEEP_CLEAR_WIDTH)
    expect(area.minX).toBeCloseTo(8 - KEEP_CLEAR_DEPTH)
    expect(area.maxX).toBeGreaterThan(8)
  })

  it('refuses a thing in front of a door, takes one beside it', () => {
    const door = doorKeepClear({ x: 0, z: -6 }, { x: 0, z: 1 })
    expect(placementProblem(areaAround(0, -5, 0.5), floor, [door])).toBe('door')
    expect(placementProblem(areaAround(4, -5, 0.5), floor, [door])).toBeNull()
    expect(placementProblem(areaAround(0, 0, 0.5), floor, [door])).toBeNull()
  })

  it('refuses a thing hanging off the floor', () => {
    expect(placementProblem(areaAround(7.8, 0, 0.5), floor, [])).toBe('outside')
    expect(placementProblem(areaAround(7.4, 0, 0.5), floor, [])).toBeNull()
  })

  it('counts only shared floor as overlapping, not touching edges', () => {
    expect(overlaps(areaAround(0, 0, 1), areaAround(2, 0, 1))).toBe(false)
    expect(overlaps(areaAround(0, 0, 1), areaAround(1.9, 0, 1))).toBe(true)
  })

  it('moves a thing in front of a new door the shortest way out of the red, staying on the floor', () => {
    const door = doorKeepClear({ x: 0, z: -6 }, { x: 0, z: 1 })
    const bench = areaAround(0, -5, 0.5)
    const [dx, dz] = clearOfDoorways(bench, floor, [door])!
    const moved = { minX: bench.minX + dx, maxX: bench.maxX + dx, minZ: bench.minZ + dz, maxZ: bench.maxZ + dz }
    expect(placementProblem(moved, floor, [door])).toBeNull()
    expect(Math.hypot(dx, dz)).toBeLessThan(2) // out by the nearest side, not across the room
    expect(clearOfDoorways(areaAround(5, 0, 0.5), floor, [door])).toEqual([0, 0])
  })

  it('finds a way out of two doors at once, or says there is none', () => {
    const doors = [doorKeepClear({ x: 0, z: -6 }, { x: 0, z: 1 }), doorKeepClear({ x: -8, z: -4 }, { x: 1, z: 0 })]
    const corner = areaAround(-6.5, -4.5, 0.5)
    const way = clearOfDoorways(corner, floor, doors)
    expect(way).not.toBeNull()
    // a thing as wide as the room, with a door on every wall, can't go anywhere
    const everyWall = [
      doorKeepClear({ x: 0, z: -6 }, { x: 0, z: 1 }), doorKeepClear({ x: 0, z: 6 }, { x: 0, z: -1 }),
      doorKeepClear({ x: -8, z: 0 }, { x: 1, z: 0 }), doorKeepClear({ x: 8, z: 0 }, { x: -1, z: 0 }),
    ]
    expect(clearOfDoorways({ minX: -7, maxX: 7, minZ: -3, maxZ: 3 }, floor, everyWall)).toBeNull()
  })

  it('lets a thing hang over the red if visitors can walk under it, or lie there if they can step over it', () => {
    const door = doorKeepClear({ x: 0, z: -6 }, { x: 0, z: 1 })
    const spot = areaAround(0, -5, 0.5)
    // hung with its lowest point at the clearance or higher: fine
    expect(placementProblem({ ...spot, bottom: HANG_CLEARANCE, top: HANG_CLEARANCE + 1 }, floor, [door])).toBeNull()
    // a little lower reaches into the walking height: refused
    expect(placementProblem({ ...spot, bottom: HANG_CLEARANCE - 0.2, top: HANG_CLEARANCE + 1 }, floor, [door])).toBe('door')
    // flat enough to step over: fine; a bench is not
    expect(placementProblem({ ...spot, bottom: 0, top: STEP_OVER }, floor, [door])).toBeNull()
    expect(placementProblem({ ...spot, bottom: 0, top: 0.5 }, floor, [door])).toBe('door')
    // and nothing to move out of the way when a door is added
    expect(clearOfDoorways({ ...spot, bottom: 2.5, top: 4 }, floor, [door])).toEqual([0, 0])
  })
})
