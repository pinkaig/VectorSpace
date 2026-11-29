/**
 * @file       Viewport.tsx
 * @project    Spatial Experience Builder
 * @author     Sherman Goh Wee Hao
 * @author     Goh Pin Kai
 * @brief      Bridges React and Three.js to manage the 3D viewport,
 *             including scene rendering, camera controls, object
 *             interactions, transformation gizmos, and runtime systems.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  AudioAssetMeta,
  AudioSettings,
  CameraPose,
  InteractionRule,
  LightMood,
  RoomSky,
  RoomSurfaces,
  SceneObject,
  TextAssetMeta,
  TextAttachment,
  ZoneDefinition,
  defaultCameraPose,
  defaultEnvironmentId,
  wrapFootprint,
  type FloorRect,
} from '../project/model'
import {
  createActionRegistry,
  createActionSequencer,
  createEffectRegistry,
  createZoneTracker,
} from '../../packages/interaction/src/index'
import { createPlayRun } from './playRun' // run lifecycle moved out to keep this file smaller
import { AudioSystem, WebAudioBackend, registerAudioActions } from '../../packages/audio/src/index'
import { clickPanelFor, interactiveObjects, panelOwner, registerMediaActions } from '../runtime/builtInInteractions'
import { createInRoomMedia, findCardOn } from './inRoomMedia'
import { createPlayHotspots, type HotspotInfo } from './playHotspots'
import { createHotspotSwitches, registerHotspotActions, type HotspotSwitches } from './hotspotSwitches'
import { resolveLocalMedia } from '../runtime/mediaLibrary'
import { TextLibrary, TextSystem, createTextEventBridge, registerTextActions } from '../../packages/text/src/index'
import TextPanelHost, { type CardView } from '../runtime/TextPanelHost'
import { audioResolver } from '../content/audioResolution'
// Import only for its module-load side effect: registers the bundled public/audio/ catalog
// into audioResolver's map. See audioAssets.ts — empty until real clips ship.
import '../content/audioAssets'
import { artefactLocalBounds, disposeObjectResources, syncArtefacts } from '../viewport/syncArtefacts'
import { placementMessage, type FloorArea, type PlacementProblem } from '../editor/placementRules'
import { createPlacementController } from './placementController'
import { createZoneVisuals } from '../viewport/zoneVisuals'
import { ViewportCrosshair, ViewportHint, ViewportOverlay } from '../viewport/ViewportOverlay'
import { syncGizmo } from '../viewport/editing/syncGizmo'
import { loadEnvironmentIntoGroup } from '../viewport/environmentController'
import { styleRoomSurfaces } from '../content/roomSurfaces'
import { createFloorGrid, findFloorHeight, FLOOR_CELL, floorLayoutBox, floorLayoutFor } from './floorGrid'
import type { DoorSide, RoomDoor } from './roomDoors'
import { createDoorController, type LoadedRoom } from './doorController'
import { createCollision } from './collision'
import { createWallFade } from './wallFade'
import { applyCameraPose, applyViewOrientation, createCameraGlide, dollyBy, frameBox, frameFaceView, frameFloorPlan, frameObject, getCameraPose, realignOrbitUp, snapCameraTo, syncOrthoCamera, updateWalkCamera } from '../viewport/cameraController'
import { createViewportInteractionController } from '../viewport/editing/interactionController'
import { EYE_HEIGHT, getWalkDirection } from '../viewport/viewportTypes'
import { createPlayMovement } from './playMovement'
import { cutAwayInFront, frontViewOf } from './tryItView'
import { createExhibitSpotlight } from './exhibitSpotlight'
import { createRoomLighting } from './roomLighting'
import { createRoomEnclosure } from './roomEnclosure'
import { DEFAULT_SKY } from '../content/roomLighting'

// The editor's light blue sky (floorGrid.ts matches it)
const EDITOR_SKY = 0xdcebfa
import { isExhibitAsset } from '../content/assets'
import { EDGE_VIEWS, FACE_VIEWS, matchEdgeView, matchFaceView } from '../viewport/editing/viewSnap'
import { createGizmoSet } from '../viewport/editing/createGizmoSet'
import { createViewportOverlays, overlayBox, overlayDims, OVERLAY_GAP, OVERLAY_MARGIN } from '../viewport/editing/overlayWidgets'
import type { EnvStatus } from '../viewport/renderTypes'
import {
  getAssetDescriptor,
  resolveAsset,
  retryAsset,
  subscribeAssetResolution,
  subscribeCatalogChanges,
  type AssetDescriptor,
} from '../content/assetResolution'
import { AssetStatusBadge } from '../viewport/editing/AssetStatusBadge'
import { createChangeColorExecutor} from '../viewport/actions/changeColorAction'
import { CHANGE_COLOR_KIND } from '../viewport/actions/changeColorActionBuilder'
import { createRenderScheduler } from '../viewport/renderScheduler'
import { createSceneMarkers, type SceneMarker } from '../viewport/editing/sceneMarkers'

export type CameraMode = 'orbit' | 'walk'
export type GizmoMode = 'select' | 'move' | 'rotate' | 'scale'
/** How a visitor moves in play mode: tap the floor, walk (keys/joystick), or hop between tour spots. */
export type PlayMove = 'tap' | 'walk' | 'tour'
/** A door's label on screen: see ViewportHandle.doorScreenPoint. */
export type DoorScreenPoint = {
  x: number
  y: number
  turn: number
  /** The door's own label is on screen (so nothing needs pinning). */
  inView: boolean
  /** The door is on screen but its label isn't: where the top of the door is (viewport pixels). */
  doorTop: { x: number; y: number } | null
  /** Metres across the floor from the visitor to the door. */
  distance: number
  /** The door is within the sides of the view (up/down tilt ignored, as right at a door its label is above the top of the screen). */
  facing: boolean
}

interface ViewportProps {
  objects: SceneObject[]
  selectedId: string | null
  onSelect: (id: string | null, additive?: boolean) => void // additive: a Shift-click
  onMove: (id: string, position: [number, number, number]) => void
  onScale?: (id: string, scale: [number, number, number]) => void
  /** `position` is present when the rotation pivoted about the object's centre, which also moves its origin. */
  onRotate?: (id: string, rotation: [number, number, number], position?: [number, number, number]) => void
  gizmoMode?: GizmoMode
  scaleSpace?: 'world' | 'local'
  rotateSpace?: 'world' | 'local'
  /** Drags land on the floor grid, in 15° turns and 0.25 size steps (editing/snapping.ts). */
  snap?: boolean
  sceneId?: string
  environmentId?: string
  startCamera?: CameraPose
  cameraMode?: CameraMode
  resetToken?: number
  /**
   * Bumped by the editor when an edit is rejected. A rejected edit leaves
   * ProjectData unchanged, so the object-sync signature below would not change
   * and a previewed mesh would stay at the invalid pose. Including this token in
   * that signature forces one rebuild from the authoritative project data.
   */
  syncToken?: number
  interactive?: boolean
  /**
   * Whether the WHEN→DO runtime is live. Deliberately separate from
   * `interactive`, which only toggles gizmo/selection interactivity: authoring
   * with gizmos off must still never fire rules, and a future in-editor Preview
   * needs to run rules with the editor chrome still present. Edit mode does no
   * Tier 1/2/3 work at all.
   */
  runtimeMode?: 'edit' | 'play'
  /** Authored rules; only read in play mode. */
  rules?: readonly InteractionRule[]
  /** Zones for the active scene; only read in play mode. */
  zones?: readonly ZoneDefinition[]
  /** The zone picked in Things in this room; its dome is drawn stronger. */
  selectedZoneId?: string | null
  /** The zones around the selected thing; with no zone selected, they stay clear and the other zones fade. */
  focusZoneIds?: readonly string[]
  /** Authored audio presettings; only read in play mode. */
  audioAssets?: readonly AudioAssetMeta[]
  /** Authored master/channel mix defaults; only read in play mode. */
  audioSettings?: AudioSettings
  /** Visitor's own master volume (0 to 1) and mute, layered over the project's authored settings. */
  audioMasterVolume?: number
  audioMasterMuted?: boolean
  /** Authored inline text assets, fed to the text system and resolver. */
  textAssets?: readonly TextAssetMeta[]
  orthographic?: boolean
  onOrthographicChange?: (value: boolean) => void
  showOctaOrb?: boolean
  showAxisIndicator?: boolean
  // Shrinks the OctaOrb / axis indicator
  compactOverlays?: boolean
  /** Where the right-edge column of OctaOrb, axis indicator and stats starts, so a host can keep it below its own controls. */
  overlayInsetTop?: number
  /** Shows the FPS / object count */
  showStats?: boolean
  /** How much of the environment's walls to show; lower settings clip it horizontally. */
  walls?: WallCut
  /** The room's picked wall and floor style (SceneData.surfaces); absent = Style 1 (Original, the model's own look) everywhere. */
  surfaces?: RoomSurfaces
  /** The room's lighting mood (SceneData.light); absent = Bright. */
  light?: LightMood
  /** What is above the room: a ceiling or a painted sky (SceneData.sky); absent = a ceiling. */
  sky?: RoomSky
  /** Reports the current snapped view (e.g., 'TOP', 'FRONT'), or null when the camera is freely rotated. */
  onViewLabelChange?: (label: string | null) => void
  /** Draws the hint text in the viewport corner; the editor shows it in its footer instead. */
  showHint?: boolean
  /** Play mode's movement; looking is a drag in every one. Absent keeps pointer-lock look. */
  playMove?: PlayMove
  /** Pins and lock badges drawn over the room (suggested spots, locked objects); look-only. */
  markers?: readonly SceneMarker[]
  /**
   * A click (not a drag) in the viewport: the object under the pointer, if any, where the
   * pointer meets the floor (y = 0), if it does, and the spot whose pin or label was clicked.
   * For tools that place or pick without the gizmo.
   */
  onPick?: (pick: ViewportPick) => void
  /**
   * PLACING from the catalogue: the thing to place, which follows the pointer over the floor with
   * the space it takes outlined green (fits) or red (in front of a door, off the floor). A click
   * where it fits calls onPlace with where; elsewhere it says why not. Null or absent: not placing.
   */
  placing?: SceneObject | null
  /** How far the thing being placed is turned (radians, about the vertical), by R: a live value, read every frame. */
  placingTurn?: { readonly current: number }
  onPlace?: (position: [number, number, number]) => void
  /** Shows the floor's green (things can go) and red (kept clear for doors) parts, e.g. while a teacher places spots. */
  placeGuide?: boolean
  /**
   * Outlines the floor under the pointer, this many metres either side of it, green where it fits
   * and red where not: what a click would take up (e.g. a teacher's new spot). Look only: the click
   * still goes to onPick. Null or absent: no outline.
   */
  pointerReach?: number | null
  /**
   * This room just got a new door (a room was added beside it): once it and its things have loaded,
   * anything standing in a door's clear space is pushed straight back out of it, and
   * onClearDoorways gets the new positions (none if nothing was in the way) to save as one step.
   */
  /** A card's Look closer for this thing, which shows it close up (RuntimeView). */
  onLookCloser?: (objectId: string) => void
  clearDoorways?: boolean
  onClearDoorways?: (moves: { id: string; position: [number, number, number] }[], names: string[], stuck: string[]) => void
  /** The doors to the rooms beside this one, on the room's walls (roomDoors.ts). */
  doors?: readonly RoomDoor[]
  /** A click on a door or its label: the room it leads to. */
  onDoor?: (sceneId: string) => void
  /**
   * Play: the visitor came in through the door on this side, so they start a step inside it
   * (and the tour's Entrance is there) instead of at the room's start view. Absent = start view.
   */
  arriveFrom?: DoorSide | null
  /** Try it: only these things show (one thing, or a zone's things). Absent = everything. */
  startAt?: readonly string[]
  /** Try it: Play opens exactly here (the editor's view of the things), not dropped to eye level. */
  startPose?: CameraPose
  /** Play, Tour spots: the exhibit being visited, spotlit while the room's other exhibits hide. */
  tourFocusId?: string | null
  /**
   * Play: the room the play session says has started, with its arrival count. Each new arrival
   * starts the room's run (playRun's arrive) once, and only while this room is the one shown.
   * Left out (not managed by a play session), the run starts on its first frame as before.
   */
  startedRoom?: { sceneId: string; arrival: number } | null
  /** Play: this room's environment has loaded (the play session's 'environment' part). */
  onRoomReady?: (sceneId: string) => void
  /** Play: this room's environment failed to load. */
  onRoomFailed?: (sceneId: string, reason: string) => void
  /** Play: every runtime event (click, sceneStart, zoneEnter, ...), for the visitor's analytics. */
  onPlayEvent?: (event: { kind: string; objectId?: string; payload?: Record<string, unknown> }) => void
}

