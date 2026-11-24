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
 * move (Tap to go, Walk with a joystick or WASD, Tour spots).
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
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import AudioControls from "./AudioControls";
import Viewport, { type PlayMove, type ViewportHandle } from "../viewport/Viewport";
import { ProjectData, type CameraPose, type InteractionRule } from "../project/model";
import { AssetGate } from "../content/AssetGate";
import { isTypingTarget } from "../viewport/viewportTypes";
import { doorsFor, OPPOSITE_SIDE, type RoomSide } from "../editor/roomLayout";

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
}

// Try it shows a reaction's result waiting for its WHEN, so it runs as if the room just started
// (Wait stil first applies); its zone and card follow-up only matter for the real WHEN
const asTried = (rule: InteractionRule): InteractionRule => ({...rule, triggers: ["sceneStart"], triggerParams: undefined, zoneId: undefined });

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

// null is the entrance (the scene's start view)
type TourSpot = { objectId: string | null; name: string };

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

export default function RuntimeView({ project, onExit, title, exitLabel = "Back to building", escapeExits = true, tryIt }: RuntimeViewProps) {
  // the room the visitor is in: it starts as the project's open room, and a door leads to the
  // next. arrivedFrom is the side of this room they came in through (null: they started here).
  const [room, setRoom] = useState<{ id: string; arrivedFrom: RoomSide | null }>({ id: project.activeSceneId, arrivedFrom: null });
  useEffect(() => setRoom({ id: project.activeSceneId, arrivedFrom: null }), [project.activeSceneId]);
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
  const [moveBy, setMoveBy] = useState<PlayMove>("tap");
  const [spotIndex, setSpotIndex] = useState(0);
  // A mouse (PC) gets first-person Walk and no joystick; touch screens drag and use the stick.
  const [hasMouse] = useState(() => window.matchMedia("(pointer: fine)").matches);
  // True while Walk holds the mouse for first-person look.
  const [mouseHeld, setMouseHeld] = useState(false);

  // The entrance, then the exhibits: objects with something to explore (a rule or an
  // attachment). A room with none of those tours every top-level object instead.
  const spots = useMemo<TourSpot[]>(() => {
    const rules = project.rules ?? [];
    const shown = scene.objects.filter((object) => !object.parentId && object.visible && object.enabled);
    const exhibits = shown.filter((object) => object.attachments?.length || rules.some((rule) => rule.objectId === object.id));
    return [
      { objectId: null, name: "Entrance" },
      ...(exhibits.length > 0 ? exhibits : shown).map((object) => ({ objectId: object.id, name: object.name })),
    ];
  }, [scene, project.rules]);

  const goToSpot = (index: number) => {
    const next = Math.max(0, Math.min(spots.length - 1, index));
    setSpotIndex(next);
    viewportRef.current?.goToSpot(spots[next].objectId);
  };

  const chooseMove = (mode: PlayMove) => {
    setMoveBy(mode);
    // a tour starts at the entrance
    if (mode === "tour") goToSpot(0);
  };

  // a new room starts its tour from the top
  useEffect(() => setSpotIndex(0), [scene.id]);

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
        setSpotIndex(0);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerlockchange", onLockChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerlockchange", onLockChange);
    };
  }, [onExit, escapeExits]);

  // Tour markers sit on the floor, so they're re-placed every frame as the visitor moves
  // and looks; hidden while behind the visitor.
  const markerRefs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    if (moveBy !== "tour") return;
    let frame = 0;
    const place = () => {
      frame = requestAnimationFrame(place);
      spots.forEach((spot, index) => {
        const marker = markerRefs.current[index];
        if (!marker) return;
        const point = viewportRef.current?.spotScreenPoint(spot.objectId) ?? null;
        marker.style.display = point ? "" : "none";
        if (point) marker.style.transform = `translate(${point.x}px, ${point.y}px) translate(-50%, -50%)`;
      });
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [moveBy, spots]);

  const spot = spots[Math.min(spotIndex, spots.length - 1)];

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
      />
      </AssetGate>
      {covered && tryIt?.cover && <img className="try-it-cover" src={tryIt.cover} alt="" />}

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
          <b>{hasMouse ? "Click" : "Tap"} the floor</b> to walk there · <b>drag</b> to look around · <b>{hasMouse ? "click" : "tap"} things</b> to explore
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

      {moveBy === "tour" && (
        <>
          <div className="play-spot-layer">
            {spots.map((item, index) => (
              <button
                key={item.objectId ?? "entrance"}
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
            <button className="play-tour-prev" onClick={() => goToSpot(spotIndex - 1)} disabled={spotIndex === 0} aria-label="Previous spot">
              <ChevronLeft size={20} />
            </button>
            <div className="play-tour-spot">
              <span>Spot {spotIndex + 1} of {spots.length}</span>
              <strong>{spot.name}</strong>
            </div>
            <button className="play-tour-next" onClick={() => goToSpot(spotIndex + 1)} disabled={spotIndex === spots.length - 1} aria-label="Next spot">
              <ChevronRight size={20} />
            </button>
          </div>
        </>
      )}
    </section>
  );
}
