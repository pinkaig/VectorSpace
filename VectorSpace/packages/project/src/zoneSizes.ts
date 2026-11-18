/**
 * @file        zoneSizes.ts
 * @project     Spatial Experience Builder
 * @author      Chloe Lau Rey En
 * @brief       The four zone sizes from the approved prototype and the floor maths for
 *              wrapping things in a zone: where its middle goes and which size fits.
 * @responsibility
 *              One place for zone sizes so the Zone panel, the wrap action and the serializer
 *              agree. Pure maths only: no React, no Three.js.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */

export type ZoneSize = "small" | "medium" | "big" | "extraBig";

export interface ZoneSizeInfo {
  id: ZoneSize; // waht gets saved
  label: string; // waht the student sees in the Zone panel
  across: number; // in metres, edge to edge of the floor ring
}

// smallest first; +  and - step cycle through this list
export const ZONE_SIZES: readonly ZoneSizeInfo[] = [
  { id: "small", label: "Small", across: 1.5 },
  { id: "medium", label: "Medium", across: 2.5 },
  { id: "big", label: "Big", across: 4 },
  { id: 'extraBig', label: 'Extra big', across: 6 },
];

// true if a value from a loaded save is one of our four sizes; the serializer uses this to reject bad saves
export const isZoneSize = (value: unknown): value is ZoneSize =>
  ZONE_SIZES.some((size) => size.id == value);

// full info for a size; falls back to Medium so the panel never crashes on a bad value
export const zoneSizeInfo = (size: ZoneSize): ZoneSizeInfo =>
  ZONE_SIZES.find((item) => item.id === size) ?? ZONE_SIZES[1];

// dome's radius
export const zoneRadius = (size: ZoneSize): number =>
  zoneSizeInfo(size).across / 2;

// one thing's floor recangle in world metres, measured by the viewport from it's bounding box
export interface FloorRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floorY: number; // bottom of the thing
  topY: number // the top of the thing
}

export interface WrapFootprint {
  centre: [number, number, number]; // middle of the combmined rectangle, at the lowest bottom
  across: number; // width of the smallest circle holding the whole rectangle (its diagonal)
  height: number // from the lowest bottom to the highest top, for a round dome
}

// middle of everything's combined floor rectangle, and how wide a ring must be to hold it all
export const wrapFootprint = (
  rects: readonly FloorRect[],
): WrapFootprint | null => {
  if (rects.length === 0) return null;
  const minX = Math.min(...rects.map((rect) => rect.minX));
  const maxX = Math.max(...rects.map((rect) => rect.maxX));
  const minZ = Math.min(...rects.map((rect) => rect.minZ));
  const maxZ = Math.max(...rects.map((rect) => rect.maxZ));
  const floorY = Math.min(...rects.map((rect) => rect.floorY));
  const topY = Math.max(...rects.map((rect) => rect.topY)) // the highest top of all things
  return {
    centre: [(minX + maxX) / 2, floorY, (minZ + maxZ) / 2],
    across: Math.hypot(maxX - minX, maxZ - minZ), // diagonal: a ring this wide reaches all four corners
    height: topY - floorY, // how tall the things stand
  };
};

// smallest size whole ring holds 'across'; extra big when none does
export const smallestFittingSize = (across: number): ZoneSize =>
  (
    ZONE_SIZES.find((size) => size.across >= across) ??
    ZONE_SIZES[ZONE_SIZES.length - 1]
  ).id;

// how wide a round dome must be to cover everything: wide enough for the floor rectangle, tall enough for the tallest thing
export const domeFitAcross = (footprint: WrapFootprint): number =>
  Math.max(footprint.across, (footprint.height + 0.15) * 2) // a half-dome is half as tall as it is wide; 15 cm headroom, as the dome drawing uses

// waht + and - would change to: null = button greyed out
export const zoneSizeSteps = (
  size: ZoneSize,
  fitAcross: number,
  floorAcross: number,
): { bigger: ZoneSize | null; smaller: ZoneSize | null } => {
    const index = ZONE_SIZES.findIndex((item) => item.id === size)
    const up = ZONE_SIZES[index + 1] // next size up; undefined at Extra Big
    const down = ZONE_SIZES[index - 1] // next size down
    const minIndex = ZONE_SIZES.findIndex((item) => item.id === smallestFittingSize(fitAcross)) // smallest size still fits everything
    return {
        bigger: up && up.across <= floorAcross ? up.id : null, // + greys out  at Extra Big or when it would be wider than the floor
        smaller: down && index - 1 >= minIndex ? down.id: null // - greys out once going smaller would no longer fit everything
    }
};