export type ViewportPick = { objectId: string | null; floorPoint: [number, number, number] | null; spotId?: string | null }

// What the pointer and keys do right now, for the hint line in the viewport or editor footer.
export const viewportHintText = (cameraMode: CameraMode, interactive: boolean, gizmoMode: GizmoMode): string | null =>
  cameraMode === 'walk'
    ? interactive
      ? 'Drag to look : WASD to walk : X/C to fly up/down : Shift to sprint : Click to select'
      : 'Click to look around : WASD to walk : Shift to sprint : Esc to exit : R to restart'
    : !interactive
      ? null
      : gizmoMode === 'move'
        ? 'Drag an axis arrow to move on one axis, or drag the object to move freely'
        : gizmoMode === 'scale'
          ? 'Drag the white cube up/right to grow, down/left to shrink : drag a coloured handle to resize along one axis'
          : gizmoMode === 'rotate'
            ? 'Drag a ring to rotate around that axis'
            : 'Click to select : Drag to move'

export type ViewPreset = 'angled' | 'top' | 'front' | 'side'
export type WallCut = 'full' | 'half' | 'low'

// Unit view directions (target -> camera) for the floating "View" buttons.
const VIEW_PRESET_DIRECTIONS: Record<ViewPreset, THREE.Vector3> = {
  angled: new THREE.Vector3(1, 0.8, 1).normalize(),
  top: new THREE.Vector3(0, 1, 0),
  front: new THREE.Vector3(0, 0, 1),
  side: new THREE.Vector3(1, 0, 0),
}

const NO_KEYS: ReadonlySet<string> = new Set()

const DOOR_NOTICE_MS = 2500
// how far from the middle of the view an exhibit still counts as the one being looked at (radians, about 35 degrees)
const SPOT_VIEW_ANGLE = 0.6

// Fraction of the environment's height kept visible for each wall setting.
const WALL_CUT_HEIGHT: Record<WallCut, number | null> = { full: null, half: 0.5, low: 0.12 }

// Clips every environment material at a fraction of the environment's height, so
// walls can be cut down to see into a room from an angle. Authored objects are untouched.
const applyWallCut = (group: THREE.Group, walls: WallCut) => {
  const fraction = WALL_CUT_HEIGHT[walls]
  const box = new THREE.Box3().setFromObject(group)
  const planes = fraction === null || box.isEmpty()
    ? null
    : [new THREE.Plane(new THREE.Vector3(0, -1, 0), box.min.y + (box.max.y - box.min.y) * fraction)]
  group.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return
    const materials = Array.isArray(child.material) ? child.material : [child.material]
    materials.forEach((material: THREE.Material) => {
      material.clippingPlanes = planes
      material.needsUpdate = true
    })
  })
}

interface ViewportStats {
  fps: number
  frameMs: number
  objects: number
  meshes: number
  drawCalls: number
  triangles: number
}

export interface ViewportHandle {
  getCameraPose: () => CameraPose
  /**
   * Tears down the live run and starts a fresh one. Wired to "Restart scene";
   * "Exit simulation" gets the same teardown via unmount.
   */
  restartRuntime: () => void
  /** Play mode: call just before switching rooms, while the old room is still loaded (runs exitRoom). */
  exitRoom: () => void
  /** Snaps to a preset view; Top/Front/Side switch to orthographic, Angled back to perspective. */
  setViewPreset: (preset: ViewPreset) => void
  /** Dolly toward (< 1) or away from (> 1) the orbit pivot. */
  zoomBy: (factor: number) => void
  /** Frames the selected object (same as the F key). */
  focusSelected: () => void
  /** Frames the environment plus every object (same as the H key). */
  frameAll: () => void
  /** Play mode: the on-screen joystick, each axis -1..1 (x right, z forward); 0, 0 on release. */
  setJoystick: (x: number, z: number) => void
  /** Play mode: walk to the tour spot in front of that exhibit and face it. */
  goToSpot: (objectId: string) => void
  /** Play mode: a tour spot's floor marker in viewport pixels, or null when behind the visitor or not worked out yet. */
  spotScreenPoint: (objectId: string) => { x: number; y: number } | null
  /**
   * Play mode: where the label of the door to `sceneId` is on screen (viewport pixels), its
   * turn from straight ahead (radians, + to the right, ±PI behind) and whether it is in view.
   * Null when there is no such door.
   */
  doorScreenPoint: (sceneId: string) => DoorScreenPoint | null
  /** Play mode: start working out these exhibits' tour spots in the background, ready for Tour spots. */
  prepareSpots: (objectIds: readonly string[]) => void
  /** Play: keyboard focus is on this thing's hotspot button (null: on none), so its dot is drawn larger. */
  focusHotspot: (objectId: string | null) => void
  /**
   * Walk with a mouse: takes the mouse for looking around (the crosshair), as a click on the
   * view does. Call it from a click or key press: the browser refuses it otherwise.
   */
  lookAround: () => void
  /**
   * Every thing in the room that gets a hotspot, whether it is drawn right now, and what hides it.
   * Empty outside Play. See hotspotSwitches.ts for how hiding works.
   */
  listHotspots: () => (HotspotInfo & { name: string })[]
  /** Hides a thing's hotspot (ALL_HOTSPOTS: every one) for your feature's own reason, e.g. 'tutorial'. */
  hideHotspot: (objectId: string, reason: string) => void
  /** Takes back only what `reason` hid; another feature's hide still holds. */
  showHotspot: (objectId: string, reason: string) => void
  /** Takes back everything `reason` hid. Call it when your feature ends. */
  clearHotspotReason: (reason: string) => void
  /** Called when the hotspot list or any hide/show changes (not every frame); returns the unsubscribe. */
  onHotspotsChange: (listener: () => void) => () => void
  /** Play: the visitor clicked a thing's hotspot, the same as clicking the thing. */
  clickObject: (objectId: string) => void
  /** Editor: hides everything but these things and glides to fit them in view, from the current angle; false if it can't (not loaded yet). */
  glideToTryIt: (objectIds: readonly string[]) => boolean
  /** Editor: a picture of what Play will see from here, at Play's size (null if it can't), so Try it can hold it up while Play loads. */
  snapshot: (width: number, height: number) => string | null
  /** Try it: true once the room and the things being tried have loaded. */
  tryItReady: () => boolean
  /** A thing's shape as a box in its own space (before its move, turn and size), or null while it is still loading. */
  localBoundsOf: (objectId: string) => THREE.Box3 | null
  /**
   * Where a button under a thing (or under a point on the floor) goes: centred on it, at its lowest
   * point on screen, in viewport pixels. Null while it is loading or behind the camera.
   */
  screenPointBelow: (target: { objectId: string } | { point: [number, number, number] }) => { x: number; y: number } | null
  /** Whether a thing taking up this floor area may stand there: null if so, else why not (editor/placementRules.ts). */
  checkPlacement: (area: FloorArea) => PlacementProblem | null
  /** Says briefly over the room why a place was refused (placementRules' placementMessage). */
  showPlacementNotice: (problem: PlacementProblem) => void
  /**
   * The smallest move (x, z) that takes something taking up this area out of every door's way and
   * keeps it on the floor: [0, 0] if it isn't in the way, null if it can't be (too big).
   */
  wayOutOfDoorways: (area: FloorArea) => [number, number] | null
  /**
   * The things (by name) that would block a door on `side` of this room and couldn't be moved clear
   * of it: a room may not be added there until they are moved or shrunk. Empty if none, or if the
   * room hasn't loaded yet.
   */
  blockersOfNewDoor: (side: DoorSide) => string[]
  /** Shows a short message over the room for a moment. */
  showNotice: (text: string) => void
  /** Look closer: a copy of a thing as it stands in the room (sharing its model), or null if it isn't there. */
  inspectCopyOf: (objectId: string) => THREE.Object3D | null
  /**
   * Of these things (a room's tour spots), the one the visitor is dealing with now: the one whose
   * card is open, else the one nearest the middle of the view, else the nearest. Null if none is
   * in the room. For starting Tour spots from where the visitor already is.
   */
  spotInView: (objectIds: readonly string[]) => string | null
  /** Closes every info card that's open (Play: leaving Tour spots for Walk or Tap to go). */
  closeCards: () => void
  /** The room floor's height, where zone domes stand. */
  floorHeight: () => number
  /** The room floor's shorter side, so a zone is never made wider than the room. */
  floorAcross: () => number
}

// 'TOP', 'FRONT', … when `direction` (target -> camera) is flat against a face,
// 'TOP-FRONT', … when it looks along a cube edge, else null.
const faceLabelFor = (direction: THREE.Vector3): string | null => {
  const index = matchFaceView(direction)
  if (index !== null) return FACE_VIEWS[index].label
  const edgeIndex = matchEdgeView(direction)
  return edgeIndex === null ? null : EDGE_VIEWS[edgeIndex].label
}

/** Layers the visitor's master volume and mute over the authored settings; an unset value leaves the authored one alone. */
const applyAudioMaster = (audio: AudioSystem, master: { volume?: number; muted?: boolean }): void => {
  if (master.volume !== undefined) audio.setMaster(master.volume)
  if (master.muted !== undefined) audio.muteMaster(master.muted)
}

