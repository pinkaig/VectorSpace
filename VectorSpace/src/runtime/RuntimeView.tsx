/**
 * @file        RuntimeView.tsx
 * @author      Sherman Goh Wee Hao
 * @date        2026-09-13
 * @reviewed    2026-09-13
 * @brief       Visitor-facing runtime presentation for the active scene.
 *
 * @responsibility
 * Selects the active scene and mounts a read-only Viewport in play mode, with the
 * visitor's controls over it: Back to building, the room name, and the three ways to
 * move (Tap to go, Walk with a joystick or WASD, Tour spots). A hotspot floats over every
 * thing that does something (a card, a video or a reaction); clicking it clicks the thing.
 *
 * @inputs
 * RuntimeViewProps: ProjectData and an exit callback.
 *
 * @outputs
 * A play stage the editor shows under its own top bar.
 *
 * @members
 * RuntimeViewProps, active-scene lookup, tour spots, Joystick, and Viewport interactive=false.
 *
 * @documentation
 * Larger system guide: https://github.com/gsherman01/Project5_Team17_DoReMi-yaki/wiki/Viewport
 * Links point at the project wiki; migration is still in progress.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { Check, ChevronLeft, ChevronRight, ZoomIn } from "lucide-react";
import AudioControls from "./AudioControls";
import { useRoomMusic } from "./useRoomMusic";
import InspectView, { type InspectInfo } from "./InspectView";
import { isVideoPlaying, pauseAllVideos, setVideoVolume, subscribeVideoPlaying } from "./videoPlayback";
import type * as THREE from "three";
import Viewport, { type PlayMove, type ViewportHandle } from "../viewport/Viewport";
import { ProjectData, type CameraPose, type InteractionRule, type SceneObject, type TextAttachment } from "../project/model";
import { AssetGate } from "../content/AssetGate";
// import { interactiveObjects } from "./builtInInteractions"; // for the switched-off hotspot keyboard buttons
import { isTypingTarget } from "../viewport/viewportTypes";
import { doorsFor, OPPOSITE_SIDE, type RoomSide } from "../editor/roomLayout";
import { tourStopsFor } from "../editor/tourStops";

// how loud the room's music stays while Look closer is open (1 = as it was)
const LOOK_CLOSER_MUSIC = 0.35;

// what Look closer shows beside an exhibit: its fact card (with the card's picture or video, its
// title and its words without markup), else the video on it, else nothing
const inspectInfoFor = (project: ProjectData, object: SceneObject | undefined): InspectInfo | undefined => {
  const card = object?.attachments?.find((item): item is TextAttachment => item.kind === "text" && item.presentation.mode === "card");
  if (card) {
    const asset = (project.textAssets ?? []).find((item) => item.assetId === card.assetId);
    const text = asset?.content.replace(/[#*_>`~[\]]/g, "").replace(/\s+/g, " ").trim() || undefined;
    const media = card.presentation.media;
    return { kind: media?.kind === "video" ? "video" : media ? "picture" : "card", title: card.presentation.title ?? asset?.title, media, text };
  }
  const video = object?.attachments?.find((item) => item.kind === "video");
  return video ? { kind: "video", media: { kind: "video", assetId: video.assetId } } : undefined;
};

interface RuntimeViewProps {
  project: ProjectData;
  // the editor's way back (the button and Esc); left out on the visitor's page, which has none
  onExit?: () => void;
  // the banner's text; the editor's Play leaves it out
  title?: string;
  // the exit button's text; "Back to building" unless given
  exitLabel?: string;
  // false: Esc does not leave (the visitor's page, where leaving means a different page)
  escapeExits?: boolean;
  // Try it: only this reaction runs, straight away, seen from in front of its thing; no moving around
  tryIt?: { objectId: string; rule: InteractionRule; shows: readonly string[]; pose?: CameraPose; cover?: string };
  // the editor's Play: a door was walked through, so the editor opens that room too (its
  // header and "Your rooms" follow the visitor); left out on the visitor's page
  onRoomChange?: (sceneId: string) => void;
}

// Try it shows a reaction's result waiting for its WHEN, so it runs as if the room just started
// (Wait stil first applies); its zone and card follow-up only matter for the real WHEN
const asTried = (rule: InteractionRule): InteractionRule => ({...rule, triggers: ["sceneStart"], triggerParams: undefined, zoneId: undefined });

// Tour spots' door labels at the screen's edge: a door more than this far round (radians) is
// behind you; how far in from the edge (px), above the bottom (clear of the tour bar), and apart.
const DOOR_BEHIND = (Math.PI * 3) / 4;
const DOOR_CHIP_MARGIN = 16;
const DOOR_CHIP_BOTTOM = 112;
const DOOR_CHIP_STACK = 52;
// Tap to go and Walk: a door this close (metres) gets the same chip whichever way the visitor
// faces: over the door when it's ahead, else at the screen's edge on its side
const DOOR_NEAR = 3;
// how far below the top of the view (px) a chip over a door stops, clear of the Play bars
const DOOR_CHIP_TOP = 72;
// Tour spots: a door in view with its label cut off: its label sits this far above the door's
// top, and no higher than this (clear of the tour bar along the top of the view)
const DOOR_CHIP_GAP = 10;
const TOUR_DOOR_CHIP_TOP = 96;

const VOLUME_KEY = "vectorspace-visitor-volume";
const MUTED_KEY = "vectorspace-visitor-muted";

// Storage can throw or be empty (private windows, blocked site data), so the controls fall back to full volume.
const readStored = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeStored = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Not remembered next visit; the setting still applies for this one.
  }
};

const MOVE_MODES: { mode: PlayMove; label: string }[] = [
  { mode: "tap", label: "Tap to go" },
  { mode: "walk", label: "Walk" },
  { mode: "tour", label: "Tour spots" },
];

// a stop on the tour: an exhibit in the room
type TourSpot = { objectId: string; name: string };

// How far the knob travels from the centre, in px.
const JOYSTICK_REACH = 36;

/** On-screen stick for touch screens: reports -1..1 per axis (x right, z forward), 0, 0 on release. */
function Joystick({ onChange }: { onChange: (x: number, z: number) => void }) {
  const baseRef = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const push = (event: ReactPointerEvent) => {
    const rect = baseRef.current!.getBoundingClientRect();
    let x = event.clientX - (rect.left + rect.width / 2);
    let y = event.clientY - (rect.top + rect.height / 2);
    const length = Math.hypot(x, y);
    if (length > JOYSTICK_REACH) {
      x *= JOYSTICK_REACH / length;
      y *= JOYSTICK_REACH / length;
    }
    setKnob({ x, y });
    onChange(x / JOYSTICK_REACH, -y / JOYSTICK_REACH);
  };
  const release = () => {
    setKnob({ x: 0, y: 0 });
    onChange(0, 0);
  };
  // switching away from Walk mid-push must not leave the visitor walking
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => onChange(0, 0), []);

  return (
    <div
      className="play-joystick"
      ref={baseRef}
      onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); push(event); }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) push(event); }}
      onPointerUp={release}
      onPointerCancel={release}
      aria-label="Joystick: push to walk"
    >
      <div className="play-joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}

