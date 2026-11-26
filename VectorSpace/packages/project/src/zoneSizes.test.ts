/**
 * @file        zoneSizes.test.ts
 * @project     Spatial Experience Builder
 * @author      Chloe Lau Rey En
 * @brief       Tests for the zone sizes and wrap maths.
 * @responsibility
 *              Checks the footprint centre, the auto-picked size, and when + and − grey out.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
import { describe, expect, it } from 'vitest'
import { domeFitAcross, smallestFittingSize, wrapFootprint, zoneSizeSteps } from './zoneSizes'

describe('wrapFootprint', () => {
  it('returns null when nothing is wrapped', () => {
    expect(wrapFootprint([])).toBeNull()
  })

  it('centres on the combined floor rectangle and measures its diagonal', () => {
    const footprint = wrapFootprint([
      { minX: 0, maxX: 1, minZ: 0, maxZ: 1, floorY: 0.2, topY: 1 },
      { minX: 2, maxX: 3, minZ: 3, maxZ: 4, floorY: 0, topY: 0.5 },
    ])
    expect(footprint?.centre).toEqual([1.5, 0, 2]) // middle of 0..3 and 0..4, on the lowest bottom
    expect(footprint?.across).toBeCloseTo(5) // a 3 by 4 rectangle has a 5 m diagonal
    expect(footprint?.height).toBeCloseTo(1) // from the lowest bottom (0) to the highest top (1)
  })
})

describe('smallestFittingSize', () => {
  it('picks the smallest size that holds everything', () => {
    expect(smallestFittingSize(1.5)).toBe('small') // exactly fits
    expect(smallestFittingSize(1.6)).toBe('medium')
    expect(smallestFittingSize(2)).toBe('medium')
    expect(smallestFittingSize(7)).toBe('extraBig') // nothing fits, so the biggest
  })
})

describe('zoneSizeSteps', () => {
  it('greys out + at Extra big', () => {
    expect(zoneSizeSteps('extraBig', 1, 20).bigger).toBeNull()
  })

  it('greys out + when the next size is wider than the floor', () => {
    expect(zoneSizeSteps('medium', 1, 3).bigger).toBeNull() // Big is 4 m, the floor is 3 m
  })

  it('allows + when the floor has room', () => {
    expect(zoneSizeSteps('medium', 1, 20).bigger).toBe('big')
  })

  it('greys out − at the smallest size that fits', () => {
    expect(zoneSizeSteps('medium', 2, 20).smaller).toBeNull() // 2 m needs Medium
  })

  it('allows − down to the fitting size', () => {
    expect(zoneSizeSteps('big', 1, 20).smaller).toBe('medium')
  })

  it('greys out − at Small', () => {
    expect(zoneSizeSteps('small', 0.5, 20).smaller).toBeNull()
  })
})

describe('domeFitAcross', () => {
  it('uses the width when the things are short', () => {
    expect(domeFitAcross({ centre: [0, 0, 0], across: 3, height: 0.5 })).toBe(3)
  })

  it('grows for tall things so the dome stays round', () => {
    expect(domeFitAcross({ centre: [0, 0, 0], across: 1, height: 1.6 })).toBeCloseTo(3.5) // (1.6 + 0.15) × 2
  })
})