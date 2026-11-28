/**
 * @file        roomLighting.ts
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @brief       The lighting moods a room can have, as "Your rooms" > Style offers them. A room's
 *              pick is saved on it (SceneData.light); the viewport lights the room to match
 *              (viewport/roomLighting.ts). "Spotlight" is the tour's showcase, not a mood.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import type { LightMood, RoomSky } from '../project/model'

// A room with no mood picked yet: today's even daylight
export const DEFAULT_LIGHT_MOOD: LightMood = 'bright'

// A room with nothing picked above it has a ceiling (viewport/roomEnclosure.ts)
export const DEFAULT_SKY: RoomSky = 'ceiling'

// The "Above" buttons in "Your rooms" > Style, in order: a ceiling, or a painted sky
export const ROOM_SKIES: readonly { id: RoomSky; label: string; hint: string; swatch: string }[] = [
  { id: 'ceiling', label: 'Ceiling', hint: 'A ceiling over the room in Play', swatch: 'sky-ceiling' },
  { id: 'day', label: 'Day', hint: 'Open to a blue daytime sky', swatch: 'sky-day' },
  { id: 'sunset', label: 'Sunset', hint: 'Open to an orange evening sky', swatch: 'sky-sunset' },
  { id: 'night', label: 'Night', hint: 'Open to a starry night sky', swatch: 'sky-night' },
]

// The Lighting buttons in "Your rooms" > Style, in order. `swatch` is the CSS class of the little
// pattern on the button (styles.css, .rooms-swatch-*).
export const LIGHT_MOODS: readonly { id: LightMood; label: string; hint: string; swatch: string }[] = [
  { id: 'bright', label: 'Bright', hint: 'Even daylight', swatch: 'light-bright' },
  { id: 'warm', label: 'Warm', hint: 'Cosy evening lamps', swatch: 'light-warm' },
  { id: 'dramatic', label: 'Dramatic', hint: 'Dim room, exhibits glow', swatch: 'light-dramatic' },
]