export default function RuntimeView({ project, onExit, title, exitLabel = "Back to building", escapeExits = true, onRoomChange, tryIt }: RuntimeViewProps) {
  // the room the visitor is in: it starts as the project's open room, and a door leads to the
  // next. arrivedFrom is the side of this room they came in through (null: they started here).
  const [room, setRoom] = useState<{ id: string; arrivedFrom: RoomSide | null }>({ id: project.activeSceneId, arrivedFrom: null });
  // the editor opened another room (from "Your rooms"): go there. When it is the room just
  // walked into (onRoomChange), keep the door the visitor came in by.
  useEffect(() => setRoom((current) => (current.id === project.activeSceneId ? current : { id: project.activeSceneId, arrivedFrom: null })), [project.activeSceneId]);
  const scene =
    project.scenes.find((item) => item.id === room.id) ??
    project.scenes[0];
  const doors = useMemo(() => doorsFor(project, scene), [project, scene]);
  // through a door: into the room beside, arriving at its door back to this one
  const goThrough = (sceneId: string) => {
    const door = doors.find((item) => item.sceneId === sceneId);
    if (door) {
      viewportRef.current?.exitRoom(); // end this room's run while its objects are still loaded (PROJ5-218)
      setRoom({ id: sceneId, arrivedFrom: OPPOSITE_SIDE[door.side] });
      onRoomChange?.(sceneId);
    }
  };
  const roomNumber = project.scenes.indexOf(scene) + 1;
  const viewportRef = useRef<ViewportHandle>(null);
  const [volume, setVolume] = useState(() => {
    const stored = Number(readStored(VOLUME_KEY));
    return readStored(VOLUME_KEY) !== null && Number.isFinite(stored) ? Math.min(1, Math.max(0, stored)) : 1;
  });
  const [muted, setMuted] = useState(() => readStored(MUTED_KEY) === "true");

  useEffect(() => writeStored(VOLUME_KEY, String(volume)), [volume]);
  useEffect(() => writeStored(MUTED_KEY, String(muted)), [muted]);
  // the cards' videos (YouTube and uploaded) follow the same slider and Sound on/off; back to full
  // volume when Play closes, for the editor's card preview
  useEffect(() => setVideoVolume(volume, muted), [volume, muted]);
  useEffect(() => () => setVideoVolume(1, false), []);
  const [moveBy, setMoveBy] = useState<PlayMove>("tap");
  // the tour spot the visitor is at; -1 = not at one yet (just arrived in the room, or restarted)
  const [spotIndex, setSpotIndex] = useState(-1);
  // the tour spots of this room the visitor has been to (by exhibit), for the tick at the end
  const [seen, setSeen] = useState<string[]>([]);
  // the "That's everything in this room" card, shown from the tick
  const [finished, setFinished] = useState(false);
  // the rooms visited in this Play, so "Go to" offers a new one first
  const [roomsVisited, setRoomsVisited] = useState<string[]>([]);
  // LOOK CLOSER: the exhibit shown on its own over the room (InspectView), or null
  const [inspecting, setInspecting] = useState<{ objectId: string; thing: THREE.Object3D; name: string; info?: InspectInfo } | null>(null);
  // this room's background music ("Your rooms" > Music), under the visitor's volume and mute: off
  // while a card's video plays, and turned down while Look closer is open
  const videoPlaying = useSyncExternalStore(subscribeVideoPlaying, isVideoPlaying);
  useRoomMusic(scene.music, volume, muted, videoPlaying ? 0 : inspecting ? LOOK_CLOSER_MUSIC : 1);
  const moveByRef = useRef(moveBy);
  moveByRef.current = moveBy;
  // A mouse (PC) gets first-person Walk and no joystick; touch screens drag and use the stick.
  const [hasMouse] = useState(() => window.matchMedia("(pointer: fine)").matches);
  // True while Walk holds the mouse for first-person look.
  const [mouseHeld, setMouseHeld] = useState(false);

  // The exhibits switched on in "Your rooms" > Tour, in that order (editor/tourStops.ts; signs
  // and other non-exhibits are never stops). Spot 1 is the first of them.
  const spots = useMemo<TourSpot[]>(
    () => tourStopsFor(project, scene).filter((stop) => stop.on).map(({ object }) => ({ objectId: object.id, name: object.name })),
    [scene, project],
  );

  // The exhibit the visitor is at (or walking to), so editing the tour mid-Play (Your rooms >
  // Tour) keeps them with it: its number follows the new order (see below).
  const atSpotRef = useRef<{ sceneId: string; objectId: string } | null>(null);
  const goToSpot = (index: number) => {
    if (spots.length === 0) return;
    const next = Math.max(0, Math.min(spots.length - 1, index));
    setSpotIndex(next);
    atSpotRef.current = { sceneId: scene.id, objectId: spots[next].objectId };
    setSeen((current) => (current.includes(spots[next].objectId) ? current : [...current, spots[next].objectId]));
    viewportRef.current?.goToSpot(spots[next].objectId);
  };
  // Look closer at an exhibit: a copy of it on its own, to turn and zoom (InspectView)
  const lookCloser = (objectId: string) => {
    const thing = viewportRef.current?.inspectCopyOf(objectId);
    if (!thing) return;
    pauseAllVideos(); // a card's video stops while the visitor looks closer
    const object = scene.objects.find((item) => item.id === objectId);
    setInspecting({ objectId, thing, name: object?.name ?? "Exhibit", info: inspectInfoFor(project, object) });
  };
  // Esc closes the "That's everything" card (taken before Play's own Esc, which leaves Play)
  useEffect(() => {
    if (!finished) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      setFinished(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [finished]);
  // every tour spot of this room has been visited: the tick, and the card it opens
  const allSeen = spots.length > 0 && spots.every((item) => seen.includes(item.objectId));
  const firstUnseen = spots.findIndex((item) => !seen.includes(item.objectId));
  // the room "Go to" offers at the end: one not visited yet in this Play, else the first door's
  const nextRoom = doors.find((door) => !roomsVisited.includes(door.sceneId)) ?? doors[0];
  const leaveSpot = () => {
    setSpotIndex(-1);
    atSpotRef.current = null;
  };

  // The tour was edited (reordered, or a stop switched on or off): the visitor stays at their
  // exhibit under its new number; if it was switched off, Tour spots goes on to the stop now in
  // its place (the other ways of moving just leave the tour).
  useEffect(() => {
    const at = atSpotRef.current;
    if (!at || at.sceneId !== scene.id) return; // a new room: handled below
    const index = spots.findIndex((item) => item.objectId === at.objectId);
    if (index >= 0) setSpotIndex(index);
    else if (moveByRef.current === "tour" && spots.length > 0) goToSpot(Math.min(spotIndex, spots.length - 1));
    else leaveSpot();
    // only when the stops change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spots]);

  const chooseMove = (mode: PlayMove) => {
    // leaving Tour spots: the tour's card closes (it belonged to the spot), so Walk or Tap to go
    // starts free to move and look around
    if (moveBy === "tour" && mode !== "tour") viewportRef.current?.closeCards();
    setMoveBy(mode);
    // Walk with a mouse starts looking around with the crosshair straight away (no click on the view needed)
    if (mode === "walk" && hasMouse) viewportRef.current?.lookAround();
    // a tour starts at the exhibit the visitor was dealing with in Walk or Tap to go (its card
    // open, or the one in view), else at spot 1
    if (mode === "tour") {
      const here = moveBy === "tour" ? null : viewportRef.current?.spotInView(spots.map((item) => item.objectId)) ?? null;
      const index = here ? spots.findIndex((item) => item.objectId === here) : -1;
      setSeen([]);
      goToSpot(index >= 0 ? index : 0);
    }
    setFinished(false);
  };

  // OPTIMISE #9a (see playMovement.ts): start working out the room's tour spots as soon as it
  // opens, so they're ready by the time Tour spots is pressed.
  // The room's tour spots are worked out in the background as soon as it opens, whichever way
  // the visitor moves, so pressing Tour spots doesn't wait on them.
  // (not in Try it: it has no tour, and the room's other exhibits are hidden)
  useEffect(() => {
    if (tryIt) return;
    viewportRef.current?.prepareSpots(spots.map((item) => item.objectId));
  }, [spots, tryIt]);

  // In a new room: Tour spots (which can't turn to look round) goes straight to spot 1; the
  // other ways of moving start at the door until the visitor goes to spot 1 themselves.
  // (goToSpot waits for the room's exhibits to load.)
  useEffect(() => {
    // a new room: its tour starts fresh, and it counts as visited
    setSeen([]);
    setFinished(false);
    setInspecting(null);
    setRoomsVisited((current) => (current.includes(scene.id) ? current : [...current, scene.id]));
    if (moveByRef.current === "tour" && spots.length > 0) goToSpot(0);
    else leaveSpot();
    // only when the room changes, not when its spots do
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.id]);

  useEffect(() => {
    // Esc while the mouse is held only frees the mouse (the browser does that); it takes a
    // second Esc to leave Play. Some browsers still deliver that first Esc, just after the release.
    let releasedAt = 0;
    const onLockChange = () => {
      const held = document.pointerLockElement !== null;
      if (!held) releasedAt = performance.now();
      setMouseHeld(held);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target) || event.repeat) return;
      if (event.code === "Escape") {
        if (!escapeExits || document.pointerLockElement || performance.now() - releasedAt < 300) return;
        onExit?.();
      }
      else if (event.code === "KeyM") setMuted((current) => !current);
      else if (event.code === "KeyR") {
        viewportRef.current?.restartRuntime();
        leaveSpot();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerlockchange", onLockChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerlockchange", onLockChange);
    };
  }, [onExit, escapeExits]);

  // Tour spot numbers float above their exhibits (in place of the hotspot dots), so they are re-placed every frame as the visitor moves
  // and looks; hidden while behind the visitor.
  const markerRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Tour spots can't turn to look, so a door out of view has its label pinned to the edge of
  // the screen on its side: behind you at the bottom, else left or right. In view, the door's
  // own label shows (and is clickable) instead.
  // Tap to go and Walk use the same chips for any door close by, wherever it is: over the door
  // when ahead, else at the edge (Walk's held mouse is freed with Esc to click one).
  const doorChipRefs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    if (tryIt) return; // Try it stays in this room
    let frame = 0;
    const place = () => {
      frame = requestAnimationFrame(place);
      const stage = doorChipRefs.current.find(Boolean)?.parentElement;
      const width = stage?.clientWidth ?? 0;
      const height = stage?.clientHeight ?? 0;
      const stacked = { left: 0, right: 0, bottom: 0 };
      doors.forEach((door, index) => {
        const chip = doorChipRefs.current[index];
        if (!chip) return;
        const point = viewportRef.current?.doorScreenPoint(door.sceneId) ?? null;
        // Tour spots: any door out of view. Tap to go / Walk: any door near, whichever way you face.
        const hidden = !point || width === 0 || (moveBy === "tour" ? point.inView : point.distance > DOOR_NEAR);
        if (hidden) {
          chip.style.display = "none";
          return;
        }
        chip.style.display = "";
        if (moveBy !== "tour" && point.facing) {
          // in front: over the door's own label, kept on screen (right at the door the label is
          // above the top of the view, so the chip stops at the top edge, still above the door)
          const halfW = chip.offsetWidth / 2;
          const halfH = chip.offsetHeight / 2;
          const x = Math.min(Math.max(point.x, DOOR_CHIP_MARGIN + halfW), width - DOOR_CHIP_MARGIN - halfW);
          const y = Math.min(Math.max(point.y, DOOR_CHIP_TOP + halfH), height - DOOR_CHIP_BOTTOM - halfH);
          chip.dataset.edge = "door";
          chip.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
          return;
        }
        // Tour spots: some of the door can be seen but its label can't (cut off at the top):
        // pinned just above the part in view, kept inside the view and below the top bars
        if (point.doorTop) {
          chip.dataset.edge = "door";
          const x = Math.min(width - DOOR_CHIP_MARGIN * 4, Math.max(DOOR_CHIP_MARGIN * 4, point.doorTop.x));
          // (y is the label's bottom edge)
          const y = Math.max(TOUR_DOOR_CHIP_TOP + chip.offsetHeight, point.doorTop.y - DOOR_CHIP_GAP);
          chip.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
          return;
        }
        // to the side or behind: pinned to that edge of the screen
        const turn = point.turn;
        const edge = Math.abs(turn) > DOOR_BEHIND ? "bottom" : turn > 0 ? "right" : "left";
        chip.dataset.edge = edge;
        const nth = stacked[edge]++;
        if (edge === "bottom") {
          // behind and a little to the right sits right of the middle, and so on
          const lean = Math.sign(turn) * ((Math.PI - Math.abs(turn)) / (Math.PI - DOOR_BEHIND));
          const x = width / 2 + lean * (width / 2 - DOOR_CHIP_MARGIN * 6);
          chip.style.transform = `translate(${x}px, ${height - DOOR_CHIP_BOTTOM - nth * DOOR_CHIP_STACK}px) translate(-50%, -100%)`;
        } else {
          const x = edge === "right" ? width - DOOR_CHIP_MARGIN : DOOR_CHIP_MARGIN;
          const y = height * 0.45 + nth * DOOR_CHIP_STACK;
          chip.style.transform = `translate(${x}px, ${y}px) translate(${edge === "right" ? "-100%" : "0"}, -50%)`;
        }
      });
      if (moveBy !== "tour") return; // the tour markers only show in Tour spots
      spots.forEach((spot, index) => {
        const marker = markerRefs.current[index];
        if (!marker) return;
        const point = viewportRef.current?.spotScreenPoint(spot.objectId) ?? null;
        marker.style.display = point ? "" : "none";
        // the number stands on the point above its exhibit (where its hotspot dot would be)
        if (point) marker.style.transform = `translate(${point.x}px, ${point.y}px) translate(-50%, -100%)`;
      });
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [moveBy, spots, doors, tryIt]);

  // Hotspots: the Viewport draws a dot inside the room over every thing that does something
  // (playHotspots.ts). The keyboard buttons below that used this list are switched off.
  // const hotspots = useMemo(() => interactiveObjects(scene.objects, project.rules ?? []), [scene, project.rules]);

  // the spot shown in the tour bar: where the visitor is, or spot 1 when they are not at one yet
  const atSpot = spotIndex >= 0 && spotIndex < spots.length;
  const spot = spots[atSpot ? spotIndex : 0];

  // Try it plays a zone reaction straight away, so the hint says what it stands in for
  const triedAs = tryIt?.rule.triggers.includes("zoneEnter") ? "walked in" : tryIt?.rule.triggers.includes("zoneExit") ? "walked out" : null;

  // Try it: hold up the editor's last view until the room and the thing have loaded here, so there's no blank flash
  const [covered, setCovered] = useState(Boolean(tryIt?.cover));
  useEffect(() => {
    if (!tryIt?.cover) return;
    const started = performance.now();
    let frame = 0;
    let shown = 0; // frames drawn since they loaded
    const check = () => {
      if (viewportRef.current?.localBoundsOf(tryIt.objectId)) shown += 1;
      if (shown > 3 || performance.now() - started > 5000) { setCovered(false); return; } // a few frames to draw it; give up after 5 s
      frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [tryIt?.cover, tryIt?.objectId]);

  return (
    <section className="play-stage">
      <AssetGate project={project}>
      <Viewport
        ref={viewportRef}
        objects={scene.objects}
        selectedId={null}
        onSelect={() => undefined}
        onMove={() => undefined}
        sceneId={scene.id}
        environmentId={scene.environmentId}
        surfaces={scene.surfaces}
        startCamera={scene.startCamera}
        cameraMode="walk"
        interactive={false}
        runtimeMode="play"
        playMove={tryIt ? "tour" : moveBy} // Try it: look around only; "tour" turns off tap-to-go and WASD
        showHint={false}
        rules={tryIt ? [asTried(tryIt.rule)] : project.rules ?? []} // Try it runs only the reaction being tried
        zones={scene.zones ?? []}
        audioAssets={project.audioAssets ?? []}
        audioSettings={project.audioSettings}
        audioMasterVolume={volume}
        audioMasterMuted={muted}
        textAssets={project.textAssets ?? []}
        doors={doors}
        onDoor={tryIt ? undefined : goThrough} // Try it stays in this room
        arriveFrom={room.arrivedFrom}
        startAt={tryIt?.shows} // Try it shows only these things
        startPose={tryIt?.pose} // and opens on the editor's view of them
        tourFocusId={moveBy === "tour" && atSpot ? spots[spotIndex].objectId : null}
        onLookCloser={lookCloser} // a card's Look closer: the exhibit close up, in every way of moving
      />
      </AssetGate>
      {covered && tryIt?.cover && <img className="try-it-cover" src={tryIt.cover} alt="" />}

      {/* Keyboard buttons for the hotspots, switched off: surfacing them is not in our use case.
          The dots themselves are drawn in the 3D room (viewport/playHotspots.ts); to bring these back,
          also uncomment `hotspots` above and the .play-hotspot-key styles.
      <div className="play-hotspot-keys">
        {hotspots.map((object) => (
          <button
            key={object.id}
            type="button"
            className="play-hotspot-key"
            onClick={() => viewportRef.current?.clickObject(object.id)}
            onFocus={() => viewportRef.current?.focusHotspot(object.id)}
            onBlur={() => viewportRef.current?.focusHotspot(null)}
          >
            Explore {object.name}
          </button>
        ))}
      </div>
      */}

      <div className="play-top">
        <div className="play-banner">
          <span className="play-banner-title" title={title}>
            {title ?? (tryIt
              ? "Trying this reaction"
              : <>Playing<span className="play-banner-detail"> · exactly what visitors will see</span></>)}
          </span>
          <AudioControls volume={volume} muted={muted} onVolumeChange={setVolume} onMutedChange={setMuted} />
          {onExit && <button onClick={onExit}>{exitLabel}</button>}
        </div>

        {!tryIt && <div className="play-panel">
          <div className="play-panel-room">
            <span className="play-room-tag">Room {roomNumber}</span>
            <strong title={scene.name}>{scene.name}</strong>
          </div>
          <span className="play-panel-divider" />
          <span className="play-panel-label">Move by</span>
          <div className="play-panel-modes">
            {MOVE_MODES.map(({ mode, label }) => (
              <button key={mode} className={moveBy === mode ? "play-mode active" : "play-mode"} onClick={() => chooseMove(mode)}>
                {label}
              </button>
            ))}
          </div>
        </div>}
      </div>

      {tryIt && <div className="play-hint center"><b>Drag</b> to look around · {triedAs && <>Plays as if you {triedAs} · </>}<b>R</b> to try it again</div>}

      {!tryIt && moveBy === "tap" && (
        <div className="play-hint center">
          <b>{hasMouse ? "Click" : "Tap"} the floor</b> to walk there · <b>drag</b> to look around · <b>{hasMouse ? "click" : "tap"} a dot</b> to explore
        </div>
      )}

      {moveBy === "walk" && hasMouse && (
        <>
          <div className="play-hint left no-stick"><b>WASD</b> to walk · <b>Shift</b> to run</div>
          <div className="play-hint right">
            {mouseHeld ? <><b>Esc</b> to free the mouse</> : <><b>Click</b> to look around</>}
          </div>
        </>
      )}

      {moveBy === "walk" && !hasMouse && (
        <>
          <Joystick onChange={(x, z) => viewportRef.current?.setJoystick(x, z)} />
          <div className="play-hint left"><b>Joystick</b> to walk</div>
          <div className="play-hint right"><b>Drag</b> anywhere to look around</div>
        </>
      )}

      {/* door chips: placed (and shown or hidden) every frame by the effect above */}
      {!tryIt && (
        <div className="play-spot-layer">
          {doors.map((door, index) => (
            <button
              key={door.sceneId}
              ref={(element) => { doorChipRefs.current[index] = element; }}
              className="play-door-chip"
              style={{ display: "none" }}
              onClick={() => goThrough(door.sceneId)}
              title={`Go to ${door.label}`}
              aria-label={`Go to ${door.label}`}
            >
              {door.label}
            </button>
          ))}
        </div>
      )}

      {moveBy === "tour" && (
        <>
          <div className="play-spot-layer">
            {spots.map((item, index) => (
              <button
                key={item.objectId}
                ref={(element) => { markerRefs.current[index] = element; }}
                className={index === spotIndex ? "play-spot-marker active" : "play-spot-marker"}
                onClick={() => goToSpot(index)}
                title={item.name}
                aria-label={`Spot ${index + 1}: ${item.name}`}
              >
                {index + 1}
              </button>
            ))}
          </div>
          <div className="play-tour-nav">
            <button className="play-tour-prev" onClick={() => goToSpot(spotIndex - 1)} disabled={!atSpot || spotIndex === 0} aria-label="Previous spot">
              <ChevronLeft size={20} />
            </button>
            <div className="play-tour-spot">
              {spot ? (
                <>
                  <span>{atSpot ? `Spot ${spotIndex + 1} of ${spots.length}` : `Up next · spot 1 of ${spots.length}`}</span>
                  <strong>{spot.name}</strong>
                </>
              ) : (
                <>
                  <span>Tour spots</span>
                  <strong>No spots in this room</strong>
                </>
              )}
            </div>
            {atSpot && spotIndex === spots.length - 1 && allSeen ? (
              // every spot seen: the tick, which opens "That's everything in this room"
              <button className="play-tour-done" onClick={() => setFinished(true)} aria-label="Tour done">
                <Check size={22} strokeWidth={3} />
              </button>
            ) : (
              // at the last spot with some skipped: on to the first one not seen yet
              <button
                className="play-tour-next"
                onClick={() => goToSpot(!atSpot ? 0 : spotIndex === spots.length - 1 ? firstUnseen : spotIndex + 1)}
                disabled={spots.length === 0}
                aria-label={atSpot && spotIndex === spots.length - 1 ? "First spot not seen yet" : "Next spot"}
              >
                <ChevronRight size={20} />
              </button>
            )}
            {atSpot && (
              <button className="play-tour-closer" onClick={() => lookCloser(spots[spotIndex].objectId)}>
                <ZoomIn size={18} strokeWidth={2.4} aria-hidden="true" /> Look closer
              </button>
            )}
          </div>
        </>
      )}

      {moveBy === "tour" && finished && (
        <div className="play-finished-backdrop">
          <div className="play-finished" role="dialog" aria-modal="true" aria-labelledby="play-finished-title">
            <span className="play-finished-tick"><Check size={22} strokeWidth={3} aria-hidden="true" /></span>
            <h2 id="play-finished-title">That's everything in {scene.name}</h2>
            <p>You visited all {spots.length} {spots.length === 1 ? "stop" : "stops"} in this room.</p>
            {nextRoom && (
              <button className="play-finished-next" onClick={() => { setFinished(false); goThrough(nextRoom.sceneId); }}>
                Go to {nextRoom.label} <ChevronRight size={18} strokeWidth={2.6} aria-hidden="true" />
              </button>
            )}
            <div className="play-finished-row">
              <button onClick={() => { setFinished(false); setSeen([]); goToSpot(0); }}>Start again</button>
              <button onClick={() => chooseMove(hasMouse ? "walk" : "tap")}>Look around freely</button>
            </div>
          </div>
        </div>
      )}

      {inspecting && (() => {
        // Tour spots: the spot bar goes on to the exhibit before or after, staying in Look closer
        // (the visitor goes to that spot in the room behind, so Back finds them there)
        const at = moveBy === "tour" ? spots.findIndex((item) => item.objectId === inspecting.objectId) : -1;
        const inspectSpot = (index: number) => { goToSpot(index); lookCloser(spots[index].objectId); };
        const nav = at >= 0 ? {
          label: `Spot ${at + 1} of ${spots.length}`,
          onPrev: at > 0 ? () => inspectSpot(at - 1) : undefined,
          onNext: at < spots.length - 1 ? () => inspectSpot(at + 1) : undefined,
        } : undefined;
        return (
          <InspectView
            key={inspecting.objectId}
            thing={inspecting.thing}
            name={inspecting.name}
            info={inspecting.info}
            nav={nav}
            backLabel={moveBy === "tour" ? "Back to tour" : "Back"}
            // the same sound controls as Play's banner (they set the music and the card's video)
            sound={<AudioControls volume={volume} muted={muted} onVolumeChange={setVolume} onMutedChange={setMuted} />}
            onClose={() => setInspecting(null)}
          />
        );
      })()}
    </section>
  );
}