const Viewport = forwardRef<ViewportHandle, ViewportProps>(function Viewport(
  {
    objects, selectedId, onSelect, onMove, onScale, onRotate,
    gizmoMode = 'select',
    scaleSpace = 'world',
    rotateSpace = 'world',
    snap = false,
    sceneId = '',
    environmentId = defaultEnvironmentId,
    startCamera = defaultCameraPose(),
    cameraMode = 'orbit',
    resetToken = 0,
    syncToken = 0,
    interactive = true,
    runtimeMode = 'edit',
    rules = [],
    zones = [],
    selectedZoneId = null,
    focusZoneIds,
    audioAssets = [],
    audioSettings,
    audioMasterVolume,
    audioMasterMuted,
    textAssets = [],
    orthographic = false,
    onOrthographicChange,
    showOctaOrb = true,
    showAxisIndicator = true,
    compactOverlays = false,
    overlayInsetTop = OVERLAY_MARGIN,
    showStats = false,
    walls = 'full',
    surfaces,
    light,
    sky,
    onViewLabelChange,
    showHint = true,
    playMove,
    markers,
    onPick,
    placing = null,
    placingTurn,
    onPlace,
    placeGuide = false,
    pointerReach = null,
    clearDoorways = false,
    onLookCloser,
    onClearDoorways,
    doors,
    onDoor,
    arriveFrom,
    startAt,
    startPose,
    tourFocusId,
    startedRoom,
    onRoomReady,
    onRoomFailed,
    onPlayEvent,
  },
  ref,
) {
  const mountRef = useRef<HTMLDivElement>(null)
  const [stats, setStats] = useState<ViewportStats | null>(null)
  // runtimeMode/rules/zones travel through this same ref rather than a second
  // mechanism, so flipping into play mode never re-runs the setup effect and
  // never tears down the WebGL context.
  const dataRef = useRef({ objects, selectedId, onSelect, onMove, onScale, onRotate, gizmoMode, scaleSpace, rotateSpace, snap, startCamera, cameraMode, orthographic, onOrthographicChange, showOctaOrb, showAxisIndicator, compactOverlays, overlayInsetTop, showStats, syncToken, runtimeMode, rules, zones, selectedZoneId, focusZoneIds, audioAssets, audioSettings, sceneId, playMove, onPick, doors, onDoor, arriveFrom, tourFocusId, startAt, startPose, placing, placingTurn, onPlace, placeGuide, pointerReach, clearDoorways, onClearDoorways, onLookCloser, startedRoom, onRoomReady, onRoomFailed, onPlayEvent })
  dataRef.current = { objects, selectedId, onSelect, onMove, onScale, onRotate, gizmoMode, scaleSpace, rotateSpace, snap, startCamera, cameraMode, orthographic, onOrthographicChange, showOctaOrb, showAxisIndicator, compactOverlays, overlayInsetTop, showStats, syncToken, runtimeMode, rules, zones, selectedZoneId, focusZoneIds, audioAssets, audioSettings, sceneId, playMove, onPick, doors, onDoor, arriveFrom, tourFocusId, startAt, startPose, placing, placingTurn, onPlace, placeGuide, pointerReach, clearDoorways, onClearDoorways, onLookCloser, startedRoom, onRoomReady, onRoomFailed, onPlayEvent }

  // One TextSystem for the mounted viewport lifetime, created lazily so React
  // strict/dev re-renders don't build spare instances. TextPanelHost renders
  // from its store; the runtime effect below registers its executors.
  const textLibraryRef = useRef<TextLibrary | null>(null)
  const textSystemRef = useRef<TextSystem | null>(null)
  if (textLibraryRef.current === null) textLibraryRef.current = new TextLibrary()
  if (textSystemRef.current === null) textSystemRef.current = new TextSystem({ library: textLibraryRef.current })
  const text = textSystemRef.current

  // Which hotspots are switched off, and why (hotspotSwitches.ts). Lives as long as the
  // viewport, so a feature can hide hotspots before Play draws them.
  const hotspotSwitchesRef = useRef<HotspotSwitches | null>(null)
  if (hotspotSwitchesRef.current === null) hotspotSwitchesRef.current = createHotspotSwitches()
  const hotspotSwitches = hotspotSwitchesRef.current
  // Set by the setup effect: the hotspots Play has right now
  const hotspotListRef = useRef<() => HotspotInfo[]>(() => [])
  const hotspotListenersRef = useRef(new Set<() => void>())

  // Text content lives in project data, so TextLibrary is the single source
  // TextSystem.open reads. Text is deliberately NOT also fed to the asset
  // resolver chain: two feeds for the same bytes is two things to keep in
  // sync, and the chain's copy had no reader. When text gains a non-inline
  // origin (a document drive or a signed URL) the chain becomes the right
  // home for it, because only a descriptor can express loading/error — see
  // https://github.com/gsherman01/Project5_Team17_DoReMi-yaki/wiki/Media-Policy-and-Cloud-Download.
  // Links point at the project wiki; migration is still in progress.
  useEffect(() => {
    textLibraryRef.current?.setTextAssets(textAssets)
  }, [textAssets])
  
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const applyPoseRef = useRef<(pose: CameraPose) => void>(() => {})
  const environmentGroupRef = useRef<THREE.Group | null>(null)
  const currentEnvDisposeRef = useRef<(() => void) | null>(null)
  // Walk-mode look direction. Lives outside the setup effect so the camera-mode-switch
  // effect below can re-seed it from the camera's current orientation on every transition.
  const yawRef = useRef(0)
  const pitchRef = useRef(0)
  // Walk-mode eye height, pinned each time a camera pose is applied (initial load,
  // scene reset, or Home) so WASD movement stays ground-locked instead of flying.
  const walkHeightRef = useRef(0)
  // Orbit view saved on entering walk mode and restored on leaving it. Cleared when a
  // pose is applied mid-walk (Reset view, scene load) so that newer pose wins.
  const orbitPoseRef = useRef<{ position: THREE.Vector3; target: THREE.Vector3; up: THREE.Vector3 } | null>(null)
  // Set by the setup effect; lets the imperative handle reach the live run.
  const restartRuntimeRef = useRef<() => void>(() => {})
  // Set by the setup effect; lets RuntimeView end this room's run before it switches rooms
  const exitRoomRef = useRef<() => void>(() => {})
  // The live AudioSystem (set by the setup effect) and the visitor's master settings, read by that
  // effect at creation and applied by the effect below whenever the visitor changes them.
  const audioRef = useRef<AudioSystem | null>(null)
  const audioMasterRef = useRef({ volume: audioMasterVolume, muted: audioMasterMuted })
  audioMasterRef.current = { volume: audioMasterVolume, muted: audioMasterMuted }
  // Set by the setup effect; lets effects outside it (environment swaps, prop
  // changes) wake the on-demand render loop.
  const requestRenderRef = useRef<() => void>(() => {})
  // Set by the setup effect; camera actions the floating view controls call through the handle.
  const viewActionsRef = useRef<Pick<ViewportHandle, 'setViewPreset' | 'zoomBy' | 'focusSelected' | 'frameAll'>>({
    setViewPreset: () => {}, zoomBy: () => {}, focusSelected: () => {}, frameAll: () => {},
  })
  // Set by the setup effect; the info card's side of Play: where its thing is on screen, and Look closer (TextPanelHost).
  const cardViewRef = useRef<CardView>({ boxFor: () => null, hasThing: () => false, lookCloser: () => {}, resumeLook: () => {} })
  // Set by the setup effect; Walk takes the mouse for looking around (ViewportHandle.lookAround)
  const lookAroundRef = useRef<() => void>(() => {})
  // Set by the setup effect; play-mode movement the runtime's controls call through the handle.
  const playActionsRef = useRef<Pick<ViewportHandle, 'goToSpot' | 'spotScreenPoint' | 'doorScreenPoint' | 'prepareSpots' | 'focusHotspot' | 'clickObject' | 'glideToTryIt'>>({
    goToSpot: () => {}, spotScreenPoint: () => null, doorScreenPoint: () => null, prepareSpots: () => {}, focusHotspot: () => {}, clickObject: () => {}, glideToTryIt: () => false,
  })
  // Set by the setup effect; measures a thing's shape for wrapping it in a zone (editor/zoneFootprint.ts).
  const localBoundsRef = useRef<(objectId: string) => THREE.Box3 | null>(() => null)
  const screenPointBelowRef = useRef<ViewportHandle['screenPointBelow']>(() => null)
  // set by the setup effect once the doors exist; null = anywhere is fine
  const checkPlacementRef = useRef<ViewportHandle['checkPlacement']>(() => null)
  const wayOutOfDoorwaysRef = useRef<ViewportHandle['wayOutOfDoorways']>(() => [0, 0])
  const inspectCopyRef = useRef<ViewportHandle['inspectCopyOf']>(() => null)
  const spotInViewRef = useRef<ViewportHandle['spotInView']>(() => null)
  const closeCardsRef = useRef<() => void>(() => {})
  const blockersOfNewDoorRef = useRef<ViewportHandle['blockersOfNewDoor']>(() => [])
  const snapshotRef = useRef<(width: number, height: number) => string | null>(() => null) // set once the renderer is made, below
  const tryItReadyRef = useRef(false) // Try it: set once the room and the things being tried have loaded
  // Set by the setup effect; the room floor's height, for sizing a zone's dome from the floor up.
  const floorHeightRef = useRef<() => number>(() => 0)
  // Set by the setup effect; the room floor's shorter side, for the zone panel's + button.
  const floorAcrossRef = useRef<() => number>(() => Infinity)
  // The on-screen joystick, read every frame by the walk camera.
  const joystickRef = useRef({ x: 0, z: 0 })
  const wallsRef = useRef(walls)
  wallsRef.current = walls
  const surfacesRef = useRef(surfaces)
  surfacesRef.current = surfaces
  const lightRef = useRef(light)
  lightRef.current = light
  const skyRef = useRef(sky)
  skyRef.current = sky
  const [envStatus, setEnvStatus] = useState<EnvStatus>({ state: 'loading', progress: 0 })
  const [reloadToken, setReloadToken] = useState(0)
  // Name of the OctaOrb face the camera is snapped to ('TOP', 'FRONT', …), shown as a
  // header; null once the user orbits away or the view is reset.
  const [faceLabel, setFaceLabel] = useState<string | null>(null)
  // Tracks every object currently loading/erroring so the interaction controller
  // can skip them at pick time; see requirement 2 in the Stage 6 plan section.
  const unpickableAssetIdsRef = useRef<Set<string>>(new Set())
  const markersRef = useRef<ReturnType<typeof createSceneMarkers> | null>(null)
  // the doors: redrawn on the loaded room's outline; the entrance is where a visitor starts
  const refreshDoorsRef = useRef<() => void>(() => {})
  // Refits the floor grid to the environment that just loaded (floorGrid.ts); set by the setup effect.
  const fitFloorRef = useRef<() => void>(() => {})
  const entrancePoseRef = useRef<() => CameraPose>(() => dataRef.current.startCamera)
  const cancelGlideRef = useRef<() => void>(() => {})
  // a room finished loading: stop moving, and (call the result once at the door) carry on with the tour
  const resumeTourRef = useRef<() => () => void>(() => () => {})
  // the room now standing in the scene, once it has loaded (null while the next one loads):
  // doors are only placed in it, never in the room being left
  const loadedRoomRef = useRef<LoadedRoom | null>(null)
  // "Walk up to the door…", shown for a moment when a far door is clicked while walking
  const [doorNotice, setDoorNotice] = useState<string | null>(null)
  const doorNoticeTimer = useRef<number | undefined>(undefined)
  const showDoorNoticeRef = useRef((text: string) => {
    setDoorNotice(text)
    window.clearTimeout(doorNoticeTimer.current)
    doorNoticeTimer.current = window.setTimeout(() => setDoorNotice(null), DOOR_NOTICE_MS)
  })
  useEffect(() => () => window.clearTimeout(doorNoticeTimer.current), [])
  const [selectedAssetDescriptor, setSelectedAssetDescriptor] = useState<AssetDescriptor | undefined>(undefined)

  useImperativeHandle(ref, () => ({
    getCameraPose: (): CameraPose => {
      const camera = cameraRef.current
      if (!camera) return dataRef.current.startCamera
      return getCameraPose(camera)
    },
    restartRuntime: () => restartRuntimeRef.current(),
    exitRoom: () => exitRoomRef.current(),
    setViewPreset: (preset) => viewActionsRef.current.setViewPreset(preset),
    zoomBy: (factor) => viewActionsRef.current.zoomBy(factor),
    focusSelected: () => viewActionsRef.current.focusSelected(),
    frameAll: () => viewActionsRef.current.frameAll(),
    setJoystick: (x, z) => { joystickRef.current = { x, z } },
    goToSpot: (objectId) => playActionsRef.current.goToSpot(objectId),
    spotScreenPoint: (objectId) => playActionsRef.current.spotScreenPoint(objectId),
    glideToTryIt: (objectIds) => playActionsRef.current.glideToTryIt(objectIds),
    doorScreenPoint: (sceneId) => playActionsRef.current.doorScreenPoint(sceneId),
    prepareSpots: (objectIds) => playActionsRef.current.prepareSpots(objectIds),
    focusHotspot: (objectId) => playActionsRef.current.focusHotspot(objectId),
    lookAround: () => lookAroundRef.current(),
    listHotspots: () => {
      const objects = dataRef.current.objects as readonly SceneObject[]
      return hotspotListRef.current().map((info) => ({ ...info, name: objects.find((object) => object.id === info.objectId)?.name ?? info.objectId }))
    },
    hideHotspot: (objectId, reason) => hotspotSwitches.hide(objectId, reason),
    showHotspot: (objectId, reason) => hotspotSwitches.show(objectId, reason),
    clearHotspotReason: (reason) => hotspotSwitches.clearReason(reason),
    onHotspotsChange: (listener) => {
      hotspotListenersRef.current.add(listener)
      return () => { hotspotListenersRef.current.delete(listener) }
    },
    clickObject: (objectId) => playActionsRef.current.clickObject(objectId),
    localBoundsOf: (objectId) => localBoundsRef.current(objectId),
    screenPointBelow: (target) => screenPointBelowRef.current(target),
    checkPlacement: (area) => checkPlacementRef.current(area),
    showPlacementNotice: (problem) => showDoorNoticeRef.current(placementMessage(problem)),
    wayOutOfDoorways: (area) => wayOutOfDoorwaysRef.current(area),
    blockersOfNewDoor: (side) => blockersOfNewDoorRef.current(side),
    showNotice: (text) => showDoorNoticeRef.current(text),
    inspectCopyOf: (objectId) => inspectCopyRef.current(objectId),
    spotInView: (objectIds) => spotInViewRef.current(objectIds),
    closeCards: () => closeCardsRef.current(),
    snapshot: (width, height) => snapshotRef.current(width, height),
    tryItReady: () => tryItReadyRef.current,
    floorHeight: () => floorHeightRef.current(),
    floorAcross: () => floorAcrossRef.current(),
  }), [hotspotSwitches]) // made once per viewport, so this never re-runs

  // Scene/renderer/camera setup — created once. All per-render values are read from refs so
  // toggling camera mode, gizmo mode, or editing objects never tears down the WebGL context.
  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(EDITOR_SKY)
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200)
    cameraRef.current = camera
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    // Per-material clipping, used only by the environment's wall cut (applyWallCut).
    renderer.localClippingEnabled = true
    mount.appendChild(renderer.domElement)

    // Corner OctaOrb + axis indicator, drawn into the same canvas after the main pass.
    const overlays = createViewportOverlays(mount, renderer.domElement)

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    const objectsGroup = new THREE.Group()
    const environmentGroup = new THREE.Group()
    environmentGroupRef.current = environmentGroup
    scene.add(environmentGroup)
    scene.add(objectsGroup)

    // Zone domes - a pure rendering aid over ZoneDefinition, never consulted by the
    // zone tracker or dispatcher. Shown while editing only; hidden in Play.
    const zoneVisualsGroup = new THREE.Group()
    scene.add(zoneVisualsGroup)
    const zoneVisuals = createZoneVisuals(zoneVisualsGroup)

    // a thing's own shape never changes while its node lives, so it is measured once
    const shapeCache = new WeakMap<THREE.Object3D, THREE.Box3>()
    // the middle of these things' floor footprint from their meshes right now, and how high the tallest reaches, so a dome slides along mid-drag
    const liveCentre = (objectIds: readonly string[]): { centre: [number, number, number]; top: number } | null => {
      const rects: FloorRect[] = []
      let top = -Infinity
      for (const id of objectIds) {
        const node = objectsGroup.getObjectByName(id)
        if (!node) return null // still loading: the dome uses its saved position
        let shape = shapeCache.get(node)
        if (!shape) {
          shape = artefactLocalBounds(node)
          shapeCache.set(node, shape)
        }
        if (shape.isEmpty()) return null
        node.updateWorldMatrix(true, false)
        const box = shape.clone().applyMatrix4(node.matrixWorld)
        rects.push({ minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, floorY: box.min.y, topY: box.max.y })
        top = Math.max(top, box.max.y) // the highest point of any wrapped thing
      }
      const footprint = wrapFootprint(rects)
      return footprint ? { centre: footprint.centre, top } : null
    }

    // Keep editor-only gizmos outside the authored artefact group. Artefact
    // synchronisation may rebuild objects, but must never dispose the gizmos.
    const gizmoSet = createGizmoSet()
    const { group: gizmoGroup, axisArrows, scaleHandles, rotateHandles, originHandle, uniformScaleHandle } = gizmoSet
    scene.add(gizmoGroup)

    // The room's lights, set to its mood (roomLighting.ts). isExhibitThing is defined further down.
    const roomLighting = createRoomLighting({ scene, objectsGroup, isExhibit: (node) => isExhibitThing(node) })
    const roomEnclosure = createRoomEnclosure({ scene, editorSky: EDITOR_SKY })
    // Editor floor (see floorGrid.ts).
    const floor = createFloorGrid()
    const grid = floor.group
    // The room's walkable floor, moved up to a slab floor's top when a room loads (fitFloorRef).
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    scene.add(grid)
    // The grid covers the loaded room's floor and counts its cells from the room's centre.
    // It also sits on top of the room's floor, which in a slab-built room is above y = 0.
    // the top of the room's walls (world y), which things may not go above; null before a room loads
    let roomTop: number | null = null
    fitFloorRef.current = () => {
      const bounds = new THREE.Box3().setFromObject(environmentGroup)
      roomTop = bounds.isEmpty() ? null : bounds.max.y
      floor.fit(floorLayoutFor(bounds))
      grid.position.y = findFloorHeight(environmentGroup, bounds)
      floorPlane.constant = -grid.position.y
      roomLighting.fit(bounds, grid.position.y)
      roomEnclosure.fit(bounds)
    }
    fitFloorRef.current()
    floorHeightRef.current = () => grid.position.y // the room's floor, which the domes stand on
    floorAcrossRef.current = () => {
      const size = floorLayoutBox(floor.layout).getSize(new THREE.Vector3())
      return Math.min(size.x, size.z) // the floor's shorter side
    }

    // Orbit/pan/zoom for arranging content — disabled while walking or dragging/gizmo-manipulating an object.
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.12
    controls.maxDistance = 40
    controls.minDistance = 1
    // Wheel zooms toward whatever is under the cursor (shifting the pivot with it) rather
    // than always toward the pivot — so you can zoom straight onto an off-centre object.
    controls.zoomToCursor = true
    // Full range, not just down to the horizon — OctaOrb's BOTTOM tip snaps the camera to
    // straight-up-from-below (polar angle Math.PI), and controls.update() runs every frame
    // regardless of how the camera got there, so any tighter cap here would clamp that snap
    // back to near-horizontal on the very next frame.
    controls.maxPolarAngle = Math.PI
    // OctaOrb views can leave camera.up off world Y, which OrbitControls can't rotate
    // around — hand it back a Y-up camera whenever a rotate drag begins (pan/zoom keep the
    // current up, so a rolled view survives them). State is set before 'start' fires;
    // 0 / 3 / 6 are OrbitControls' ROTATE / TOUCH_ROTATE / TOUCH_DOLLY_ROTATE.
    controls.addEventListener('start', () => {
      // grabbing the camera stops a View-button glide where it is
      cameraGlide.cancel()
      const { state } = controls as unknown as { state: number } // runtime field, missing from @types/three
      if (state === 0 || state === 3 || state === 6) {
        realignOrbitUp(camera, controls)
        // Orbiting leaves the snapped face, and orthographic only belongs to face views
        // (the OctaOrb switches it on) — drop back to perspective for free orbiting.
        setFaceLabel(null)
        if (dataRef.current.orthographic) dataRef.current.onOrthographicChange?.(false)
      }
    })
    controlsRef.current = controls
    // View buttons swing the camera to their view instead of jumping (cameraController.ts)
    const cameraGlide = createCameraGlide(camera, controls)

    // Orthographic camera mirrors the perspective camera's position/rotation every frame
    // (see syncOrthoCamera) so switching projection never requires re-binding controls.
    const orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200)
    const activeCameraRef: { current: THREE.Camera } = { current: camera }

    applyPoseRef.current = (pose) => {
      cameraGlide.cancel()
      const effectivePose = dataRef.current.runtimeMode === 'play' && !dataRef.current.startPose // Try it keeps the editor's view as it is
        ? { position: [pose.position[0], EYE_HEIGHT, pose.position[2]] as [number, number, number], target: [pose.target[0], EYE_HEIGHT, pose.target[2]] as [number, number, number] }
        : pose
      const orientation = applyCameraPose(camera, controls, effectivePose)
      yawRef.current = orientation.yaw
      pitchRef.current = orientation.pitch
      walkHeightRef.current = camera.position.y
      orbitPoseRef.current = null
      setFaceLabel(null)
    }
    applyPoseRef.current(dataRef.current.startCamera)

    // Draw on demand: the frame loop keeps running its logic, but only calls
    // renderer.render() after requestRender() or when the camera has moved.
    const scheduler = createRenderScheduler()
    const { requestRender } = scheduler
    requestRenderRef.current = requestRender
    // Walls between the orbit camera and the room turn see-through (wallFade.ts)
    const wallFade = createWallFade(scene, environmentGroup, requestRender)

    // Info inside the room: fact cards shown as signs above their things (see
    // inRoomMedia.ts). Rebuilt with the objects, placed every frame.
    const inRoom = createInRoomMedia({
      scene,
      objectsGroup,
      resolveMedia: resolveLocalMedia,
      getText: (assetId) => textLibraryRef.current?.getMeta(assetId),
      requestRender,
    })
    // Play's hotspots: a dot inside the room over every thing a visitor can interact with (playHotspots.ts)
    const hotspots = createPlayHotspots(scene, objectsGroup, hotspotSwitches)
    hotspotListRef.current = () => (dataRef.current.runtimeMode === 'play' ? hotspots.list() : [])
    const tellHotspotListeners = () => {
      requestRender()
      hotspotListenersRef.current.forEach((listener) => listener())
    }
    const stopHotspotList = hotspots.onListChange(tellHotspotListeners)
    const stopHotspotSwitches = hotspotSwitches.subscribe(tellHotspotListeners)
    let hotspotsFor: { objects: readonly SceneObject[]; rules: readonly InteractionRule[] } | null = null

    const resize = () => {
      const width = mount.clientWidth
      const height = mount.clientHeight
      camera.aspect = width / Math.max(height, 1)
      camera.updateProjectionMatrix()
      renderer.setSize(width, height, false)
      // setSize wipes the canvas. Draw again straight away instead of on the next frame, or the
      // browser shows the empty canvas for a frame (the blink when the side panel opens or
      // closes, and on every step while it slides).
      drawNow()
    }
    // Every edit produces a new ProjectData via cloneProject, so reference
    // equality on `objects` is an exact change signal — no per-frame serialisation.
    // Cleared to null to force one rebuild from the authoritative data.
    let synced: { objects: readonly SceneObject[]; selectedId: string | null; syncToken: number } | null = null
    const syncObjects = () => {
      const { objects, selectedId, syncToken } = dataRef.current
      if (synced && synced.objects === objects && synced.selectedId === selectedId && synced.syncToken === syncToken) return
      syncArtefacts({
        group: objectsGroup,
        objects,
        selectedId,
        // A `model` asset's GLB may not be cached yet — retry once it resolves instead of
        // waiting for some unrelated prop change to naturally invalidate the memo.
        onModelLoaded: () => { synced = null },
      })
      synced = { objects, selectedId, syncToken }
      const tried = dataRef.current.startAt
      if (tried) objectsGroup.children.forEach((child) => { if (!tried.includes(child.name)) child.visible = false }) // Try it: only the things being tried show
      inRoom.sync(objects)
      hotspots.invalidate()
      requestRender()
    }

    // Try it: draw the view as Play will see it (Play's size, no editor-only lines) and take it as a picture
    snapshotRef.current = (width, height) => {
      const editorOnly = [grid, zoneVisualsGroup, gizmoGroup].filter((item) => item.visible)
      const drawnSize = renderer.getSize(new THREE.Vector2())
      const aspect = camera.aspect
      editorOnly.forEach((item) => { item.visible = false })
      renderer.setSize(width, height, false) // false: the page doesn't see the size change, it's put back before the next paint
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderer.render(scene, camera)
      const picture = renderer.domElement.toDataURL('image/jpeg', 0.9)
      editorOnly.forEach((item) => { item.visible = true })
      renderer.setSize(drawnSize.x, drawnSize.y, false)
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      renderer.render(scene, camera)
      return picture
    }

    // a thing's own shape, for zone footprints; null until its model has loaded
    localBoundsRef.current = (objectId) => {
      const node = objectsGroup.getObjectByName(objectId)
      if (!node) return null
      const box = artefactLocalBounds(node)
      return box.isEmpty() ? null : box
    }

    // under a thing: its box's corners on screen, centred across them, at the lowest one
    screenPointBelowRef.current = (target) => {
      const points: THREE.Vector3[] = []
      if ('objectId' in target) {
        const node = objectsGroup.getObjectByName(target.objectId)
        const box = node ? new THREE.Box3().setFromObject(node) : null
        if (!box || box.isEmpty()) return null
        for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) points.push(new THREE.Vector3(x, y, z))
      } else {
        points.push(new THREE.Vector3(...target.point))
      }
      camera.updateMatrixWorld()
      let sumX = 0
      let lowest = -Infinity
      for (const point of points) {
        if (point.clone().applyMatrix4(camera.matrixWorldInverse).z > -0.1) return null // behind the camera
        const ndc = point.project(camera)
        sumX += ((ndc.x + 1) / 2) * mount.clientWidth
        lowest = Math.max(lowest, ((1 - ndc.y) / 2) * mount.clientHeight)
      }
      return { x: sumX / points.length, y: lowest }
    }

    // A cloud pack model has no address until the asset manager has asked the server, so an object
    // can be skipped on the first pass. When an address arrives, rebuild once from the data.
    const stopCatalogWatch = subscribeCatalogChanges(() => { synced = null; requestRender() })

    // ---- WHEN→DO runtime (Tiers 1-3) -------------------------------------
    // All of it lives inside this effect so it shares the renderer's lifecycle:
    // the cleanup below tears the run down with the scene it was running in.
    const sequencer = createActionSequencer()
    const effects = createEffectRegistry()
    const actions = createActionRegistry()
    // One AudioSystem for the whole mounted viewport lifetime, not per-run: unlocking
    // the browser's AudioContext needs a real user gesture, and restarting the scene
    // should not force a visitor to click again. stopRun() below releases voices, not
    // the system itself; only unmount (this effect's cleanup) disposes it.
    const audio = new AudioSystem({
      backend: new WebAudioBackend(),
      resolver: audioResolver,
      settings: dataRef.current.audioSettings,
    })
    audio.setProjectAudioAssets(dataRef.current.audioAssets as AudioAssetMeta[])
    registerAudioActions(actions, audio)
    audioRef.current = audio
    applyAudioMaster(audio, audioMasterRef.current)

    // showPanel/hidePanel/advancePanel executors. The lookup reads the live
    // scene feed, so a rule can address any text attachment on an object or
    // zone in the active scene; disposers close panels on scene reset.
    const findTextAttachment = (attachmentId: string): TextAttachment | undefined => {
      for (const object of dataRef.current.objects as readonly SceneObject[]) {
        const found = object.attachments?.find((item) => item.id === attachmentId)
        if (found?.kind === 'text') return found
      }
      for (const zone of dataRef.current.zones as readonly ZoneDefinition[]) {
        const found = zone.attachments?.find((item) => item.id === attachmentId)
        if (found?.kind === 'text') return found
      }
      return undefined
    }
    registerTextActions(actions, text, { findAttachment: findTextAttachment })
    // "play its video": the playMedia/stopMedia executors open the video in a pop-up card
    registerMediaActions(actions, text, (attachmentId) => {
      for (const object of dataRef.current.objects as readonly SceneObject[]) {
        const video = object.attachments?.find((item) => item.id === attachmentId)
        if (video?.kind === 'video') return { object, video }
      }
      return undefined
    })
    
    // "hideHotspot" / "showHotspot": rules turning hotspots off and on (hotspotSwitches.ts)
    registerHotspotActions(actions, hotspotSwitches)
    actions.register(CHANGE_COLOR_KIND, createChangeColorExecutor(objectsGroup)) // wires "changeColor" to the real executor function
    
    let zoneTracker = createZoneTracker(dataRef.current.zones)
    let zonesSignature = JSON.stringify(dataRef.current.zones)
    zoneVisuals.rebuild(dataRef.current.zones)
    const occupiedZoneIds = new Set<string>()
    // The run lifecycle (start, restart, room change, stop) lives in playRun.ts
    const playRun = createPlayRun({
      getData: () => dataRef.current,
      sequencer,
      effects,
      actions,
      getZoneTracker: () => zoneTracker, // the tracker is rebuilt below when zones change
      occupiedZoneIds, // so leave() can fire zone exits for the zones the visitor is standing in
      stopAudio: () => audio.stopAll(),
      onClick: (objectId) => { // built-in click card/video needs the text system, so it stays here
        const panel = clickPanelFor((dataRef.current.objects as readonly SceneObject[]).find((object) => object.id === objectId), dataRef.current.rules)
        if (panel) {
          const handle = text.open(panel)
          effects.add(() => handle.close())
        }
      },
      observe: (event) => dataRef.current.onPlayEvent?.(event),
      onReset: () => { synced = null }, // one rebuild from the untouched project data
    })
    exitRoomRef.current = () => playRun.leave() // reachable from RuntimeView through the handle
    const emitRuntimeEvent = playRun.emit // existing callers (text bridge, clicks, tour spots) keep the same name

    // Rules can chain on panels ("when the intro panel closes, start the
    // tour"); the bridge's re-entrancy guard stops a rule that opens or
    // closes panels from recursing back through the same emit.
    const unsubscribeTextBridge = createTextEventBridge(text.store, emitRuntimeEvent)

    // Restarting a walkthrough must return the visitor to the start view — otherwise
    // a scene with no rule-driven visual change looks like the R key did nothing.
    restartRuntimeRef.current = () => {
      if (dataRef.current.runtimeMode !== 'play') return
      playRun.restart()
      playMovement.cancel()
      applyPoseRef.current(entrancePoseRef.current())
    }

    exitRoomRef.current = () => {}

    // Camera actions shared by the floating view controls and the F / H shortcuts.
    // Orbit mode only: walk mode has no pivot to snap, zoom toward or frame around.
    const isOrbiting = () => dataRef.current.cameraMode === 'orbit'
    viewActionsRef.current = {
      setViewPreset: (preset) => {
        if (!isOrbiting()) return
        const direction = VIEW_PRESET_DIRECTIONS[preset]
        let orientation = { yaw: yawRef.current, pitch: pitchRef.current }
        // Work out the end view instantly, then glide there from the current one.
        cameraGlide.start(() => {
          orientation = preset === 'angled'
            ? applyViewOrientation(camera, controls, direction, new THREE.Vector3(0, 1, 0))
            : snapCameraTo(camera, controls, direction)
          // Top looks down on the whole room, north up like the room map; Front and Side fit the
          // room's face, centred in the view (the floor grid for an empty room)
          const loaded = new THREE.Box3().setFromObject(environmentGroup)
          const room = loaded.isEmpty() ? new THREE.Box3().setFromObject(grid) : loaded
          if (preset === 'top') frameFloorPlan(camera, controls, room)
          else if (preset === 'front' || preset === 'side') frameFaceView(camera, controls, room, direction)
        })
        yawRef.current = orientation.yaw
        pitchRef.current = orientation.pitch
        setFaceLabel(preset === 'angled' ? null : faceLabelFor(direction))
        // Every view is perspective, face views included (same rule as the OctaOrb).
        if (dataRef.current.orthographic) dataRef.current.onOrthographicChange?.(false)
        requestRender()
      },
      zoomBy: (factor) => {
        if (!isOrbiting()) return
        cameraGlide.cancel()
        dollyBy(camera, controls, factor)
        requestRender()
      },
      focusSelected: () => {
        if (!isOrbiting()) return
        cameraGlide.cancel()
        const { selectedId } = dataRef.current
        const mesh = selectedId ? objectsGroup.getObjectByName(selectedId) : undefined
        if (mesh && frameObject(camera, controls, mesh)) requestRender()
      },
      frameAll: () => {
        if (!isOrbiting()) return
        cameraGlide.cancel()
        const box = new THREE.Box3().setFromObject(environmentGroup).union(new THREE.Box3().setFromObject(objectsGroup))
        // An empty environment with no objects still has the floor grid to frame.
        if (box.isEmpty()) box.setFromObject(grid)
        if (frameBox(camera, controls, box)) requestRender()
      },
    }

    // an exhibit (a model from the Exhibits tab, a pack or an import), by its node in objectsGroup
    const isExhibitThing = (node: THREE.Object3D) => {
      const item = dataRef.current.objects.find((object) => object.id === node.name)
      return !!item && isExhibitAsset(item.assetId)
    }

    // Play-mode gliding (Tap to go, Tour spots). Arriving at an exhibit's tour spot counts
    // as clicking it, so its click rules (e.g. its info panel) run.
    const playMovement = createPlayMovement({
      scene, camera, mount, objectsGroup, environmentGroup,
      yaw: yawRef, pitch: pitchRef, eyeHeight: walkHeightRef,
      getStartCamera: () => entrancePoseRef.current(),
      getFloorY: () => grid.position.y,
      isExhibit: (object) => isExhibitThing(object),
    })
    cancelGlideRef.current = playMovement.cancel
    resumeTourRef.current = playMovement.resumeAfterRoomLoad
    // PLACEMENT (placementController.ts): placing from the catalogue, the green and red floor,
    // keeping doors clear, and which things Play lets visitors walk through
    const placement = createPlacementController({
      scene,
      objectsGroup,
      environmentGroup,
      canvas: renderer.domElement,
      floorPlane,
      getFloorLayout: () => floor.layout,
      getFloorY: () => grid.position.y,
      getCeilingY: () => roomTop,
      getCamera: () => activeCameraRef.current,
      getState: () => dataRef.current,
      getLoadedRoom: () => loadedRoomRef.current,
      isDragging: () => interactionController?.isDragging() ?? false,
      showNotice: (text) => showDoorNoticeRef.current(text),
      requestRender,
      resync: () => { synced = null },
    })
    checkPlacementRef.current = placement.checkPlacement
    // Look closer: its own copy, turned and sized as in the room (the copy shares the model)
    inspectCopyRef.current = (objectId) => {
      const node = objectsGroup.getObjectByName(objectId)
      if (!node) return null
      const copy = node.clone(true)
      // shown, and on the normal layer (Tour spots hides the exhibits it isn't at on another one)
      copy.traverse((part) => {
        part.visible = true
        part.layers.set(0)
      })
      return copy
    }
    wayOutOfDoorwaysRef.current = placement.wayOutOfDoorways
    blockersOfNewDoorRef.current = placement.blockersOfNewDoor
    // Play: the room's walls, the exhibits and the things are solid (collision.ts), except a thing
    // left in front of a door, which visitors can walk through
    const collision = createCollision({ environmentGroup, objectsGroup, isPassable: placement.isPassable })
    // Tour spots: the exhibit being visited is spotlit, and the other exhibits and anything in
    // its way hide (exhibitSpotlight.ts)
    const spotlight = createExhibitSpotlight({
      scene, objectsGroup, dimRoom: roomLighting.setLevel, isExhibit: isExhibitThing,
      inTheWayOf: playMovement.inTheWayOf,
    })
    playActionsRef.current = {
      goToSpot: (objectId) => {
        if (dataRef.current.runtimeMode !== 'play') return
        // off to a new exhibit: the cards of the ones before close, so only the new one's card
        // shows (it opens on arrival, below)
        const objects = dataRef.current.objects as readonly SceneObject[]
        for (const panel of text.store.getSnapshot().panels) {
          if (panelOwner(objects, panel.attachmentId)?.id !== objectId) text.close({ panelId: panel.id })
        }
        playMovement.goToSpot(objectId, () => emitRuntimeEvent({ kind: 'click', objectId }))
      },
      spotScreenPoint: playMovement.spotScreenPoint,
      doorScreenPoint: () => null, // set once the doors exist (below)
      prepareSpots: playMovement.prepare,
      glideToTryIt: () => false, // set once the doors are ready, below
      focusHotspot: (objectId) => {
        hotspots.focus(objectId)
        requestRender()
      },
      clickObject: (objectId) => {
        if (text.store.getSnapshot().modalOpen) return
        emitRuntimeEvent({ kind: 'click', objectId })
      },
    }
    // Walk with a mouse: take the mouse for looking around (the crosshair), as a click on the
    // view does (interactionController). The browser allows it only straight after a click or
    // key press; refused, the visitor clicks the view as before.
    const lookAround = () => {
      const element = renderer.domElement
      if (document.pointerLockElement === element || !window.matchMedia('(pointer: fine)').matches) return
      try {
        const asked = element.requestPointerLock() as unknown
        if (asked instanceof Promise) asked.catch(() => {})
      } catch {
        // refused: a click on the view takes the mouse instead
      }
    }
    lookAroundRef.current = lookAround
    closeCardsRef.current = () => {
      text.closeAll()
      requestRender()
    }
    // Tour spots started from Walk or Tap to go begins at what the visitor is dealing with
    spotInViewRef.current = (objectIds) => {
      const objects = dataRef.current.objects as readonly SceneObject[]
      // a card that's open, on one of them
      for (const panel of text.store.getSnapshot().panels) {
        const owner = panelOwner(objects, panel.attachmentId)
        if (owner && objectIds.includes(owner.id)) return owner.id
      }
      // else the one nearest the middle of the view (within SPOT_VIEW_ANGLE), else the nearest
      const forward = camera.getWorldDirection(new THREE.Vector3())
      let inView: { id: string; angle: number } | null = null
      let nearest: { id: string; distance: number } | null = null
      for (const id of objectIds) {
        const node = objectsGroup.getObjectByName(id)
        if (!node) continue
        const box = new THREE.Box3().setFromObject(node)
        if (box.isEmpty()) continue
        const toward = box.getCenter(new THREE.Vector3()).sub(camera.position)
        const distance = toward.length()
        const angle = toward.normalize().angleTo(forward)
        if (angle < SPOT_VIEW_ANGLE && (!inView || angle < inView.angle)) inView = { id, angle }
        if (!nearest || distance < nearest.distance) nearest = { id, distance }
      }
      return inView?.id ?? nearest?.id ?? null
    }
    cardViewRef.current = {
      boxFor: (attachmentId) => {
        if (dataRef.current.runtimeMode !== 'play') return null
        const owner = panelOwner(dataRef.current.objects as readonly SceneObject[], attachmentId)
        const box = owner ? playMovement.objectScreenBox(owner.id) : null
        if (!box) return null
        const frame = mount.getBoundingClientRect()
        return { left: box.left + frame.left, right: box.right + frame.left, top: box.top + frame.top, bottom: box.bottom + frame.top }
      },
      hasThing: (attachmentId) =>
        dataRef.current.runtimeMode === 'play' && !!panelOwner(dataRef.current.objects as readonly SceneObject[], attachmentId),
      lookCloser: (attachmentId) => {
        const owner = panelOwner(dataRef.current.objects as readonly SceneObject[], attachmentId)
        if (!owner || dataRef.current.runtimeMode !== 'play') return
        // shown close up on its own, in every way of moving (onLookCloser, RuntimeView's InspectView);
        // the visitor stays where they are
        dataRef.current.onLookCloser?.(owner.id)
      },
      // the last card closed in Walk: back to looking around with the crosshair
      resumeLook: () => {
        const data = dataRef.current
        if (data.runtimeMode !== 'play' || data.playMove !== 'walk' || data.startAt) return
        if (text.store.getSnapshot().panels.length > 0) return // another card is still open
        lookAround()
      },
    }

    let interactionController: ReturnType<typeof createViewportInteractionController>
    const syncGizmoFrame = () => {
      const selected = dataRef.current.objects.find((object) => object.id === dataRef.current.selectedId) ?? null
      syncGizmo({
        gizmoGroup,
        camera,
        controlsTarget: controls.target,
        isOrtho: dataRef.current.cameraMode === 'orbit' && dataRef.current.orthographic,
        axisArrows,
        scaleHandles,
        rotateHandles,
        originHandle,
        uniformScaleHandle,
        selected,
        selectedMesh: selected ? objectsGroup.getObjectByName(selected.id) : undefined,
        mode: dataRef.current.gizmoMode,
        scaleSpace: dataRef.current.scaleSpace,
        rotateSpace: dataRef.current.rotateSpace,
        isDragging: interactionController.isDragging(),
      })
    }

    interactionController = createViewportInteractionController({
      element: renderer.domElement,
      camera,
      controls,
      raycaster,
      pointer,
      activeCamera: activeCameraRef,
      overlays,
      objectsGroup,
      gizmoGroup,
      axisArrows,
      scaleHandles,
      rotateHandles,
      originHandle,
      uniformScaleHandle,
      yaw: yawRef,
      pitch: pitchRef,
      interactive,
      callbacks: {
        getData: () => ({
          objects: dataRef.current.objects,
          selectedId: dataRef.current.selectedId,
          gizmoMode: dataRef.current.gizmoMode,
          scaleSpace: dataRef.current.scaleSpace,
          rotateSpace: dataRef.current.rotateSpace,
          snap: dataRef.current.snap,
          gridOrigin: [floor.layout.centerX, floor.layout.centerZ],
          cameraMode: dataRef.current.cameraMode,
          showOctaOrb: dataRef.current.showOctaOrb,
          showAxisIndicator: dataRef.current.showAxisIndicator,
          compactOverlays: dataRef.current.compactOverlays,
          overlayInsetTop: dataRef.current.overlayInsetTop,
          unpickableAssetIds: unpickableAssetIdsRef.current,
          runtimeActive: dataRef.current.runtimeMode === 'play',
          // one-way boolean per the modal-input-boundary decision: text
          // reports, this controller decides what the modal means for input
          modalOpen: text.store.getSnapshot().modalOpen,
          panelOpen: text.store.getSnapshot().panels.length > 0,
          // Walk and Tap to go open a thing's card (and its other clicks) only from its hotspot dot
          clickByDotOnly: dataRef.current.runtimeMode === 'play' && !dataRef.current.startAt
            && (dataRef.current.playMove === 'walk' || dataRef.current.playMove === 'tap'),
          // Try it plays as Tour spots (no walking), but its visitor can still drag to look,
          // which Tour spots turns off; 'tap' gives the controller drag-to-look and nothing else
          playMove: dataRef.current.startAt ? 'tap' : dataRef.current.playMove ?? null,
          // placing from the catalogue: a click places it, so it doesn't select or drag anything
          placing: !!dataRef.current.placing,
        }),
        pickHotspot: (ray) => {
          const hit = hotspots.pick(ray)
          if (!hit) return null
          // the depth test hides a dot behind a wall; the click must not reach it either
          const wall = ray.intersectObject(environmentGroup, true)[0]
          return wall && wall.distance < hit.distance ? null : hit
        },
        select: (id, additive) => dataRef.current.onSelect(id, additive),
        // a move, resize or turn that leaves the thing in front of a door or off the floor is
        // refused: it goes back where it was, and the notice says why
        commitMove: (id, position) => { if (!placement.refuse(id)) dataRef.current.onMove(id, position) },
        // a thing being moved stops at a boundary (in front of a door, off the floor) like a wall
        constrainMove: (id, from, to) => placement.constrainMove(id, from, to),
        commitScale: (id, scale) => { if (!placement.refuse(id)) dataRef.current.onScale?.(id, scale) },
        commitRotate: (id, rotation, position) => { if (!placement.refuse(id)) dataRef.current.onRotate?.(id, rotation, position) },
        applyStartPose: () => applyPoseRef.current(entrancePoseRef.current()),
        applyOrientation: (direction, up) => {
          cameraGlide.cancel()
          const orientation = applyViewOrientation(camera, controls, direction, up)
          yawRef.current = orientation.yaw
          pitchRef.current = orientation.pitch
          setFaceLabel(faceLabelFor(direction))
        },
        snapTo: (direction) => {
          cameraGlide.cancel()
          const orientation = snapCameraTo(camera, controls, direction)
          yawRef.current = orientation.yaw
          pitchRef.current = orientation.pitch
          setFaceLabel(faceLabelFor(direction))
        },
        setOrthographic: (value) => dataRef.current.onOrthographicChange?.(value),
        focusSelected: () => viewActionsRef.current.focusSelected(),
        frameAll: () => viewActionsRef.current.frameAll(),
        showOctaOrbTooltip: overlays.showOctaOrbTooltip,
        hideOctaOrbTooltip: overlays.hideOctaOrbTooltip,
        // Always supplied so a mode flip needs no listener rebinding; the
        // controller checks runtimeActive above before doing any picking for it.
        onRuntimeEvent: emitRuntimeEvent,
        tapFloor: playMovement.tapFloor,
      },
    })

    const observer = new ResizeObserver(resize)
    observer.observe(mount)
    // Pointer and key input can change the scene without moving the camera
    // (gizmo hover colours, drag previews, OctaOrb highlights), so any input wakes
    // one draw. Camera motion needs no listener — the scheduler detects it.
    const inputEvents = ['pointerdown', 'pointermove', 'pointerup', 'pointerleave', 'wheel'] as const
    inputEvents.forEach((type) => renderer.domElement.addEventListener(type, requestRender))
    window.addEventListener('keydown', requestRender)
    window.addEventListener('keyup', requestRender)
    // Walk-mode look and movement remain available in runtime mode. The
    // interaction controller gates editor selection and transforms with
    // `interactive` and owns all pointer/keyboard listener cleanup.

    // Browsers keep the AudioContext suspended until a user gesture. This
    // listens independently of the interaction controller's own pointerdown/
    // keydown handling, so it fires in both edit and play mode and needs no
    // change to that controller's picking logic.
    const onGestureUnlock = () => { void audio.unlock() }

    // MARKERS and PICKING for the teacher's tools (onPick / markers props). A press that
    // moves less than a few pixels before release is a click; anything more was an orbit drag.
    const markers = createSceneMarkers(scene)
    markersRef.current = markers
    // DOORS stand in the room's doorways; doorController.ts places them, picks Play's entrance
    // pose and handles clicks on them.
    const doorController = createDoorController({
      scene,
      environmentGroup,
      objectsGroup,
      canvas: renderer.domElement,
      getCamera: () => activeCameraRef.current,
      getEmptyRoomBox: () => floorLayoutBox(floor.layout),
      getGridLines: () => ({ x: floor.layout.centerX, z: floor.layout.centerZ, cell: FLOOR_CELL }),
      getLoadedRoom: () => loadedRoomRef.current,
      getState: () => dataRef.current,
      playMovement,
      showNotice: (text) => showDoorNoticeRef.current(text),
      requestRender: () => requestRenderRef.current(),
    })
    refreshDoorsRef.current = doorController.refresh
    placement.useDoors(doorController) // where each door's clear space is
    // Try it opens on the editor's view; otherwise the door or the middle of the room, as before
    entrancePoseRef.current = () => dataRef.current.startPose ?? doorController.entrancePose()
    // Try it from the editor: glide to a front view that fits the things in the middle, with walls in the way cut away (tryItView.ts)
    playActionsRef.current.glideToTryIt = (objectIds) => {
      const things = objectIds.map((id) => objectsGroup.getObjectByName(id)).filter((node): node is THREE.Object3D => node !== undefined)
      const pose = frontViewOf(things, camera)
      if (!isOrbiting() || !pose) return false
      objectsGroup.children.forEach((child) => { if (!objectIds.includes(child.name)) child.visible = false }) // the others go, as they will in Try it
      cutAwayInFront(scene.children.filter((child) => child !== objectsGroup), things, pose, grid.position.y) // the room and its doors, never the things
      cameraGlide.start(() => { applyCameraPose(camera, controls, pose) })
      requestRender()
      return true
    }
    // Tour spots: a door out of view gets its label pinned to the screen's edge (RuntimeView)
    playActionsRef.current.doorScreenPoint = (sceneId) => {
      const point = doorController.labelPoint(sceneId)
      if (!point) return null
      camera.updateMatrixWorld()
      const local = point.clone().applyMatrix4(camera.matrixWorldInverse)
      const turn = Math.atan2(local.x, -local.z)
      const toPixels = (ndc: THREE.Vector3) => ({ x: ((ndc.x + 1) / 2) * mount.clientWidth, y: ((1 - ndc.y) / 2) * mount.clientHeight })
      const onScreen = (at: THREE.Vector3) => {
        if (at.clone().applyMatrix4(camera.matrixWorldInverse).z >= -0.1) return null
        const ndc = at.clone().project(camera)
        return Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1 ? ndc : null
      }
      const label = onScreen(point)
      // the label is off screen (above the view, say) but some of the door can be seen: pin the
      // label over that part, not to an edge, or it looks like another door
      const door = label ? null : doorController.doorOnScreen(sceneId, camera)
      const doorTop = door ? toPixels(new THREE.Vector3(door.x, door.top, 0)) : null
      // flat on the floor: the way to the door, and the way the visitor faces
      const toDoor = new THREE.Vector3(point.x - camera.position.x, 0, point.z - camera.position.z)
      const distance = toDoor.length()
      const ahead = camera.getWorldDirection(new THREE.Vector3()).setY(0)
      const halfWidth = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect)
      const facing = distance > 1e-3 && ahead.lengthSq() > 1e-6 && ahead.angleTo(toDoor) < halfWidth
      return { ...toPixels(point.clone().project(camera)), turn, inView: !!label, doorTop, distance, facing }
    }
    let pressAt: { x: number; y: number } | null = null
    const onPickDown = (event: PointerEvent) => { pressAt = event.button === 0 ? { x: event.clientX, y: event.clientY } : null }
    const onPickUp = (event: PointerEvent) => {
      const { onPick: handler, onDoor } = dataRef.current
      const start = pressAt
      pressAt = null
      if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return
      if (placement.handleClick(event)) return // placing from the catalogue: this click places it
      if (!handler && !onDoor) return
      const rect = renderer.domElement.getBoundingClientRect()
      // while Walk holds the mouse for looking, a click is wherever the crosshair (the middle) is
      const ndc = document.pointerLockElement === renderer.domElement
        ? new THREE.Vector2(0, 0)
        : new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
      const picker = new THREE.Raycaster()
      picker.setFromCamera(ndc, activeCameraRef.current)
      // a door (or its label) goes to its room (doorController.handleClick); not while a card is
      // open in Walk or Tap to go, where the visitor holds still until it's closed
      const data = dataRef.current
      const cardHolds = data.runtimeMode === 'play' && data.playMove !== 'tour' && text.store.getSnapshot().panels.length > 0
      if (onDoor && !cardHolds && doorController.handleClick(picker, camera.position, onDoor)) return
      if (!handler) return
      // the nearest hit that belongs to an authored object (meshes are nested under one named by its id)
      const ids = new Set(dataRef.current.objects.map((object) => object.id))
      let objectId: string | null = null
      for (const hit of picker.intersectObjects(objectsGroup.children, true)) {
        let node: THREE.Object3D | null = hit.object
        while (node && !ids.has(node.name)) node = node.parent
        if (node) { objectId = node.name; break }
      }
      const point = picker.ray.intersectPlane(floorPlane, new THREE.Vector3())
      // markers draw over everything, so a pin in front of a thing still counts as a pick
      const spotId = markers.pickSpot(picker, { x: event.clientX - rect.left, y: event.clientY - rect.top, width: rect.width, height: rect.height })
      handler({ objectId, floorPoint: point ? [point.x, 0, point.z] : null, spotId })
    }
    renderer.domElement.addEventListener('pointerdown', onPickDown)
    renderer.domElement.addEventListener('pointerup', onPickUp)
    // HOVER over a door lights it up and makes the pointer a hand (doorController.ts)
    renderer.domElement.addEventListener('pointermove', doorController.pointerMoved)
    // TAP TO GO PREVIEW: a mouse over the floor shows where a tap would go (playMovement.hoverFloor).
    // Not for touch (no hover), nor while a card holds the visitor still, nor over a door (a click
    // there goes through it)
    const onTapPreviewMove = (event: PointerEvent) => {
      const data = dataRef.current
      const tapping = data.runtimeMode === 'play' && data.playMove === 'tap' && !data.startAt && event.pointerType !== 'touch'
      const cardHolds = text.store.getSnapshot().panels.length > 0
      if (!tapping || cardHolds || event.buttons !== 0) {
        playMovement.hoverFloor(null)
        return
      }
      const rect = renderer.domElement.getBoundingClientRect()
      const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
      const picker = new THREE.Raycaster()
      picker.setFromCamera(ndc, activeCameraRef.current)
      playMovement.hoverFloor(renderer.domElement.style.cursor === 'pointer' ? null : picker.ray)
      requestRender()
    }
    const onTapPreviewLeave = () => { playMovement.hoverFloor(null); requestRender() }
    renderer.domElement.addEventListener('pointermove', onTapPreviewMove)
    renderer.domElement.addEventListener('pointerleave', onTapPreviewLeave)
    renderer.domElement.addEventListener('pointerleave', doorController.pointerLeft)
    renderer.domElement.addEventListener('pointerdown', onGestureUnlock)
    window.addEventListener('keydown', onGestureUnlock)
    // A hidden tab freezes its audio; showing it again carries on from the same spot.
    const onVisibilityChange = () => { void audio.setHidden(document.hidden) }
    document.addEventListener('visibilitychange', onVisibilityChange)

    // Update the FPS display twice per second.
    let statsFrames = 0
    let statsWindowStart = performance.now()
    let statsWasOn = false
    const sampleStats = (now: number) => {
      // Read straight after the main scene draw — overlays.render() issues more
      // renderer.render() calls, and each one resets renderer.info.
      const { calls, triangles } = renderer.info.render
      statsFrames += 1
      const elapsed = now - statsWindowStart
      if (elapsed < 500) return
      let meshes = 0
      objectsGroup.traverseVisible((child) => { if ((child as THREE.Mesh).isMesh) meshes += 1 })
      setStats({
        fps: (statsFrames * 1000) / elapsed,
        frameMs: elapsed / statsFrames,
        objects: dataRef.current.objects.length,
        meshes,
        drawCalls: calls,
        triangles,
      })
      statsFrames = 0
      statsWindowStart = now
    }

    let frame = 0
    let lastTime = performance.now()
    // Draws the scene and its overlay widgets at the current size: from the frame loop, and from
    // resize() straight after the canvas changes size, so the canvas is never shown blank.
    const drawNow = (now?: number) => {
      const width = mount.clientWidth
      const height = mount.clientHeight
      if (dataRef.current.cameraMode === 'orbit' && dataRef.current.orthographic) syncOrthoCamera(camera, orthoCamera, controls.target)
      renderer.setScissorTest(false)
      renderer.setViewport(0, 0, width, height)
      renderer.render(scene, activeCameraRef.current)
      if (now !== undefined && dataRef.current.showStats) sampleStats(now)
      if (dataRef.current.cameraMode === 'orbit') {
        overlays.render(renderer, {
          camera,
          target: controls.target,
          width,
          height,
          showOctaOrb: dataRef.current.showOctaOrb,
          showAxisIndicator: dataRef.current.showAxisIndicator,
          compact: dataRef.current.compactOverlays,
          insetTop: dataRef.current.overlayInsetTop,
        })
      }
    }
    const animate = () => {
      frame = requestAnimationFrame(animate)
      const now = performance.now()
      const delta = Math.min((now - lastTime) / 1000, 0.1)
      lastTime = now
      syncObjects()
      placement.update()
      
      // Try it: ready once the room and the things being tried have loaded (the room and things load at different times)
      const tried = dataRef.current.startAt
      if (tried && !tryItReadyRef.current && loadedRoomRef.current && tried.every((id) => localBoundsRef.current(id))) {
        tryItReadyRef.current = true
        const pose = dataRef.current.startPose
        const things = tried.map((id) => objectsGroup.getObjectByName(id)).filter((node): node is THREE.Object3D => node !== undefined)
        if (pose) cutAwayInFront(scene.children.filter((child) => child !== objectsGroup), things, pose, grid.position.y) // the same cut-away as the editor's
      }

      // ---- WHEN→DO tiers, play mode only ---------------------------------
      // Edit mode falls straight past this block, so authoring runs exactly the
      // frame loop it ran before this subsystem existed.
      const playing = dataRef.current.runtimeMode === 'play'
      // The floor grid only appears in edit mode
      grid.visible = !playing
      playRun.update(playing) // start, room change or stop, decided in playRun.ts

      // Rebuilt whenever the authored zones actually change, in both edit and play
      // mode, so zone placement is visible while authoring, not only while running.
      const zoneSignature = JSON.stringify(dataRef.current.zones)
      if (zoneSignature !== zonesSignature) {
        zonesSignature = zoneSignature
        zoneTracker = createZoneTracker(dataRef.current.zones)
        zoneVisuals.rebuild(dataRef.current.zones)
        occupiedZoneIds.clear()
      }

      // the domes: only while editing, over their things (live while dragging), the selected one stronger
      zoneVisualsGroup.visible = !playing
      if (zoneVisuals.update(now, liveCentre, dataRef.current.selectedZoneId, grid.position.y, dataRef.current.focusZoneIds ?? [])) requestRender() // keeps drawing while a new dome pops in

      if (playing && playRun.isRunning()) {
        // Tier 1 spatial: the visitor's camera is the occupant, diffed against
        // live world transforms. Edge-triggered inside the tracker, so this
        // emits only on a transition.
        const viewer = activeCameraRef.current.getWorldPosition(new THREE.Vector3())
        for (const event of zoneTracker.tick([{ id: 'viewer', position: [viewer.x, viewer.y, viewer.z] }])) {
          if (event.kind === 'zoneEnter' && event.zoneId) occupiedZoneIds.add(event.zoneId)
          else if (event.kind === 'zoneExit' && event.zoneId) occupiedZoneIds.delete(event.zoneId)
          emitRuntimeEvent(event)
        }
        zoneVisuals.setOccupied(occupiedZoneIds)
        // Tier 3: one tick per frame, reusing the delta computed above.
        sequencer.tick(delta)
        // Text auto-close reads its injected clock here, not via timers.
        text.tick()
      } else if (occupiedZoneIds.size > 0) {
        // Not running (or just stopped) — nothing is "inside" anything.
        occupiedZoneIds.clear()
        zoneVisuals.setOccupied(occupiedZoneIds)
      }

      if (dataRef.current.cameraMode === 'walk') {
        // Walk with a hotspot card open stands still (WASD and the joystick) until it's closed:
        // the card is read where it was opened, and closing it goes back to walking
        const cardOpen = playing && dataRef.current.playMove === 'walk' && text.store.getSnapshot().panels.length > 0
        const joystick = cardOpen ? { x: 0, z: 0 } : joystickRef.current
        // Tap to go and Tour spots move only by tapping or the tour controls: WASD is off there
        const keysOff = cardOpen || (playing && (dataRef.current.playMove === 'tap' || dataRef.current.playMove === 'tour'))
        const pressedKeys = keysOff ? NO_KEYS : interactionController.pressedKeys
        const keys = getWalkDirection(pressedKeys)
        // walking by hand takes over from a glide in progress
        playMovement.update(delta, playing, joystick.x !== 0 || joystick.z !== 0 || keys.x !== 0 || keys.z !== 0)
        // the Tap to go preview goes when Tap to go does, or a card opens
        if (!playing || dataRef.current.playMove !== 'tap' || text.store.getSnapshot().panels.length > 0) playMovement.hoverFloor(null)
        updateWalkCamera(camera, pressedKeys, delta, yawRef.current, {
          groundLocked: dataRef.current.runtimeMode === 'play',
          eyeHeight: walkHeightRef.current,
          joystick: playing ? joystick : undefined,
        })
        // Walk and Tap to go can't pass through walls or things: walked into one, the visitor
        // slides along it. (Tour spots' stands are already clear; the editor's walk flies free.)
        if (playing && dataRef.current.playMove !== 'tour') collision.resolve(camera.position, grid.position.y)
        cameraGlide.cancel()
      } else if (!cameraGlide.update()) {
        controls.update()
      }
      wallFade.update(delta, dataRef.current.cameraMode === 'orbit' && !playing)
      // a door in a faded wall fades with it, so it doesn't stand alone in the way (editor only:
      // walls never fade in Play, so there fadeAt is 0)
      if (doorController.fadeDoors((point) => wallFade.fadeAt(point, camera.position))) requestRender()
      const tourFocus = playing && dataRef.current.playMove === 'tour' ? dataRef.current.tourFocusId ?? null : null
      if (roomLighting.update(lightRef.current)) requestRender()
      if (roomEnclosure.update(lightRef.current, skyRef.current ?? DEFAULT_SKY, activeCameraRef.current.position, wallsRef.current === 'full')) requestRender()
      if (spotlight.update(delta, tourFocus, camera.position)) requestRender()
      // a door may have slid under (or out from under) a still mouse
      doorController.cameraMoved()

      // Orthographic mode reuses the perspective camera's live position/rotation, only
      // swapping the projection — see syncOrthoCamera.
      const useOrtho = dataRef.current.cameraMode === 'orbit' && dataRef.current.orthographic
      if (useOrtho) syncOrthoCamera(camera, orthoCamera, controls.target)
      activeCameraRef.current = useOrtho ? orthoCamera : camera
      syncGizmoFrame()

      // Play mode always draws: action executors (e.g. changeColor) mutate the
      // scene asynchronously with no render hook, and a walkthrough is rarely idle.
      // The stats readout also forces drawing, or an idle editor would read ~0 FPS.
      const statsOn = dataRef.current.showStats
      if (statsOn !== statsWasOn) {
        statsWasOn = statsOn
        statsFrames = 0
        statsWindowStart = now
        if (!statsOn) setStats(null)
      }
      // signs follow their things and turn to the viewer
      inRoom.update(activeCameraRef.current)
      // hotspots: none over a thing whose card is showing
      const { objects: liveObjects, rules: liveRules } = dataRef.current
      if (playing && (hotspotsFor?.objects !== liveObjects || hotspotsFor.rules !== liveRules)) {
        hotspotsFor = { objects: liveObjects, rules: liveRules }
        hotspots.set(interactiveObjects(liveObjects, liveRules).map((object) => ({ id: object.id, hasSign: !!findCardOn(object) })))
      }
      const openCards = new Set<string>()
      if (playing) {
        for (const panel of text.store.getSnapshot().panels) {
          const owner = panelOwner(liveObjects, panel.attachmentId)
          if (owner) openCards.add(owner.id)
        }
      }
      // Tour spots shows each exhibit's spot number in place of its red dot (RuntimeView); Try it keeps its dots
      const touring = dataRef.current.playMove === 'tour' && !dataRef.current.startAt
      hotspots.update({ camera, viewportHeight: mount.clientHeight, time: now / 1000, active: playing && !touring, hidden: openCards })
      if (!playing && !statsOn && !scheduler.shouldRender(activeCameraRef.current, controls.target)) return
      syncGizmoFrame()
      drawNow(now)
    }
    resize()
    animate()

    return () => {
      cancelAnimationFrame(frame)
      stopCatalogWatch()
      // Unmounting is an exit from play mode: stop sequencing and dispose every
      // registered side effect, or a panel/audio element outlives its scene.
      playRun.stop()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      renderer.domElement.removeEventListener('pointerdown', onGestureUnlock)
      renderer.domElement.removeEventListener('pointerdown', onPickDown)
      renderer.domElement.removeEventListener('pointerup', onPickUp)
      renderer.domElement.removeEventListener('pointermove', doorController.pointerMoved)
      renderer.domElement.removeEventListener('pointermove', onTapPreviewMove)
      renderer.domElement.removeEventListener('pointerleave', onTapPreviewLeave)
      renderer.domElement.removeEventListener('pointerleave', doorController.pointerLeft)
      markers.dispose()
      markersRef.current = null
      doorController.dispose()
      refreshDoorsRef.current = () => {}
      entrancePoseRef.current = () => dataRef.current.startCamera
      cancelGlideRef.current = () => {}
      resumeTourRef.current = () => () => {}
      window.removeEventListener('keydown', onGestureUnlock)
      audioRef.current = null
      // The comment where the system is created says only unmount disposes it; closing the context
      // here is what makes that true (browsers cap how many contexts a page can keep open).
      audio.dispose()
      unsubscribeTextBridge()
      text.closeAll()
      restartRuntimeRef.current = () => {}
      requestRenderRef.current = () => {}
      inRoom.dispose()
      stopHotspotList()
      stopHotspotSwitches()
      hotspotListRef.current = () => []
      hotspots.dispose()
      wallFade.dispose()
      playActionsRef.current = { goToSpot: () => {}, spotScreenPoint: () => null, doorScreenPoint: () => null, prepareSpots: () => {}, focusHotspot: () => {}, clickObject: () => {}, glideToTryIt: () => false }
      cardViewRef.current = { boxFor: () => null, hasThing: () => false, lookCloser: () => {}, resumeLook: () => {} }
      lookAroundRef.current = () => {}
      localBoundsRef.current = () => null
      screenPointBelowRef.current = () => null
      checkPlacementRef.current = () => null
      inspectCopyRef.current = () => null
      spotInViewRef.current = () => null
      closeCardsRef.current = () => {}
      wayOutOfDoorwaysRef.current = () => [0, 0]
      blockersOfNewDoorRef.current = () => []
      placement.dispose()
      snapshotRef.current = () => null
      tryItReadyRef.current = false
      floorHeightRef.current = () => 0
      floorAcrossRef.current = () => Infinity
      playMovement.dispose()
      spotlight.dispose()
      roomLighting.dispose()
      roomEnclosure.dispose()
      observer.disconnect()
      inputEvents.forEach((type) => renderer.domElement.removeEventListener(type, requestRender))
      window.removeEventListener('keydown', requestRender)
      window.removeEventListener('keyup', requestRender)
      interactionController.dispose()
      controls.dispose()
      overlays.dispose()
      currentEnvDisposeRef.current?.()
      currentEnvDisposeRef.current = null
      disposeObjectResources(objectsGroup)
      zoneVisuals.dispose()
      gizmoSet.dispose()
      fitFloorRef.current = () => {}
      floor.dispose()
      renderer.dispose()
      mount.removeChild(renderer.domElement)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive])

  // First-person look belongs to Walk only: leaving it hands the mouse back.
  useEffect(() => {
    if (playMove !== 'walk' && document.pointerLockElement && mountRef.current?.contains(document.pointerLockElement)) document.exitPointerLock()
  }, [playMove])

  // the doors are redrawn when the rooms beside this one change (added, renamed, moved)
  const doorsKey = (doors ?? []).map((door) => `${door.side}:${door.sceneId}:${door.label}`).join('|')
  useEffect(() => {
    refreshDoorsRef.current()
  }, [doorsKey, interactive])

  // markers are redrawn only when their list changes; the setup effect above may have rebuilt
  // the layer (interactive flipped), so this also runs after it
  useEffect(() => {
    markersRef.current?.update(markers ?? [])
    requestRenderRef.current()
  }, [markers, interactive])

  // Any prop change (gizmo mode, overlays, orthographic, …) may alter what the
  // frame shows, so wake one draw after every React render. Cheap: it only sets a flag.
  useEffect(() => { requestRenderRef.current() })

