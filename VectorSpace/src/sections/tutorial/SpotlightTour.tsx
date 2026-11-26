/**
 * @file        SpotlightTour.tsx
 * @project     VectorSpace
 * @author      Daniel
 * @brief       The "Show me around" tour from the 3.06 prototype. It runs after the third
 *              kick-off tip when the student presses Show me around. The editor is dimmed
 *              except for one part, which gets a purple ring, and a card beside it explains
 *              that part ("1 of 5", dots, Skip / Back / Next). The five stops are:
 *              the step bar, the catalogue, the rooms menu, Play, and the "?" button.
 *
 *              Each stop points at an element by its data-tour name (see useTargetRect), so the
 *              editor only has to tag those five elements. If a stop's element is missing (for
 *              example the window is too narrow to show it), the card just sits in the middle.
 *
 *              The stops follow the mission brief: tourStops(false) tells the student to skip
 *              step 3 when the brief says no reactions (brief.tips.reactions).
 *
 *              Keys: Escape skips, Left / Right go back and forward.
 *              Clicks on the dimmed editor are blocked while the tour is open, so a student
 *              cannot wander off half way; the buttons on the card are the way out.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useUiSoundIn } from "../../audio";
import { useTargetRect } from "./useTargetRect";
import "./spotlightTour.css";

export type TourStop = {
  target: string; // the data-tour name of the element to light up
  title: string;
  text: string;
  place: "below" | "above"; // which side of the element the card goes
};

/**
 * The five stops, in order (3.06 prototype, "spotlight tour after the 3 tutorial cards").
 * reactionsOk = false (brief.tips.reactions): the step bar stop says to skip step 3.
 */
export function tourStops(reactionsOk = true): TourStop[] {
  return [
    {
      target: "steps",
      title: "Four steps to a museum",
      text: reactionsOk
        ? "Follow the steps from 1 to 4. Each one shows only the tools you need right now."
        : "Follow the steps from 1 to 4. Your mission brief says no reactions, so skip step 3 this time.",
      place: "below",
    },
    { target: "catalogue", title: "The catalogue", text: "Everything you can add lives here. Drag a thing into the room, or search for it.", place: "above" },
    { target: "rooms", title: "Rooms menu", text: "Add more rooms, change how a room looks (walls and floor), and pick background music.", place: "below" },
    { target: "play", title: "Play", text: "Walk through your museum exactly like a visitor would. Come back any time.", place: "below" },
    { target: "help", title: "Stuck? Press ?", text: "Help, shortcuts and these tips again live here.", place: "below" },
  ];
}

// the stops with no brief, as in the prototype
export const TOUR_STOPS: TourStop[] = tourStops();

const CARD_WIDTH = 360; // keep in step with .spot-card in spotlightTour.css
const GAP = 18; // space between the lit element and the card
const EDGE = 16; // never closer than this to the window's edge
const RING_PAD = 6; // the lit hole is a little bigger than the element

type SpotlightTourProps = {
  // Skip, Escape or Start building on the last stop
  onClose: () => void;
  stops?: TourStop[];
};

export function SpotlightTour({ onClose, stops = TOUR_STOPS }: SpotlightTourProps) {
  useUiSoundIn("ui.tip");
  const [index, setIndex] = useState(0);
  const stop = stops[index];
  const first = index === 0;
  const last = index === stops.length - 1;
  const rect = useTargetRect(stop.target);
  const nextRef = useRef<HTMLButtonElement>(null);

  const next = () => (last ? onClose() : setIndex(index + 1));
  const back = () => !first && setIndex(index - 1);

  // keys: Escape skips, arrows move. Uses the latest index each render.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight") next();
      else if (event.key === "ArrowLeft") back();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  // keyboard users land on Next each time the stop changes
  useEffect(() => nextRef.current?.focus(), [index]);

  // ── where the ring and the card go ──────────────────────────────────────
  let ringStyle: CSSProperties | undefined;
  let cardStyle: CSSProperties;
  if (rect) {
    ringStyle = {
      top: rect.top - RING_PAD,
      left: rect.left - RING_PAD,
      width: rect.width + RING_PAD * 2,
      height: rect.height + RING_PAD * 2,
    };
    // centre the card on the element, but keep it inside the window
    const centred = rect.left + rect.width / 2 - CARD_WIDTH / 2;
    const left = Math.max(EDGE, Math.min(window.innerWidth - CARD_WIDTH - EDGE, centred));
    cardStyle =
      stop.place === "above"
        ? // "bottom" so we never need to know how tall the card is
          { left, bottom: window.innerHeight - (rect.top - RING_PAD) + GAP }
        : { left, top: rect.top + rect.height + RING_PAD + GAP };
  } else {
    // the element is not on screen: middle of the window, with a plain dim behind
    cardStyle = { left: "50%", top: "50%", transform: "translate(-50%, -50%)" };
  }

  return (
    <div className="spot-layer">
      {/* blocks clicks on the editor; dims everything when there is no ring to do it */}
      <div className={rect ? "spot-blocker" : "spot-blocker spot-blocker--dim"} />
      {/* the lit hole: its huge shadow is the dim, so the element itself stays bright */}
      {ringStyle && <div className="spot-ring" style={ringStyle} aria-hidden="true" />}

      <div
        className="spot-card"
        style={cardStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby="spot-title"
        aria-describedby="spot-text"
      >
        <div className="spot-head">
          <span className="spot-count">
            {index + 1} of {stops.length}
          </span>
          <span className="spot-dots" aria-hidden="true">
            {stops.map((s, i) => (
              <span key={s.target} className={i === index ? "spot-dot is-current" : i < index ? "spot-dot is-done" : "spot-dot"} />
            ))}
          </span>
        </div>
        <h2 id="spot-title" className="spot-title">
          {stop.title}
        </h2>
        <p id="spot-text" className="spot-text">
          {stop.text}
        </p>
        <div className="spot-actions">
          {/* no Skip on the last stop: Start building already ends it */}
          {!last && (
            <button type="button" className="spot-skip" onClick={onClose}>
              Skip
            </button>
          )}
          <span className="spot-actions-right">
            {!first && (
              <button type="button" className="spot-back" onClick={back}>
                Back
              </button>
            )}
            <button type="button" className="spot-next" onClick={next} ref={nextRef}>
              {last ? "Start building" : "Next"}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
