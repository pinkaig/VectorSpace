/**
 * @file        ZoneDomeIcon.tsx
 * @project     Spatial Experience Builder
 * @author      Chloe Lau Rey En
 * @brief       The dashed amber half-dome that stands for a zone, as in the approved prototype.
 * @responsibility
 *              One drawing for every place a zone is shown as an icon: the catalogue's Zone
 *              button, the Zones tip (with a small box inside) and the zone panel.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */

type ZoneDomeIconProps = {
  size?: number // width in px; the height follows
  withThing?: boolean // a small purple box inside the dome, as in the Zones tip
}

export function ZoneDomeIcon({ size = 18, withThing = false }: ZoneDomeIconProps) {
  const small = size < 40 // small icons get thicker dashes so they still read as dashed
  return (
    <svg width={size} height={size * 0.68} viewBox="0 0 80 54" fill="none" aria-hidden="true">
      {small
        ? <path d="M4 44 H76" stroke="#C98414" strokeWidth="6" strokeLinecap="round" />
        : <ellipse cx="40" cy="44" rx="34" ry="8" fill="#FFF5E3" stroke="#C98414" strokeWidth="2" strokeDasharray="4 3" />}
      <path d="M6 44 A34 34 0 0 1 74 44" fill="#F3D29C" fillOpacity="0.45" stroke="#C98414" strokeWidth={small ? 6 : 2.5} strokeDasharray={small ? '10 7' : '5 4'} strokeLinecap="round" />
      {withThing && (
        <g stroke="#4A3BC4" strokeWidth="1.5" strokeLinejoin="round">
          <path d="M40 22 L50 27 L40 32 L30 27 Z" fill="#D6CCF5" />
          <path d="M30 27 L40 32 L40 43 L30 38 Z" fill="#8F80E6" />
          <path d="M50 27 L40 32 L40 43 L50 38 Z" fill="#6E5DDB" />
        </g>
      )}
    </svg>
  )
}