// Orbit and walk mode use different camera controls.
// Disable OrbitControls when walk mode starts to prevent camera snapping.
// Entering walk seeds yaw/pitch from the camera's current direction. Leaving walk
// restores the orbit view saved on entry, so Orbit really returns to orbiting
// rather than staying at the walker's eye level.
  const previousModeRef = useRef<CameraMode | null>(null)
  useEffect(() => {
    const camera = cameraRef.current
    const controls = controlsRef.current
    if (!camera || !controls) return
    controls.enabled = cameraMode === 'orbit'
    const isFirstRun = previousModeRef.current === null
    const changed = previousModeRef.current !== cameraMode
    previousModeRef.current = cameraMode
    if (isFirstRun || !changed) return
    const forward = camera.getWorldDirection(new THREE.Vector3())
    if (cameraMode === 'walk') {
      orbitPoseRef.current = { position: camera.position.clone(), target: controls.target.clone(), up: camera.up.clone() }
      yawRef.current = Math.atan2(-forward.x, -forward.z)
      pitchRef.current = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(forward.y, -1, 1)), -1.4, 1.4)
      camera.rotation.order = 'YXZ'
      camera.rotation.set(pitchRef.current, yawRef.current, 0)
    } else {
      const saved = orbitPoseRef.current
      orbitPoseRef.current = null
      if (saved) {
        camera.up.copy(saved.up)
        camera.position.copy(saved.position)
        controls.target.copy(saved.target)
        camera.lookAt(saved.target)
        controls.update()
      } else {
        // No saved view (a pose was applied while walking): orbit around a point ahead.
        controls.target.copy(camera.position.clone().addScaledVector(forward, 6))
      }
    }
  }, [cameraMode])

  // Environment loading — a separate lifecycle from the renderer so switching scenes or
  // retrying a failed load never rebuilds the WebGL context.
  useEffect(() => {
    const holder = environmentGroupRef.current
    if (!holder) return
    // the room being left takes its doors with it
    loadedRoomRef.current = null
    refreshDoorsRef.current()
    const loadHandle = loadEnvironmentIntoGroup({
      group: holder,
      environmentId,
      currentDispose: currentEnvDisposeRef,
      onStatus: (status) => {
        setEnvStatus(status)
        if (status.state === 'error') dataRef.current.onRoomFailed?.(sceneId, status.message ?? 'The room could not load')
      },
      onReady: () => {
        styleRoomSurfaces(holder, surfacesRef.current) // before the wall cut, so the cut lands on the worn materials
        applyWallCut(holder, wallsRef.current)
        fitFloorRef.current()
        // the doors stand in this room's doorways, and a visitor who came through one starts there
        loadedRoomRef.current = { environmentId, sceneId }
        refreshDoorsRef.current()
        // start at the door; Tour spots then carries on to its spot (already set off, in a room
        // loaded before, so its exhibits were ready first)
        const carryOn = resumeTourRef.current()
        applyPoseRef.current(entrancePoseRef.current())
        carryOn()
        requestRenderRef.current()
        // the play session's 'environment' part for this room
        dataRef.current.onRoomReady?.(sceneId)
      },
    })
    return loadHandle.cancel
  }, [environmentId, sceneId, reloadToken])

  useEffect(() => {
    const holder = environmentGroupRef.current
    if (holder) applyWallCut(holder, walls)
  }, [walls])

  // A new wall/floor style just swaps materials on the loaded room; no reload.
  useEffect(() => {
    const holder = environmentGroupRef.current
    if (!holder) return
    styleRoomSurfaces(holder, surfaces)
    requestRenderRef.current()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surfaces?.walls, surfaces?.floor])

  useEffect(() => {
    onViewLabelChange?.(faceLabel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faceLabel])

  useEffect(() => {
    if (envStatus.state === 'ready') applyPoseRef.current(entrancePoseRef.current())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetToken])

  // The visitor's master volume and mute apply live, without restarting the run.
  useEffect(() => {
    if (audioRef.current) applyAudioMaster(audioRef.current, { volume: audioMasterVolume, muted: audioMasterMuted })
  }, [audioMasterVolume, audioMasterMuted])

  // Resolving the selected object's asset is what makes loading/ready/error
  // states observable — selection is the trigger the Stage 6 acceptance
  // criterion names explicitly. Every object's own status still feeds
  // unpickableAssetIdsRef below regardless of selection, since raycasting
  // must skip a loading/error object whether or not it's currently selected.
  useEffect(() => {
    const selected = objects.find((object) => object.id === selectedId)
    setSelectedAssetDescriptor(selected ? getAssetDescriptor(selected.id) : undefined)
    if (!selected) return
    const unsubscribe = subscribeAssetResolution(selected.id, setSelectedAssetDescriptor)
    void resolveAsset(selected)
    return unsubscribe
  }, [objects, selectedId])

  useEffect(() => {
    const unsubscribers = objects.map((object) =>
      subscribeAssetResolution(object.id, (descriptor) => {
        const set = unpickableAssetIdsRef.current
        if (descriptor.status === 'loading' || descriptor.status === 'error') set.add(object.id)
        else set.delete(object.id)
      }),
    )
    objects.forEach((object) => {
      const existing = getAssetDescriptor(object.id)
      if (!existing) void resolveAsset(object)
      else if (existing.status === 'loading' || existing.status === 'error') unpickableAssetIdsRef.current.add(object.id)
    })
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
  }, [objects])

  const retrySelectedAsset = () => {
    const selected = objects.find((object) => object.id === selectedId)
    if (selected) void retryAsset(selected)
  }

  const hint = showHint ? viewportHintText(cameraMode, interactive, gizmoMode) : null

  // The widgets only draw in orbit; stats sit under whichever of them are showing.
  const dims = overlayDims(compactOverlays)
  const orbShown = cameraMode === 'orbit' && showOctaOrb
  const axisShown = cameraMode === 'orbit' && showAxisIndicator
  const layout = { compact: compactOverlays, insetTop: overlayInsetTop, showOctaOrb: orbShown }
  const statsTop = overlayInsetTop
    + (orbShown ? dims.octaOrb + OVERLAY_GAP : 0)
    + (axisShown ? dims.axisIndicator + OVERLAY_GAP : 0)
  const backdropStyle = (widget: 'octaOrb' | 'axisIndicator') => {
    const size = widget === 'octaOrb' ? dims.octaOrb : dims.axisIndicator
    // every widget is right-aligned at OVERLAY_MARGIN, so only its top comes from the layout
    return { width: size, height: size, top: overlayBox(widget, layout, 0).top, right: OVERLAY_MARGIN }
  }

  return (
    <div className="viewport" ref={mountRef}>
      <ViewportOverlay status={envStatus} onRetry={() => setReloadToken((value) => value + 1)} />
      <ViewportHint text={hint} />
      {doorNotice && <div className="viewport-door-notice" role="status">{doorNotice}</div>}
      {/* Tap to go and Tour spots point with the cursor, so only walking aims from the centre */}
      {cameraMode === 'walk' && !interactive && (playMove === undefined || playMove === 'walk') && <ViewportCrosshair ring={playMove === 'walk'} />}
      {orbShown && <div className="octaorb-backdrop" style={backdropStyle('octaOrb')} />}
      {axisShown && <div className="axis-indicator-backdrop" style={backdropStyle('axisIndicator')} />}
      {showStats && stats && (
      <div className="viewport-stats" style={{ top: statsTop, right: OVERLAY_MARGIN }}>
        <span><b>{stats.fps.toFixed(0)}</b> FPS</span>  
        <span>FT: {stats.frameMs.toFixed(1)} ms</span> {/* frame time */}
        <span>Objects: <b>{stats.objects}</b></span>
        <span>Meshes: <b>{stats.meshes}</b></span>
        <span>Draw Calls: <b>{stats.drawCalls}</b></span>
        <span>Primitives: <b>{stats.triangles.toLocaleString()}</b></span>
      </div>
      )}
      <AssetStatusBadge descriptor={selectedAssetDescriptor} onRetry={retrySelectedAsset} />
      <TextPanelHost text={text} cardView={cardViewRef} />
    </div>
  )
})

export default Viewport