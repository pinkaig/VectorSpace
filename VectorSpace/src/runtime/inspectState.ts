/**
 * @file        inspectState.ts
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @brief       Whether Look closer (InspectView) is open over Play. It sits on top of everything,
 *              so its Esc ("Back") comes first: an info card left open underneath (TextPanelHost)
 *              leaves Esc alone while it is.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

let open = 0

/** InspectView: call when it opens; the function it returns, when it closes. */
export const markInspectOpen = () => {
  open += 1
  return () => { open = Math.max(0, open - 1) }
}

/** True while Look closer is open. */
export const isInspectOpen = () => open > 0
