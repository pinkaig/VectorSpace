/**
 * @file        SetupViewportSection.tsx
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @author      Daniel Tee
 * @brief       Template setup, middle panel: a preview of the room with the teacher's tools,
 *              over "Rooms every student starts with".
 *              The preview is the editor's own viewport: drag to orbit, scroll to zoom, nothing
 *              is selected or dragged. The TEACHER TOOLS (editor/teacherTools.ts) work by
 *              clicking in it: Suggest a spot (click the floor for a numbered pin with a note),
 *              Lock things (click a thing to lock or unlock it), Add starter object (pick
 *              one, click the floor; it starts locked). REMOVE: click a thing or a spot's ring to
 *              select it (a click the tool that is on doesn't use), then press the Remove button
 *              under it, or Delete; a floor click or Escape lets go. They change the page's draft,
 *              so they are saved with the template and every student's copy has them. The expand
 *              button gives the preview the whole page (Escape shrinks it back).
 *
 *              ROOMS: the template's rooms, in visit order. Room 1 is where students start and
 *              can't be removed; click a room to preview it. "+ Add room" asks where (the same
 *              five-cell map students use in the editor, see editor/roomLayout.ts), then which
 *              environment (environmentLibrary). The room in the preview can be renamed (the
 *              pencil) and moved to another environment (the Environment picker), Room 1 too.
 *              The rooms live on the page's copy of the editor draft and are saved with the
 *              brief when the teacher presses Assign.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Minimize2, Pencil, Plus, Trash2, X } from "lucide-react";
import { environmentLibrary, makeScene, type EnvironmentDefinition, type ProjectData, type RoomCell } from "../../project/model";
import { createEditorScene, removeEditorScene, selectEditorScene, updateEditorScene, updateEditorTransform } from "../../editor/editorOperations";
import { cellBeside, doorsFor, freeCell, isAllowedCell, roomAt, roomCell, ROOM_SIDES, type RoomSide } from "../../editor/roomLayout";
import { areaAround, blockedDoorwayMessage, clearedDoorwayMessage, stuckDoorwayMessage } from "../../editor/placementRules";
import Viewport, { type ViewportHandle, type ViewportPick } from "../../viewport/Viewport";
import { isTypingTarget } from "../../viewport/viewportTypes";
import { AssetGate } from "../../content/AssetGate";
import { Button } from "../../ui/button";
import { addSpot, addStarterObject, markersFor, moveSpot, removeSpot, removeThing, setSpotText, spotAt, SPOT_REACH, SPOT_TEXT_MAX, STARTER_OBJECTS, toggleLock } from "../../editor/teacherTools";
import "./templateSetup.css";

const doNothing = () => undefined;
// the same limit as the editor's room names (EditorPage.tsx)
const ROOM_NAME_MAX = 40;


const TONES = ["blue", "green", "peach", "lilac", "rose", "sky"]; // colours set in templateSetup.css under comment "Room colours"
const toneOf = (environmentId: string) => {
  const index = environmentLibrary.findIndex((env) => env.id === environmentId);
  return index < 0 ? "grey" : TONES[index % TONES.length];
};

const ORIGIN: RoomCell = { x: 0, z: 0 };
// the map, measured from Room 1: Room 1 in the middle and one cell on each side (rows and columns 1-3)
const MAP_CELLS: { cell: RoomCell; side?: RoomSide }[] = [
  { cell: ORIGIN },
  ...ROOM_SIDES.map((side) => ({ cell: cellBeside(ORIGIN, side), side })),
];
const placeOf = (cell: RoomCell) => ({ gridRow: cell.z + 2, gridColumn: cell.x + 2 });
const SIDE_WORDS: Record<RoomSide, string> = { north: "above", east: "to the right of", south: "below", west: "to the left of" };
const plus = (a: RoomCell, b: RoomCell): RoomCell => ({ x: a.x + b.x, z: a.z + b.z });
const minus = (a: RoomCell, b: RoomCell): RoomCell => ({ x: a.x - b.x, z: a.z - b.z });

// Room 1 is where students start, so it belongs in the middle of the editor's map too.
// Moves every room by the same step so Room 1 lands there (rooms keep their sides, so doors
// stay on the same shared walls). Null when a room would then fall outside the five cells.
const centredOnFirst = (project: ProjectData): ProjectData | null => {
  // store a cell on every room first; rooms made before the map existed get a free one
  let stored = project;
  for (const room of project.scenes) {
    if (room.layout) continue;
    stored = updateEditorScene(stored, room.id, { layout: roomCell(stored, room) ?? freeCell(stored) }).project;
  }
  const shift = stored.scenes[0].layout!;
  const moved = stored.scenes.map((room) => ({ ...room, layout: minus(room.layout!, shift) }));
  return moved.every((room) => isAllowedCell(room.layout)) ? { ...stored, scenes: moved } : null;
};

type Tool = "spot" | "lock" | "starter";
const TOOLS: { id: Tool; label: string }[] = [
  { id: "spot", label: "Suggest a spot" },
  { id: "lock", label: "Lock things" },
  { id: "starter", label: "Add starter object" },
];

// what is selected for removing: a thing, or a suggested spot
type Selection = { kind: "thing" | "spot"; id: string };
// how far under the thing the Remove button sits (px); a spot's ring lies flat, so it gets more room
const REMOVE_GAP = { thing: 12, spot: 26 };


type SetupViewportSectionProps = {
  // the page's copy of the editor draft: its rooms are the template's rooms
  draft: ProjectData;
  onChange: (next: ProjectData) => void;
  // the preview has the whole page (the page hides the other panels)
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
};

export function SetupViewportSection({ draft, onChange, expanded, onExpandedChange }: SetupViewportSectionProps) {
  // the room in the preview; falls back to Room 1 when that room is removed
  const [previewId, setPreviewId] = useState(draft.scenes[0].id);
  const scene = draft.scenes.find((item) => item.id === previewId) ?? draft.scenes[0];
  const first = draft.scenes[0];

  // "+ Add room": closed, then where (a side of Room 1), then what kind
  const [adding, setAdding] = useState<{ cell?: RoomCell; side?: RoomSide } | null>(null);
  const addRef = useRef<HTMLDivElement>(null);
  // Escape, or a press anywhere outside the popover and its button, closes it
  useEffect(() => {
    if (!adding) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setAdding(null);
    const onPointer = (event: PointerEvent) => {
      if (!addRef.current?.contains(event.target as Node)) setAdding(null);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [adding]);

  const numberOf = (sceneId: string) => draft.scenes.findIndex((item) => item.id === sceneId) + 1;
  // the map is drawn around Room 1, wherever the editor's map has it
  const firstCell = roomCell(draft, first) ?? ORIGIN;
  const centred = centredOnFirst(draft);
  // a free side of Room 1 can take a room when Room 1 can be moved to the middle, or
  // (if it can't) when that side is still one of the editor's five cells
  const canAddAt = (cell: RoomCell) => !roomAt(draft, plus(cell, firstCell)) && (centred !== null || isAllowedCell(plus(cell, firstCell)));
  const full = !MAP_CELLS.some(({ cell }) => canAddAt(cell));

  // the same steps as the editor's addScene (editor/hooks/useSceneEditing.ts).
  // cell is measured from Room 1, like the map.
  const addRoom = (cell: RoomCell, env: EnvironmentDefinition) => {
    let number = draft.scenes.length + 1;
    while (draft.scenes.some((item) => item.id === `scene-${number}`)) number += 1;
    if (!canAddAt(cell)) return;
    // Room 1 moved to the middle, so cells measured from it are the editor's cells; else
    // pin Room 1 where it is, so adding beside it can't move it
    const base = centred ?? (first.layout ? draft : updateEditorScene(draft, first.id, { layout: firstCell }).project);
    const layout = centred ? cell : plus(cell, firstCell);
    const room = { ...makeScene(`scene-${number}`, env.name), environmentId: env.id, layout };
    // createScene makes the new room active; the editor still opens on the one it was on
    const next = selectEditorScene(createEditorScene(base, room).project, draft.activeSceneId).project;
    // the room in the preview gets a door to it: refused if something there is too big to move out of its way
    const doorHere = doorsFor(next, next.scenes.find((item) => item.id === scene.id) ?? scene).find((door) => door.sceneId === room.id);
    const blockers = doorHere ? viewportRef.current?.blockersOfNewDoor(doorHere.side) ?? [] : [];
    if (blockers.length > 0) {
      viewportRef.current?.showNotice(blockedDoorwayMessage(blockers));
      setAdding(null);
      return;
    }
    onChange(next);
    // the rooms beside it get a door: anything in front of it is moved out of the way when one is previewed
    const beside = doorsFor(next, room).map((door) => door.sceneId);
    setDoorwaysToClear((current) => [...new Set([...current, ...beside])]);
    setPreviewId(room.id);
    setAdding(null);
  };

  // rooms that just got a door from a room added beside them (see addRoom and the Viewport's clearDoorways)
  const [doorwaysToClear, setDoorwaysToClear] = useState<string[]>([]);
  const clearDoorways = (moves: { id: string; position: [number, number, number] }[], names: string[], stuck: string[]) => {
    setDoorwaysToClear((current) => current.filter((id) => id !== scene.id));
    let next = moves.reduce((project, move) => updateEditorTransform(project, scene.id, move.id, { position: move.position }).project, draft);
    // suggested spots too
    const moved = [...names];
    (scene.spots ?? []).forEach((spot, index) => {
      const way = viewportRef.current?.wayOutOfDoorways(areaAround(spot.position[0], spot.position[2], SPOT_REACH));
      if (!way || (way[0] === 0 && way[1] === 0)) return;
      next = moveSpot(next, scene.id, spot.id, way[0], way[1]);
      moved.push(`spot ${index + 1}`);
    });
    if (next !== draft) onChange(next);
    const message = [clearedDoorwayMessage(moved), stuck.length > 0 ? stuckDoorwayMessage(stuck) : null].filter(Boolean).join(" ");
    if (message) viewportRef.current?.showNotice(message);
  };

  const removeRoom = (sceneId: string) => {
    if (sceneId === first.id) return;
    onChange(removeEditorScene(draft, sceneId).project);
  };

  // TEACHER TOOLS: which one is on (none = look only), the spot whose note is being edited,
  // and the starter object waiting for a floor click
  const [tool, setTool] = useState<Tool | null>(null);
  const [spotId, setSpotId] = useState<string | null>(null);
  const [starterId, setStarterId] = useState<string | null>(null);
  const spots = scene.spots ?? [];
  // the chosen spot, else the newest one
  const spot = spots.find((item) => item.id === spotId) ?? spots[spots.length - 1];
  const spotNumber = spot ? spots.indexOf(spot) + 1 : 0;
  const starter = STARTER_OBJECTS.find((item) => item.id === starterId);
  const picking = tool === "spot" || tool === "lock" || (tool === "starter" && !!starter);
  const roomDoors = useMemo(() => doorsFor(draft, scene), [draft, scene]);
  // ADD STARTER OBJECT: the picked one follows the pointer over the floor, the space it takes
  // outlined green where it fits and red in front of a door (the Viewport checks and says why
  // not); a click on green puts one down. The tool stays on, so several can be placed.
  const starterGhost = useMemo(() => {
    if (tool !== "starter" || !starter) return null;
    const built = starter.build(draft, scene.id);
    return built.project.scenes.find((item) => item.id === scene.id)?.objects.find((item) => item.id === built.objectId) ?? null;
  }, [tool, starter, draft, scene.id]);
  const placeStarter = (position: [number, number, number]) => {
    if (starter) onChange(addStarterObject(draft, scene.id, starter, position));
  };

  // REMOVE: the selected thing or spot, and where its Remove button goes on screen
  const viewportRef = useRef<ViewportHandle>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [removeAt, setRemoveAt] = useState<{ x: number; y: number } | null>(null);
  // a selection that is no longer in the room (removed, undone, another room) is dropped
  const selectedSpot = selection?.kind === "spot" ? spots.find((item) => item.id === selection.id) : undefined;
  const selectedThing = selection?.kind === "thing" ? scene.objects.find((object) => object.id === selection.id) : undefined;
  const selected = selectedSpot || selectedThing ? selection : null;
  // the room's spot pins and lock badges; the selected spot's ring is drawn highlighted
  const markers = useMemo(
    () => markersFor(scene, { spots: true, locks: true }).map((marker) => (marker.kind === "spot" && marker.id === selectedSpot?.id ? { ...marker, selected: true } : marker)),
    [scene, selectedSpot?.id],
  );
  // the button follows the thing while the teacher orbits and zooms
  useEffect(() => {
    if (!selected) return;
    const spotPosition = selectedSpot?.position;
    let frame = 0;
    const follow = () => {
      const below = viewportRef.current?.screenPointBelow(spotPosition ? { point: spotPosition } : { objectId: selected.id }) ?? null;
      const next = below && { x: Math.round(below.x), y: Math.round(below.y + REMOVE_GAP[selected.kind]) };
      setRemoveAt((current) => (current?.x === next?.x && current?.y === next?.y ? current : next));
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [selected, selectedSpot?.position]);
  const removeSelected = () => {
    if (selectedSpot) onChange(removeSpot(draft, scene.id, selectedSpot.id));
    if (selectedThing) onChange(removeThing(draft, scene.id, selectedThing.id));
    setSelection(null);
  };
  // Delete or Backspace removes it, Escape lets go (not while typing a spot's note or a name)
  useEffect(() => {
    if (!selected) return;
    const onKey = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); removeSelected(); }
      if (event.key === "Escape") { event.stopPropagation(); setSelection(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  // Escape also turns the tool off (after letting go of a selection), so dragging the view is plain again
  useEffect(() => {
    if (!tool || selected) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isTypingTarget(event.target)) return;
      setTool(null);
      setStarterId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tool, selected]);

  const pickTool = (next: Tool) => {
    setTool(tool === next ? null : next);
    setStarterId(null);
  };
  // a spot or starter object may not go in front of a door (red) or off the floor: the room says why
  const fitsAt = ([x, , z]: [number, number, number], reach: number) => {
    const problem = viewportRef.current?.checkPlacement(areaAround(x, z, reach)) ?? null;
    if (problem) viewportRef.current?.showPlacementNotice(problem);
    return !problem;
  };
  const onPick = ({ objectId, floorPoint, spotId: pinId }: ViewportPick) => {
    // a click the tool that is on uses: lock a thing, add or pick a spot, place a starter object
    if (tool === "lock" && objectId) { onChange(toggleLock(draft, scene.id, objectId)); return; }
    if (tool === "spot" && floorPoint && !objectId) {
      // a click in a spot's ring picks that spot to edit; anywhere else adds one
      const existing = spotAt(scene, floorPoint);
      if (existing) {
        setSpotId(existing.id);
        return;
      }
      if (!fitsAt(floorPoint, SPOT_REACH)) return;
      const result = addSpot(draft, scene.id, floorPoint);
      onChange(result.project);
      setSpotId(result.spotId);
      return;
    }
    // any other click selects a thing or a spot's ring for removing; the bare floor lets go
    // (a spot's number or note counts as its ring)
    const hitSpot = pinId ? spots.find((item) => item.id === pinId) : !objectId && floorPoint ? spotAt(scene, floorPoint) : null;
    setSelection(hitSpot ? { kind: "spot", id: hitSpot.id } : objectId ? { kind: "thing", id: objectId } : null);
  };
  const toolHint =
    tool === "spot" ? "Move over the floor and click to add a numbered spot: green fits, red is kept clear for doors. Click a spot's ring to change it."
    : tool === "lock" ? "Click a thing to lock or unlock it. Students can't move or delete locked things."
    : starter ? `Move over the floor and click to place the ${starter.label.toLowerCase()}: green fits, red is kept clear for doors. It starts locked.`
    : "Pick one, then click the floor. Every student gets it.";

  // RENAME the room in the preview, the same way the editor's "Your rooms" map does: saving
  // happens only on blur (Enter blurs too), so it runs once; Escape marks the edit cancelled
  // first, because removing the input can still fire a blur. An empty name keeps the old one.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const nameCancelledRef = useRef(false);
  const startRename = () => {
    nameCancelledRef.current = false;
    setNameDraft(scene.name);
  };
  const saveName = () => {
    const trimmed = nameDraft?.trim();
    if (trimmed && !nameCancelledRef.current && trimmed !== scene.name) {
      onChange(updateEditorScene(draft, scene.id, { name: trimmed }).project);
    }
    nameCancelledRef.current = true;
    setNameDraft(null);
  };
  // a different room in the preview drops a half-typed name
  useEffect(() => setNameDraft(null), [scene.id]);

  // Escape shrinks an expanded preview; an open "+ Add room" or a rename takes Escape first
  useEffect(() => {
    if (!expanded || adding || nameDraft !== null || tool || selected) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onExpandedChange(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, adding, nameDraft, tool, selected, onExpandedChange]);

  // ENVIRONMENT of the room in the preview (Room 1 too). A room still named after its old
  // environment takes the new one's name; a name the teacher typed is kept.
  const setEnvironment = (environmentId: string) => {
    const before = environmentLibrary.find((env) => env.id === scene.environmentId);
    const after = environmentLibrary.find((env) => env.id === environmentId);
    if (!after || after.id === scene.environmentId) return;
    const name = before && scene.name === before.name ? after.name : scene.name;
    onChange(updateEditorScene(draft, scene.id, { environmentId, name }).project);
  };

  return (
    <section className="setup-viewport">
      <div className="viewport-bar">{/*TOP: what this is, and the way to change it*/}
        {nameDraft === null ? (
          <span className="viewport-label">
            Room {numberOf(scene.id)} · {scene.name}
            <button type="button" className="ui-icon-btn viewport-rename" onClick={startRename} title="Rename this room" aria-label="Rename this room">
              <Pencil size={13} />
            </button>
          </span>
        ) : (
          <form className="viewport-label viewport-label-editing" onSubmit={(event) => { event.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}>
            Room {numberOf(scene.id)} ·
            <input
              autoFocus
              className="viewport-rename-input"
              aria-label="Room name"
              value={nameDraft}
              maxLength={ROOM_NAME_MAX}
              onChange={(event) => setNameDraft(event.target.value)}
              onFocus={(event) => event.target.select()}
              onBlur={saveName}
              onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); nameCancelledRef.current = true; setNameDraft(null); } }}
            />
          </form>
        )}
        <div className="viewport-bar-actions">
          <label className="viewport-env">
            <span className="viewport-env-label">Environment</span>
            <span className={`viewport-env-swatch setup-tone-${toneOf(scene.environmentId)}`} />
            <select value={scene.environmentId} onChange={(event) => setEnvironment(event.target.value)}>
              {/* a room on an environment no longer in the library keeps it until changed */}
              {!environmentLibrary.some((env) => env.id === scene.environmentId) && <option value={scene.environmentId}>Unknown</option>}
              {environmentLibrary.map((env) => <option key={env.id} value={env.id}>{env.name}</option>)}
            </select>
          </label>
        </div>
      </div>
      <div className={`viewport-stage ${picking ? "viewport-stage-picking" : ""}`}>{/*BOTTOM: the teacher's tools and the preview*/}
        <div className="setup-tools">{/*TEACHER TOOLS: tabs, what the one that's on does, and its options*/}
          <div className="setup-tools-tabs" role="toolbar" aria-label="Room tools">
            {TOOLS.map((item) => (
              <button key={item.id} type="button" className={`setup-tool ${tool === item.id ? "setup-tool-on" : ""}`} aria-pressed={tool === item.id} onClick={() => pickTool(item.id)}>
                {item.label}
              </button>
            ))}
          </div>
          {selected ? <p className="setup-tools-hint">Selected. Press Remove, or click the floor to let go.</p> : tool && <p className="setup-tools-hint">{toolHint}</p>}
          {tool && !selected && (
            <p className="setup-tools-stop">{/*HOW TO STOP: the tool stays on until turned off*/}
              Drag to turn the view. To stop, press Esc or click <strong>{TOOLS.find((item) => item.id === tool)?.label}</strong> again.
            </p>
          )}
          {tool === "spot" && spot && (
            <div className="setup-tools-row">
              {spots.length > 1 && (
                <span className="setup-spot-numbers">
                  {spots.map((item, index) => (
                    <button key={item.id} type="button" className={`setup-spot-number ${item.id === spot.id ? "setup-spot-number-on" : ""}`} onClick={() => setSpotId(item.id)} aria-label={`Edit spot ${index + 1}`}>
                      {index + 1}
                    </button>
                  ))}
                </span>
              )}
              <label className="setup-spot-text">
                <span>Spot {spotNumber} says</span>
                <input value={spot.text} maxLength={SPOT_TEXT_MAX} onChange={(event) => onChange(setSpotText(draft, scene.id, spot.id, event.target.value))} />
              </label>
              <button type="button" className="setup-spot-remove" onClick={() => { onChange(removeSpot(draft, scene.id, spot.id)); setSpotId(null); }} title={`Remove spot ${spotNumber}`} aria-label={`Remove spot ${spotNumber}`}>
                <X size={14} strokeWidth={3} />
              </button>
            </div>
          )}
          {tool === "starter" && (
            <div className="setup-tools-row">
              {STARTER_OBJECTS.map((item) => (
                <button key={item.id} type="button" className={`setup-starter ${item.id === starterId ? "setup-starter-on" : ""}`} aria-pressed={item.id === starterId} onClick={() => setStarterId(item.id === starterId ? null : item.id)}>
                  <span className="setup-starter-swatch" style={{ background: item.swatch }} />
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <button type="button" className="setup-expand" onClick={() => onExpandedChange(!expanded)} title={expanded ? "Shrink the preview" : "Make the preview bigger"} aria-label={expanded ? "Shrink the preview" : "Make the preview bigger"}>
          {expanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
        </button>
        {selected && removeAt && (
          <button type="button" className="setup-remove" style={{ left: removeAt.x, top: removeAt.y }} onClick={removeSelected}>{/*REMOVE: under the selected thing or spot*/}
            <Trash2 size={16} strokeWidth={2.5} /> Remove
          </button>
        )}
        <AssetGate project={draft}>
        <Viewport
          ref={viewportRef}
          objects={scene.objects}
          selectedId={selectedThing ? selectedThing.id : null}
          onSelect={doNothing}
          onMove={doNothing}
          sceneId={scene.id}
          environmentId={scene.environmentId}
          surfaces={scene.surfaces}
          light={scene.light}
          sky={scene.sky}
          startCamera={scene.startCamera}
          cameraMode="orbit"
          interactive={false}
          textAssets={draft.textAssets ?? []}
          showOctaOrb={false}
          showAxisIndicator={false}
          showHint={false}
          markers={markers}
          onPick={onPick}
          // the doors to the rooms beside this one, and while a spot or starter object is being
          // placed, the floor's green (fine) and red (kept clear for a door) parts
          doors={roomDoors}
          placeGuide={tool === "spot" || (tool === "starter" && !!starter)}
          placing={starterGhost}
          clearDoorways={doorwaysToClear.includes(scene.id)} // a room was just added beside this one
          onClearDoorways={clearDoorways}
          pointerReach={tool === "spot" ? SPOT_REACH : null} // a new spot's ring, under the pointer: green fits, red doesn't
          onPlace={placeStarter}
        />
        </AssetGate>
      </div>
      <p className="ui-box setup-viewport-hint">{/*HINT: where the teacher tools are*/}
        <strong>Edit room</strong> to suggest spots, lock things or add starter objects. Click a thing or a spot to remove it.
      </p>

      <div className="ui-box setup-rooms">{/*ROOMS EVERY STUDENT STARTS WITH: one chip per room, then + Add room*/}
        <h3 className="setup-rooms-title">Rooms every student starts with</h3>
        <p className="setup-rooms-note">Optional. Students decorate these but can't remove them.</p>
        <div className="setup-rooms-list">
          {draft.scenes.map((room, index) => (
            <span key={room.id} className={`setup-room ${room.id === scene.id ? "setup-room-on" : ""}`}>
              <button type="button" className="setup-room-name" onClick={() => setPreviewId(room.id)} title={`Preview Room ${index + 1}`}>
                <span className={`setup-room-number setup-tone-${toneOf(room.environmentId)}`}>{index + 1}</span>
                {room.name}
              </button>
              {index === 0 ? (
                <span className="setup-room-start">Start</span>
              ) : (
                <button type="button" className="ui-icon-btn setup-room-remove" onClick={() => removeRoom(room.id)} title={`Remove Room ${index + 1}`} aria-label={`Remove Room ${index + 1}`}>
                  <X size={14} strokeWidth={3} />
                </button>
              )}
            </span>
          ))}
          <div className="setup-rooms-add" ref={addRef}>
            <Button variant="add" disabled={full} title={full ? "Every side of Room 1 has a room" : undefined} onClick={() => setAdding(adding ? null : {})} aria-expanded={!!adding}>
              <Plus size={16} /> Add room
            </Button>
            {adding && !adding.cell && (
              <div className="ui-box setup-rooms-popover" role="dialog" aria-label="Where should it go?">{/*STEP 1: where*/}
                <h4 className="setup-rooms-popover-title">Where should it go?</h4>
                <p className="setup-rooms-note">Same map students use. Tap a + next to Room 1.</p>
                <div className="setup-rooms-map">
                  {MAP_CELLS.map(({ cell, side }) => {
                    const room = roomAt(draft, plus(cell, firstCell));
                    const key = `${cell.x},${cell.z}`;
                    if (room) {
                      return (
                        <span key={key} className={`setup-map-cell setup-tone-${toneOf(room.environmentId)} ${room.id === first.id ? "setup-map-first" : ""}`} style={placeOf(cell)} title={`Room ${numberOf(room.id)} · ${room.name}`}>
                          {numberOf(room.id)}
                        </span>
                      );
                    }
                    const words = `Add a room ${SIDE_WORDS[side!]} Room 1`;
                    if (!canAddAt(cell)) {
                      return <span key={key} className="setup-map-cell setup-map-off" style={placeOf(cell)} title="Too far from the middle of the map for a room" />;
                    }
                    return (
                      <button key={key} type="button" className="setup-map-cell setup-map-add" style={placeOf(cell)} onClick={() => setAdding({ cell, side })} title={words} aria-label={words}>
                        <Plus size={18} />
                      </button>
                    );
                  })}
                </div>
                <p className="setup-rooms-note">A door is added on the shared wall.</p>
              </div>
            )}
            {adding?.cell && (
              <div className="ui-box setup-rooms-popover" role="dialog" aria-label="What kind of room?">{/*STEP 2: what kind*/}
                <div className="setup-rooms-popover-head">
                  <h4 className="setup-rooms-popover-title">What kind of room?</h4>
                  <Button size="small" onClick={() => setAdding({})}>‹ Back</Button>
                </div>
                <div className="setup-kinds">
                  {environmentLibrary.map((env) => (
                    <button key={env.id} type="button" className="setup-kind" onClick={() => addRoom(adding.cell!, env)}>
                      <span className={`setup-kind-swatch setup-tone-${toneOf(env.id)}`} />
                      <span>
                        <strong>{env.name}</strong>
                        {/* most descriptions only repeat the name, so those are left out */}
                        {env.description && env.description !== env.name && <small>{env.description}</small>}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="setup-rooms-note">Goes {SIDE_WORDS[adding.side!]} Room 1. A door is added on the shared wall.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
