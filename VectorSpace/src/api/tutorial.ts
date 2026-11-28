/**
 * @file        tutorial.ts
 * @project     VectorSpace
 * @author      Daniel
 * @brief       Whether this account has already been shown the editor's "Getting started" tips,
 *              saved on the account (actors.tutorial_seen) so it follows the student to any
 *              computer, including a shared one at school.
 *
 *                GET  /me                -> { ..., tutorial_seen }
 *                POST /me/tutorial-seen  -> 204, sets it to true
 *              The rooms button's "New" badge works the same way (rooms_new_seen,
 *              POST /me/rooms-new-seen).
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { apiFetch, type GetToken } from "./client";

/** What this account has already seen, from one GET /me. A missing field reads as false. */
export interface SeenFlags {
  tutorialSeen: boolean;
  roomsNewSeen: boolean;
}

export const fetchSeenFlags = async (getToken: GetToken): Promise<SeenFlags> => {
  const me = await apiFetch<{ tutorial_seen?: boolean; rooms_new_seen?: boolean }>(getToken, "/me");
  return { tutorialSeen: me.tutorial_seen ?? false, roomsNewSeen: me.rooms_new_seen ?? false };
};

/** Remember on the account that the tips were shown and closed. Safe to call twice. */
export const saveTutorialSeen = (getToken: GetToken): Promise<void> =>
  apiFetch<void>(getToken, "/me/tutorial-seen", { method: "POST" });

/** Remember on the account that the rooms button was pressed. Safe to call twice. */
export const saveRoomsNewSeen = (getToken: GetToken): Promise<void> =>
  apiFetch<void>(getToken, "/me/rooms-new-seen", { method: "POST" });
