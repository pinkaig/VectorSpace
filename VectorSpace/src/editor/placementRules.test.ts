import { describe, expect, it } from 'vitest'
import { areaAround, clearOfDoorways, doorKeepClear, HANG_CLEARANCE, KEEP_CLEAR_DEPTH, KEEP_CLEAR_WIDTH, overlaps, overlapsInSpace, placementProblem, STEP_OVER, TOUCH_SLACK } from './placementRules'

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
    // a small exhibit on the floor (a fossil 30 cm tall) is in the doorway too
    expect(placementProblem({ ...spot, bottom: 0, top: 0.3 }, floor, [door])).toBe('door')
    // and an exhibit is never stepped over, however flat (a trilobite a few cm tall)
    expect(placementProblem({ ...spot, bottom: 0, top: 0.04, exhibit: true }, floor, [door])).toBe('door')
    // but hung high enough, even an exhibit can be over the red
    expect(placementProblem({ ...spot, bottom: HANG_CLEARANCE, top: HANG_CLEARANCE + 0.5, exhibit: true }, floor, [door])).toBeNull()
    // and nothing to move out of the way when a door is added
    expect(clearOfDoorways({ ...spot, bottom: 2.5, top: 4 }, floor, [door])).toEqual([0, 0])
  })
})

describe('things, the floor and the ceiling', () => {
  const room = { minX: -6, maxX: 6, minZ: -6, maxZ: 6 }
  const pedestal = { ...areaAround(0, 0, 0.5), bottom: 0, top: 1 }

  it('refuses a thing that would go into another thing', () => {
    const skull = { ...areaAround(0.3, 0, 0.4), bottom: 0, top: 0.6 }
    expect(placementProblem(skull, room, [], { others: [pedestal] })).toBe('overlap')
    // somewhere free: fine
    expect(placementProblem({ ...skull, minX: 2, maxX: 2.8 }, room, [], { others: [pedestal] })).toBeNull()
  })

  it('lets things touch: side by side, or standing on top of another', () => {
    const beside = { minX: 0.5, maxX: 1.5, minZ: -0.5, maxZ: 0.5, bottom: 0, top: 1 }
    const onTop = { ...areaAround(0, 0, 0.3), bottom: 1, top: 1.4 }
    expect(overlapsInSpace(beside, pedestal)).toBe(false)
    expect(placementProblem(onTop, room, [], { others: [pedestal] })).toBeNull()
    // pressed in by a hair (an untrimmed model) still counts as touching
    expect(placementProblem({ ...onTop, bottom: 1 - TOUCH_SLACK / 2 }, room, [], { others: [pedestal] })).toBeNull()
  })

  it('refuses a thing moved into the floor or poking through the ceiling', () => {
    expect(placementProblem({ ...areaAround(0, 0, 0.3), bottom: -0.2, top: 0.5 }, room, [], { lowest: 0 })).toBe('floor')
    // without a lowest (not being moved), a model dipping below its own base is fine
    expect(placementProblem({ ...areaAround(0, 0, 0.3), bottom: -0.2, top: 0.5 }, room, [])).toBeNull()
    expect(placementProblem({ ...areaAround(0, 0, 0.3), bottom: 2, top: 3.5 }, room, [], { ceiling: 3 })).toBe('ceiling')
    expect(placementProblem({ ...areaAround(0, 0, 0.3), bottom: 2, top: 2.9 }, room, [], { ceiling: 3 })).toBeNull()
    // no ceiling given (an open floor): no limit
    expect(placementProblem({ ...areaAround(0, 0, 0.3), bottom: 2, top: 9 }, room, [])).toBeNull()
  })

  it('refuses a thing that would cut into a wall', () => {
    const skull = { ...areaAround(0, 0, 0.4), bottom: 0, top: 0.6 }
    expect(placementProblem(skull, room, [], { hitsWall: () => true })).toBe('wall')
    expect(placementProblem(skull, room, [], { hitsWall: () => false })).toBeNull()
  })

})

describe('door red zone on the floor grid', () => {
  // grid lines every 1 m from (0.4, 0.4); a north wall at z = -5.7 with its door at x = 2.3
  const grid = { x: 0.4, z: 0.4, cell: 1 }
  const zone = doorKeepClear({ x: 2.3, z: -5.7 }, { x: 0, z: 1 }, grid)
  const onLine = (value: number, origin: number) => Math.abs((value - origin) - Math.round(value - origin)) < 1e-9

  it('covers whole squares: 4 across, its sides and far edge on grid lines', () => {
    expect(zone.maxX - zone.minX).toBeCloseTo(KEEP_CLEAR_WIDTH)
    expect(onLine(zone.minX, grid.x) && onLine(zone.maxX, grid.x)).toBe(true)
    expect(onLine(zone.maxZ, grid.z)).toBe(true) // the far edge, into the room
    // about KEEP_CLEAR_DEPTH deep from the wall, to the nearest line
    expect(Math.abs(zone.maxZ - (-5.7 + KEEP_CLEAR_DEPTH))).toBeLessThanOrEqual(0.5)
  })

  it('still covers the whole door (2.5 m wide)', () => {
    expect(zone.minX).toBeLessThanOrEqual(2.3 - 1.25)
    expect(zone.maxX).toBeGreaterThanOrEqual(2.3 + 1.25)
  })
})
