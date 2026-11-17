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
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { apiFetch, type GetToken } from "./client";

/** True when this account has already seen the tips. An older server without the field reads as false. */
export const fetchTutorialSeen = async (getToken: GetToken): Promise<boolean> =>
  (await apiFetch<{ tutorial_seen?: boolean }>(getToken, "/me")).tutorial_seen ?? false;

/** Remember on the account that the tips were shown and closed. Safe to call twice. */
export const saveTutorialSeen = (getToken: GetToken): Promise<void> =>
  apiFetch<void>(getToken, "/me/tutorial-seen", { method: "POST" });
