/**
 * @file        roomsNewBadge.ts
 * @project     VectorSpace
 * @author      Daniel
 * @brief       Browser-only fallback for the rooms button's "New" badge, for offline mode and
 *              teacher previews. With a server it is saved on the account (api/tutorial.ts).
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

// If storage is off or full, the badge may just show again
const SEEN_KEY = "vectorspace.roomsNewSeen";

export const roomsNewSeen = (): boolean => {
  // Playwright tests skip it, so the button's name stays the same
  if (typeof navigator !== "undefined" && navigator.webdriver) return true;
  try {
    return localStorage.getItem(SEEN_KEY) === "yes";
  } catch {
    return false;
  }
};

export const markRoomsNewSeen = (): void => {
  try {
    localStorage.setItem(SEEN_KEY, "yes");
  } catch {
    // storage is off: nothing to remember it in
  }
};
