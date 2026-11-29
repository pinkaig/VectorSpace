/**
 * @file        usePlayRoom.ts
 * @project     VectorSpace
 * @author      Sherman Goh Wee Hao
 * @brief       Which room the visitor is in during Play, for RuntimeView. It wraps Play's scene
 *              manager (packages/play-session) so RuntimeView only sees the room to show and a
 *              few actions: go through a door, restart, and the viewport's "room loaded / failed".
 *
 *              The room is kept apart from the project, so playing never writes activeSceneId.
 *              Play starts in the project's open room; doors lead to the next. onRoomChange tells
 *              the caller about a door (the editor then opens that room); the open room changing
 *              to the room just walked into is that echo, so it does not restart the room.
 *
 *              How a room change flows:
 *                goThrough / restart -> play-session returns { session, commands }
 *                -> apply() saves the session and carries out the commands
 *                -> the viewport loads the room and calls onRoomReady (or onRoomFailed)
 *                -> the session says the room is running -> startedRoom -> the room's rules start
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { goTo, IDLE_SESSION, partFailed, partReady, shownSceneId, start, type PlayCommand, type PlaySession, type PlayStep } from "@vectorspace/play-session";
import type { ProjectData } from "../project/model";
import type { ViewportHandle } from "../viewport/Viewport";
import { doorsFor, OPPOSITE_SIDE, type RoomSide } from "../editor/roomLayout";

// What a room waits for before it starts (its "arrives in a room" rules fire). Models and
// audio still load in after; a rule that moves or hides a late model is a known limit.
const ROOM_PARTS = ["environment"] as const;

export function usePlayRoom(
  project: ProjectData,
  viewportRef: RefObject<ViewportHandle | null>,
  onRoomChange?: (sceneId: string) => void,
) {
  // The session lives twice on purpose: the state re-renders, the ref is the up-to-date value
  // for handlers that run between renders. Only apply() writes either, so they never drift.
  const [session, setSession] = useState<PlaySession>(IDLE_SESSION);
  const sessionRef = useRef<PlaySession>(IDLE_SESSION);
  // the side of the shown room the visitor came in through (null: they started here)
  const [arrivedFrom, setArrivedFrom] = useState<RoomSide | null>(null);
  // The room whose environment is already on screen. Needed for Restart in the starting room:
  // the viewport won't load it again, so it must count as ready at once.
  const loadedSceneRef = useRef<string | null>(null);
  // the room the visitor last walked into: when the editor's open room follows it there, that is
  // not "open another room" and must not send the visitor back to the start view
  const walkedIntoRef = useRef<string | null>(null);

  // ---- the one place the session changes -------------------------------------------------

  const apply = (step: PlayStep) => {
    sessionRef.current = step.session;
    setSession(step.session);
    step.commands.forEach(carryOut);
  };

  const carryOut = (command: PlayCommand) => {
    switch (command.kind) {
      case "leaveRoom":
        // end this room's run while its objects are still loaded (PROJ5-218)
        viewportRef.current?.exitRoom();
        break;
      case "loadRoom":
        // the render after this shows the room, which loads it; the viewport reports back
        if (loadedSceneRef.current === command.sceneId) apply(partReady(sessionRef.current, command.sceneId, "environment"));
        else loadedSceneRef.current = null;
        break;
      // roomStarted reaches the viewport as startedRoom (below).
      // showLoadError: the viewport's overlay already shows the failed environment with Retry.
    }
  };

  // ---- what the viewport reports ---------------------------------------------------------

  const onRoomReady = (sceneId: string) => {
    loadedSceneRef.current = sceneId;
    apply(partReady(sessionRef.current, sceneId, "environment"));
  };

  const onRoomFailed = (sceneId: string, reason: string) => {
    if (loadedSceneRef.current === sceneId) loadedSceneRef.current = null;
    apply(partFailed(sessionRef.current, sceneId, "environment", reason));
  };

  // ---- starting and restarting -----------------------------------------------------------

  const startFromTop = () => apply(start(sessionRef.current, project, project.activeSceneId, ROOM_PARTS));

  // A new open room in the editor: forget the door they came through. Done while rendering
  // (React's "adjust state when a prop changes"), so no frame shows the old arrival side.
  const [openRoom, setOpenRoom] = useState(project.activeSceneId);
  if (openRoom !== project.activeSceneId) {
    setOpenRoom(project.activeSceneId);
    if (project.activeSceneId !== walkedIntoRef.current) setArrivedFrom(null);
  }

  // Play, or a new open room in the editor: start from the top
  useEffect(() => {
    if (project.activeSceneId === walkedIntoRef.current) return; // the editor following a door
    walkedIntoRef.current = null;
    startFromTop();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the open room changes
  }, [project.activeSceneId]);

  // Restart is two steps: clear arrivedFrom, then (after that render) start again, so the
  // visitor lands at the start view and not at the last door. A layout effect, so no frame
  // can start the old room in between.
  const [restarts, setRestarts] = useState(0);
  const restart = useCallback(() => {
    walkedIntoRef.current = null;
    setArrivedFrom(null);
    setRestarts((count) => count + 1);
  }, []);
  useLayoutEffect(() => {
    if (restarts === 0) return;
    viewportRef.current?.restartRuntime();
    startFromTop();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on a Restart press
  }, [restarts]);

  // ---- the room to show, and its doors ---------------------------------------------------

  const scene = project.scenes.find((item) => item.id === (shownSceneId(session) ?? project.activeSceneId)) ?? project.scenes[0];
  const doors = useMemo(() => doorsFor(project, scene), [project, scene]);

  // through a door: into the room beside, arriving at its door back to this one
  const goThrough = (sceneId: string) => {
    const door = doors.find((item) => item.sceneId === sceneId);
    if (!door) return;
    setArrivedFrom(OPPOSITE_SIDE[door.side]);
    walkedIntoRef.current = sceneId;
    apply(goTo(sessionRef.current, project, sceneId, ROOM_PARTS));
    onRoomChange?.(sceneId);
  };

  // set once the room has loaded and may run its rules; null while loading
  const startedRoom = useMemo(
    () => (session.phase === "running" && session.currentSceneId ? { sceneId: session.currentSceneId, arrival: session.arrival } : null),
    [session],
  );

  return { scene, doors, arrivedFrom, startedRoom, goThrough, restart, onRoomReady, onRoomFailed };
}
