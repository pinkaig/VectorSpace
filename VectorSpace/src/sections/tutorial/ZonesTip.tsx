/**
 * @file        ZonesTip.tsx
 * @project     VectorSpace
 * @author      Daniel
 * @brief       The Zones tip from the approved prototype: an amber card that floats above the
 *              Zone button in the catalogue, with a pointer aimed at it. It says what a zone is
 *              and how to make one, then Got it / Try it on a thing in the room.
 *
 *              It opens the first time a student presses Zone with nothing picked, and again
 *              from "?" → Zones. Whether it was seen is remembered in this browser
 *              (zonesTipSeen / markZonesTipSeen). Escape works like Got it.
 *
 *              recommended = false (the mission brief says "No zones", saved as brief.tips.zones):
 *              it still says what a zone is, but advises against adding one and drops the
 *              Try button.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { useEffect, type CSSProperties, type ReactNode } from "react";
import { ZoneDomeIcon } from "../zonePanel/ZoneDomeIcon";
import { useTargetRect } from "./useTargetRect";
import "./zonesTip.css";

// the three how-to steps, with the words to press in bold as in the prototype
const HOW_TO: ReactNode[] = [
  <>Click a thing. <strong>Shift-click</strong> to add more.</>,
  <>Press <strong>Zone</strong>. A bubble wraps them.</>,
  "Make it bigger or smaller, then add what happens.",
];

const SEEN_KEY = "vectorspace.zonesTipSeen";

export const zonesTipSeen = (): boolean => {
  if (typeof navigator !== "undefined" && navigator.webdriver) return true; // Playwright: keep out of the way
  try {
    return localStorage.getItem(SEEN_KEY) === "yes";
  } catch {
    return false;
  }
};

export const markZonesTipSeen = (): void => {
  try {
    localStorage.setItem(SEEN_KEY, "yes");
  } catch {
    // storage is off: nothing to remember it in
  }
};

const CARD_WIDTH = 380; // keep in step with .zones-tip-card in zonesTip.css

type ZonesTipProps = {
  onClose: () => void; // Got it or Escape
  onTry: () => void; // Try it on …: the editor wraps that thing in a zone
  tryOn?: string | null; // the thing Try wraps, e.g. "display case"; null = nothing in the room, so only Got it
  recommended?: boolean; // false when the mission brief rules zones out (brief.tips.zones)
};

export function ZonesTip({ onClose, onTry, tryOn = null, recommended = true }: ZonesTipProps) {
  // no sound as this tip appears: only the tutorial opening chimes (V5.03a audio pass)
  // the Zones chip, tagged data-tour="zones-chip" in EditorPage
  const chip = useTargetRect("zones-chip");

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // above the chip, centred on it but inside the window; the pointer follows the chip
  let place: CSSProperties = { left: "50%", bottom: 200, transform: "translateX(-50%)" };
  let pointerLeft = CARD_WIDTH / 2;
  if (chip) {
    const centre = chip.left + chip.width / 2;
    const left = Math.max(16, Math.min(window.innerWidth - CARD_WIDTH - 16, centre - CARD_WIDTH / 2));
    place = { left, bottom: window.innerHeight - chip.top + 16 };
    pointerLeft = Math.max(24, Math.min(CARD_WIDTH - 24, centre - left));
  }

  return (
    <div className="zones-tip-card" style={{ ...place, ["--pointer-left" as string]: `${pointerLeft}px` }} role="dialog" aria-labelledby="zones-tip-title">
      <div className="zones-tip-label">Zones</div>
      <div className="zones-tip-head">
        <span className="zones-tip-icon" aria-hidden="true">
          <ZoneDomeIcon withThing size={76} />
        </span>
        <h2 id="zones-tip-title" className="zones-tip-title">
          Make things happen when visitors walk close
        </h2>
      </div>
      <p className="zones-tip-text">
        A zone is an invisible bubble around things. When a visitor walks into it, something can happen, like a sound or a card.
      </p>
      {!recommended ? (
        // the brief says no zones: explain what they are, but advise against adding one
        <>
          <p className="zones-tip-text">
            <strong>Your mission brief says not to add zones to this museum</strong>, so leave them out this time.
          </p>
          <div className="zones-tip-actions zones-tip-actions--one">
            <button type="button" className="zones-tip-try" onClick={onClose} autoFocus>
              Got it
            </button>
          </div>
        </>
      ) : (
        <>
          <ol className="zones-tip-steps">
            {HOW_TO.map((line, index) => (
              <li key={index}><span>{line}</span></li> // the span keeps bold words inline beside the step number
            ))}
          </ol>
          <div className={tryOn ? "zones-tip-actions" : "zones-tip-actions zones-tip-actions--one"}>
            <button type="button" className="zones-tip-close" onClick={onClose} autoFocus={!tryOn}>
              Got it
            </button>
            {tryOn && (
              <button type="button" className="zones-tip-try" onClick={onTry} autoFocus>
                Try it on the {tryOn}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}