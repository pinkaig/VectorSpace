/**
 * @file       EditorPage.tsx
 * @project    Spatial Experience Builder
 * @author     Sherman Goh Wee Hao
 * @author     Goh Pin Kai
 * @brief      Coordinates the 3D editor interface, including scene management,
 *             object selection and transformations, asset importing,
 *             viewport controls, project saving, undo/redo operations,
 *             and switching between editor and simulation modes.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 */
/****************************************************************************************************/

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, Box, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, DoorOpen, GripHorizontal, House, User, Circle, Clock, Cylinder, LocateFixed, Lock, LockOpen, MoreHorizontal, Pencil, Music, Palette, Plus, Play, Redo2, RotateCwSquare, Search, Settings, SlidersHorizontal, Square, Undo2, X, type LucideIcon } from 'lucide-react'
import { ProjectData, SceneObject, environmentLibrary, type AssetKind, type CameraPose, type EnvironmentDefinition, type RoomCell, type RoomMusic, type RoomSurfaces, type LightMood, type RoomSky, type TourStopSetting, ZONE_SIZES, zoneSizeInfo, zoneSizeSteps, type ZoneDefinition, type ZoneSize } from '../project/model'
import { MUSIC_LEVEL, MUSIC_MOODS, MUSIC_PACKS, MUSIC_TRACKS, MUSIC_VOLUMES, NO_MUSIC, musicUrl, sameMusic as isSameMusic, type MusicMood } from '../content/roomMusic'
import { downloadProject, loadProjectWithSource, type ProjectLoadResult, type ProjectSharing } from '../project/serializer'
import { isTypingTarget } from '../viewport/viewportTypes' // Esc in a text box should not drop the selection
import { addToZone, findZoneWrapping, removeZone, renameZone, resizeZone, takeOutOfZone, wrapZone } from '@vectorspace/authoring-engine' // zones: wrap, add to, take out of, rename, resize, delete
import { footprintOf, keepZonesOverThings } from '../editor/zoneFootprint' // where a zone goes, and keeping it there
import { nextStepThing } from '../editor/stepTargets'
import { assetCatalog, assetsInCategory, catalogueCategories, countAssetUses, filterAssets, type CatalogueCategoryId } from '../content/assets'
import { DEFAULT_LIGHT_MOOD, DEFAULT_SKY, LIGHT_MOODS, ROOM_SKIES } from '../content/roomLighting'
import { DEFAULT_ROOM_SURFACES, ROOM_STYLE_CHOICES, ROOM_STYLE_OPTIONS, type RoomStyle } from '../content/roomSurfaces'
import { isUserAsset } from '../content/userAssets'
import { audioAssetCatalog, countAudioAssetUses, filterAudioAssets } from '../content/audioAssets'
import { isUserAudioAsset } from '../content/userAudio'
import { createEditorObject, reparentEditorObject, selectEditorScene, updateEditorTransform } from '../editor/editorOperations'
import { ObjectPanel, type Vec3 } from '../sections/objectPanel/objectPanel'
import { findCard, findVideo, saveObjectInfoCard, removeObjectCard, saveObjectVideo, removeObjectVideo, type CardInput } from '../editor/cardEditorOperations'
import { addLocalMediaFile, addLocalMediaLink, removeLocalMedia, useLocalMediaLibrary, type LocalMediaEntry } from '../content/localMediaLibrary'
import { useYouTubeTitles } from '../content/youtubeTitles'
import { buildThingsList, canNestUnder, canPlaceBeside, orderBeside, toggleObjectOwnLock, toggleZoneOwnLock, zoneChangeBlocked, zoneMoves, zoneNesting, zoneWrapping, type RowDropPlace, type ZoneLine } from '../editor/thingsList'
import { cellBeside, doorsFor, roomAt, roomCell, ROOM_SIDES, studentRoomEnv, type RoomSide } from '../editor/roomLayout'
import { tourSettings, tourStopsFor } from '../editor/tourStops'
import RuntimeView from '../../apps/runtime/src/RuntimeApplication'
import Viewport, { ViewportHandle, viewportHintText, type ViewportPick, type ViewPreset, type WallCut } from '../viewport/Viewport'
import ReferenceViewport from '../viewport/ReferenceViewport'
import { uiSound } from '../audio'
import { useEditorHistory } from '../editor/hooks/useEditorHistory'
import { useViewportSettings } from '../editor/hooks/useViewportSettings'
import { useAutosave } from '../editor/hooks/useAutosave'
import { useWheelScrollsSideways } from '../editor/hooks/useWheelScrollsSideways'
import { MissionBriefPanel } from '../sections/missionBrief/MissionBriefPanel'
import { exhibitsFrom } from '../mission/checkTodo'
import { KickoffTutorial, markTutorialSeen, tutorialSeen } from '../sections/tutorial/KickoffTutorial'
import { apiUrl } from '../api/client'
import { fetchSeenFlags, saveRoomsNewSeen, saveTutorialSeen } from '../api/tutorial'
import { markRoomsNewSeen, roomsNewSeen } from '../sections/tutorial/roomsNewBadge'
import { ReactionsTip } from '../sections/tutorial/ReactionsTip'
import { SpotlightTour, tourStops } from '../sections/tutorial/SpotlightTour'
import { ZonesTip, markZonesTipSeen, zonesTipSeen } from '../sections/tutorial/ZonesTip'
import { ZoneDomeIcon } from '../sections/zonePanel/ZoneDomeIcon' // the dome on the Zone button
import { ZonePanel } from '../sections/zonePanel/ZonePanel' // the selected zone's panel
import { ActionMessages, useActionMessages } from '../sections/actionMessages/ActionMessages' // the messages above the bottom bar
import { useUserAssets } from '../editor/hooks/useUserAssets'
import { usePackAssets } from '../editor/hooks/usePackAssets'
import { AssetGate } from '../content/AssetGate'
import { useUserAudio } from '../editor/hooks/useUserAudio'
import { useBlockStrayFileDrop } from '../editor/hooks/useBlockStrayFileDrop'
import { useSceneEditing } from '../editor/hooks/useSceneEditing'
import { useProjectFile } from '../editor/hooks/useProjectFile'
import { homePath, useSession } from '../session/session'
import { getProject, listSubmissions, setProjectStatus, submitProject, withdrawSubmission, type ShareWith } from '../api/projects'
import { SharePopup, type ShareStatus } from '../sections/share/SharePopup'
import { isRemoteProject } from '../project/remoteProject'
import { getProjectSyncStatus } from '../project/projectSync'
import { markersFor, moveSpot, objectOnSpot, spotAt, SPOT_REACH } from '../editor/teacherTools'
import { areaAround, blockedDoorwayMessage, clearedDoorwayMessage, stuckDoorwayMessage } from '../editor/placementRules'
import { VectorSpaceMark } from '../ui/vectorSpaceMark'
import { useStressTestKey } from '../debug/stressTest' // STRESS TEST — comment out with the call below


// which page the visitor is on is the router's job (src/App.tsx); this is only whether
// the editor or its simulation is showing
type ViewMode =
  | 'editor'
  | 'runtime'


/* Variables and data for "Tutorial" where we can give students a step-by-step for giving them instructions on how to use */

export type TutorialStep = 1|2|3|4
export type CurrentStep = 1|2|3|4|5

export const tutorialSteps: {step: TutorialStep; label:string}[] =[
  {step: 1, label:'Place things'},
  {step: 2, label:'Add info'},
  {step: 3, label:'Make it react'},
  {step: 4, label:'Play and share'}
]

/*
 * The four steps and the object panel's tabs are one value (Weian Ching):
 *   1 Place things  = the Position tab, and where the editor starts
 *   2 Add info      = the Info tab
 *   3 Make it react = the Reactions tab
 *   4 Play and share = Play (the step strip shows 4 while playing)
 * Every step can be opened at any time; a step turns green once it is done
 * (something placed, every exhibit has a fact card, at least one reaction).
 */
type EditStep = 1 | 2 | 3
/**End of Tutorial assisting code for the UI */


/** Catalogue assistance code */
// The category tabs, and which asset is in which, live in content/assets.ts.

// Catalogue card icon per asset kind; the tile colour cycles so neighbouring cards differ.
const catalogueIcons: Record<AssetKind, LucideIcon> = { model: Box, cube: Box, sphere: Circle, cylinder: Cylinder }
const catalogueTileColours = ['lilac', 'mint', 'peach', 'sky', 'rose']


const VIEW_PRESETS: { preset: ViewPreset; label: string }[] = [
  { preset: 'angled', label: 'Angled' },
  { preset: 'top', label: 'Top' },
  { preset: 'front', label: 'Front' },
  { preset: 'side', label: 'Side' },
]
// The viewport's snapped-face label for each preset; any other snap (LEFT, edges) lights none.
const FACE_LABEL_PRESET: Record<string, ViewPreset> = { TOP: 'top', FRONT: 'front', RIGHT: 'side' }
const WALL_CUT_LABEL: Record<WallCut, string> = { full: 'Full', half: 'Half', low: 'Low' }
const NEXT_WALL_CUT: Record<WallCut, WallCut> = { full: 'half', half: 'low', low: 'full' } 
// Gap between a floating control group and the stage edge.
const FLOAT_GAP = 16
// The viewport's right-edge widget column (OctaOrb, axis indicator, stats) starts below the
// View bar: FLOAT_GAP + the bar's 46px height + a little air.
const VIEW_BAR_CLEARANCE = 70

// Try it swings the editor camera in to the thing (the view buttons' glide, 0.6 s) before Play opens on that same view
const TRY_IT_GLIDE_MS = 650
// How far one tap of R or E turns the thing being placed: 45°
const PLACING_TURN_STEP = Math.PI / 4
// Holding R or E longer than this (ms) turns it smoothly instead, at this speed (radians a second: 90°)
const PLACING_HOLD_MS = 250
const PLACING_TURN_SPEED = Math.PI / 2

// start: the project to open, when the caller already has one (from the server); without it
// the page opens the draft saved in this browser
// preview: true when a teacher previews as a student (TeacherPreviewPage); nothing is saved
export default function EditorPage({ start, preview = false }: { start?: ProjectLoadResult; preview?: boolean } = {}) {
  // Read the saved draft once per mount, not once at import. This page unmounts when the
  // visitor leaves /editor, and coming back must start from the latest autosave; a
  // module-level read would hand back the first visit's data and autosave would then
  // write that over the newer draft.
  const [initialLoad] = useState(() => start ?? loadProjectWithSource())
  const initialProject = initialLoad.project
  // Bumped when an edit is rejected, to pull the viewport's preview meshes back
  // to ProjectData. See runCommand.
  const [syncToken, setSyncToken] = useState(0)
  const bumpSync = useCallback(() => setSyncToken((value) => value + 1), [])
  const viewportRef = useRef<ViewportHandle>(null) // moved up: the zone fix-up below measures things through it
  // the short messages above the bottom bar: every edit, undo and redo says what it did
  const actionMessages = useActionMessages()
  // every edit keeps wrapping zones over their things, in the same undo step
  const { project, timelineRef, commit, runCommand, resetTimeline, undo, redo, endReactionStep } = useEditorHistory(initialProject, bumpSync, (next) => keepZonesOverThings(next, (id) => viewportRef.current?.localBoundsOf(id) ?? null), (text, kind) => {
    if (kind === 'reactionPick') return // a reaction saves on every pick; Done says it once instead
    actionMessages.push(text, kind)
  })
  const { getToken, role } = useSession()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // every thing picked for wrapping in a zone (Shift-click or tick boxes); selectedId is the one the panel shows
  const [pickedIds, setPickedIds] = useState<string[]>([])
  // the zone picked in Things in this room; never at the same time as a thing
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null)
  // the step being worked on, shared by the top bar and the object panel's tabs (see EditStep)
  const [step, setStep] = useState<EditStep>(1)
  // a short line telling the student where a step took them ("Add info to Pedestal")
  const [stepNotice, setStepNotice] = useState<string | null>(null)

  // a plain click: just this thing, or nothing
  const selectOnly = (id: string | null) => {
    setPickedIds(id ? [id] : []) // a plain click starts a fresh pick
    setSelectedZoneId(null)
    setSelectedId(id)
  }
  // Shift-click or a tick box: add a thing to the picks, or take it out again; the panel shows the last one added
  const togglePick = (id: string) => {
    if (pickedIds.includes(id)) {
      const rest = pickedIds.filter((item) => item !== id)
      setPickedIds(rest)
      if (selectedId === id) setSelectedId(rest[rest.length - 1] ?? null) // the panel moves to another pick
      // the selected zone no longer has all its things picked, so it lets go too
      if ((scene.zones ?? []).find((zone) => zone.id === selectedZoneId)?.objectIds?.includes(id)) setSelectedZoneId(null)
      return
    }
    setPickedIds([...pickedIds, id])
    setSelectedZoneId(null)
    setSelectedId(id)
  }
  // A zone's tick box picks every thing in it, or lets them all go; the panel stays where it is.
  // A zone counts as picked when all its things are (pickedZoneIds), so ticking them one by one picks it too.
  const togglePickZone = (id: string) => {
    const things = (scene.zones ?? []).find((zone) => zone.id === id)?.objectIds ?? []
    if (things.length === 0) return // a free zone holds no things to pick
    if (pickedZoneIds.includes(id)) {
      const rest = pickedIds.filter((item) => !things.includes(item))
      setPickedIds(rest)
      if (selectedId !== null && things.includes(selectedId)) setSelectedId(rest[rest.length - 1] ?? null) // the panel moves to another pick
      if (selectedZoneId === id) setSelectedZoneId(null)
      return
    }
    setPickedIds([...new Set([...pickedIds, ...things])])
  }
  // a zone row: the zone is selected instead of any thing, and its things are picked, so Shift-click adds to them.
  // `things`: for a zone made this click, which isn't in `scene` yet
  const selectZone = (id: string, things?: readonly string[]) => {
    selectOnly(null)
    setSelectedZoneId(id)
    setPickedIds([...((scene.zones ?? []).find((zone) => zone.id === id)?.objectIds ?? things ?? [])])
  }
  // a thing selected some other way (a step, a card task, a new thing) starts a fresh pick and drops a selected zone;
  // nothing selected lets the picks go, unless a zone was just selected (its things are its picks)
  useEffect(() => {
    if (selectedId === null) { if (!selectedZoneId) setPickedIds([]) }
    else setPickedIds((ids) => (ids.includes(selectedId) ? ids : [selectedId]))
    if (selectedId !== null) setSelectedZoneId(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]) // only a change of thing; selectedZoneId is read as it is in that render

  const showToast = actionMessages.push // one-off notes join the messages above the bottom bar

  // where the "pick something first" bubble floats (just above the Zone button), or null when hidden
  const [zoneHintAt, setZoneHintAt] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!zoneHintAt) return
    const timer = window.setTimeout(() => setZoneHintAt(null), 3500) // fades on its own, like the toast
    return () => window.clearTimeout(timer)
  }, [zoneHintAt])

  // the object panel's Snap switch: the viewport's drags land on the floor grid, in 15° turns
  // and 0.25 size steps while it is on (viewport/editing/snapping.ts)
  const [snapOn, setSnapOn] = useState(false)
  const {
    gizmoMode, setGizmoMode,
    scaleSpace, setScaleSpace,
    rotateSpace, setRotateSpace,
    cameraMode, setCameraMode,
    layoutMode, setLayoutMode,
    singleViewOrthographic, setSingleViewOrthographic,
    showOctaOrb, setShowOctaOrb,
    showAxisIndicator, setShowAxisIndicator,
    showStats, setShowStats,
    resetToken,
  } = useViewportSettings()
  // Selecting something starts on Move (the arrows show at once); a tool picked in the object
  // panel carries over to the next selection. Nothing selected goes back to plain Select,
  // the only mode where clicking empty space deselects.
  const hasSelection = selectedId !== null
  useEffect(() => {
    setGizmoMode((mode) => (hasSelection ? (mode === 'select' ? 'move' : mode) : 'select'))
  }, [hasSelection])
  // the handles belong to Position: Info and Reactions hide them and keep the tool for coming back
  const shownGizmo = step === 1 ? gizmoMode : 'select'
  const { savedAt, setSavedAt, persistenceState, setPersistenceState, syncStatus, syncStatusLabel, save } = useAutosave(project, initialLoad.source, !preview)
  const [viewMode, setViewMode] = useState<ViewMode>('editor')
  const [assetQuery, setAssetQuery] = useState('')
  const [LeftTabs, SetLeftTab] = useState<'scenes' | 'assets' | 'interactions'>('scenes') //for tabs on left column
  const [expandedSceneIds, setExpandedSceneIds] = useState<Set<string>>(() => new Set([initialProject.activeSceneId]))
  const { packAssets, packNotice, reloadPacks } = usePackAssets(getToken, bumpSync)
  const { visibleAssets, assetNotice, setAssetNotice, importModelFiles, keepOriginalModel, deleteUserAsset } = useUserAssets(project, bumpSync, packAssets)
  const { audioCatalogToken, audioNotice, setAudioNotice, importAudioFiles, deleteUserAudio } = useUserAudio(project)
  const [isDraggingAsset, setIsDraggingAsset] = useState(false)
  const assetDragDepthRef = useRef(0)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const modelFileInputRef = useRef<HTMLInputElement>(null)
  const audioFileInputRef = useRef<HTMLInputElement>(null)
  const [walls, setWalls] = useState<WallCut>('full')
  // the bottom-left "Things in this room" list starts folded so it does not cover the room
  const [thingsOpen, setThingsOpen] = useState(false)
  // zones folded shut in that list (only how it looks, so not saved)
  const [collapsedZoneIds, setCollapsedZoneIds] = useState<ReadonlySet<string>>(new Set())
  // dragging rows: the row being dragged, and where it would land. 'inside' (the middle of a row,
  // outlined) nests it in that thing; 'before'/'after' (a row's top or bottom edge, a line) puts
  // it between rows, beside that thing, which is how a child is dragged back out
  const [draggedId, setDraggedId] = useState<string | null>(null)
  // zoneId: the zone it ends up in (null = none). kind 'zone': dropped on a zone's row, to go into that zone
  const [dropTarget, setDropTarget] = useState<{ kind: 'object' | 'zone'; id: string; place: RowDropPlace; zoneId: string | null } | null>(null)
  const endRowDrag = () => { setDraggedId(null); setDropTarget(null) }
  // Snapped face reported by the viewport; null means a free (angled) view.
  const [viewLabel, setViewLabel] = useState<string | null>(null)
  const activeViewPreset: ViewPreset | null = viewLabel === null ? 'angled' : FACE_LABEL_PRESET[viewLabel] ?? null
  // The Advanced menu closes on any press outside its corner group, like a dropdown.
  // Only the menu closes: its settings stay as chosen.
  const [advancedMenuOpen, setAdvancedMenuOpen] = useState(false)
  // narrow-room camera menu (tablet/phone CSS): open state, closed by the same press-outside as Advanced
  const [cameraMenuOpen, setCameraMenuOpen] = useState(false)
  // phone-landscape CSS: the catalogue is a bottom sheet, opened from "Add things"
  const [catalogueSheetOpen, setCatalogueSheetOpen] = useState(false)
  // tablet-portrait CSS: the object panel is a bottom sheet; the id of the thing whose sheet is folded down
  const [foldedPanelId, setFoldedPanelId] = useState<string | null>(null)
  const advancedMenuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!advancedMenuOpen && !cameraMenuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!advancedMenuRef.current?.contains(event.target as Node)) { setAdvancedMenuOpen(false); setCameraMenuOpen(false) }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [advancedMenuOpen, cameraMenuOpen])
  // "More" only shows on narrow screens .top-more in css; on wide ones its items sit inline.
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const moreMenuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!moreMenuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!moreMenuRef.current?.contains(event.target as Node)) setMoreMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [moreMenuOpen])
  // the "?" menu ("Show a tip again"); closes on a press outside it or Escape, like More
  const [helpMenuOpen, setHelpMenuOpen] = useState(false)
  const helpMenuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!helpMenuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element
      // opening or folding the mission brief leaves this menu as it is
      if (target.closest('.mb-card, .mb-tab')) return
      if (!helpMenuRef.current?.contains(target)) setHelpMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHelpMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [helpMenuOpen])
  const scene =project.scenes.find((item) => item.id === project.activeSceneId) ?? project.scenes[0]
  const selected = scene.objects.find((item) => item.id === selectedId) ?? null
  // The object panel slides shut instead of vanishing (styles.css, .workspace): while it closes
  // it keeps showing the last thing that was selected, and cannot be clicked, so the room widens
  // smoothly behind it instead of jumping.
  const lastSelectedRef = useRef<SceneObject | null>(null)
  if (selected) lastSelectedRef.current = selected
  const panelObject = selected ?? lastSelectedRef.current
  useBlockStrayFileDrop()

  const isFileDrag = (event: ReactDragEvent) => event.dataTransfer.types.includes('Files')

  // what a student sees: locks apply and suggested spots show (a teacher previewing too)
  const studentView = preview || role === 'student'
  // the teacher's suggested spots, and a lock over each locked thing, for anyone editing
  // the selected thing is locked for this person: no arrows on it and no move/remove buttons
  // a teacher's lock binds a student; a padlock set on a row (ownLock) binds whoever set it until they unlock it
  const teacherLocked = (item: { locked?: boolean } | null | undefined) => studentView && !!item?.locked
  const selectedLocked = teacherLocked(selected) || !!selected?.ownLock
  const selectedZone = (scene.zones ?? []).find((zone) => zone.id === selectedZoneId) ?? null
  // the panel slides shut still showing what it last showed, so remember whether that was a thing or a zone
  const lastZoneRef = useRef<ZoneDefinition | null>(null)
  const lastPanelRef = useRef<'object' | 'zone'>('object')
  if (selectedZone) { lastZoneRef.current = selectedZone; lastPanelRef.current = 'zone' }
  if (selected) lastPanelRef.current = 'object'
  const panelZone = lastPanelRef.current === 'zone' ? selectedZone ?? lastZoneRef.current : null
  // a teacher's zone, seen by a student: nothing in it can be changed
  const zoneLocked = teacherLocked(panelZone) || !!panelZone?.ownLock
  // a teacher's suggested spot the student clicked: the next thing from the catalogue goes there
  const [pickedSpotId, setPickedSpotId] = useState<string | null>(null)
  const spots = scene.spots ?? []
  const pickedSpot = spots.find((spot) => spot.id === pickedSpotId) ?? null
  // a student's things standing on the teacher's spots stay there: they can be turned, resized,
  // swapped or removed, not moved. Spot number by thing id.
  const spotNumbers = useMemo(() => {
    const numbers = new Map<string, number>()
    if (!studentView) return numbers
    ;(scene.spots ?? []).forEach((spot, index) => {
      const on = objectOnSpot(scene, spot)
      if (on && !numbers.has(on.id)) numbers.set(on.id, index + 1)
    })
    return numbers
  }, [scene, studentView])
  const selectedSpot = selected ? spotNumbers.get(selected.id) ?? null : null
  // whatever is in the spot, a catalogue pick swaps it out
  const onPickedSpot = pickedSpot ? objectOnSpot(scene, pickedSpot) : null
  const sceneMarkers = useMemo(
    () => markersFor(scene, { spots: true, locks: true }).map((marker) =>
      marker.kind === 'spot' && marker.id === pickedSpotId ? { ...marker, picked: true } : marker),
    [scene, pickedSpotId],
  )

  const toggleSceneExpanded = (id: string) => {
    setExpandedSceneIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  


  const {
    addObject, updateSelected, moveObject, scaleObject, rotateObject,
    renameSelected, setSelectedAssetId, deleteSelected, duplicateSelected, reparentObjectTo,
    setSelectedVisible, setSelectedEnabled,
    addRule, updateRuleById, removeRuleById, addScene, removeScene, renameScene, setSceneSurfaces, setSceneLight, setSceneSky, setRoomMusic, moveRoomTo, setSceneTour,
  } = useSceneEditing({
    project, scene, selected, setSelectedId, commit, runCommand,
    // a student (or a teacher previewing as one) can't change what the teacher locked
    isLocked: (objectId) => {
      const object = scene.objects.find((item) => item.id === objectId)
      return teacherLocked(object) || !!object?.ownLock
    },
    // a gizmo drag has already moved the mesh, so pull it back to the saved pose
    onLocked: (object) => {
      bumpSync()
      showToast(teacherLocked(object)
        ? `${object.name} is locked by your teacher. You can't move or delete it.`
        : `${object.name} is locked. Unlock it in Things in this room to move it.`, 'warn')
    },
    isPinned: (objectId) => spotNumbers.has(objectId),
    onPinned: (object) => { bumpSync(); showToast(`${object.name} stays on spot ${spotNumbers.get(object.id)}. You can turn it, resize it, or pick the spot to swap it.`, 'warn') },
  })
  // a zone this person can't change: the teacher's (for a student) or one locked with its padlock
  const zoneLockedForMe = (zone: ZoneDefinition) => teacherLocked(zone) || !!zone.ownLock
  // zones whose things are all picked count as picked (their tick box shows it); a locked zone is never picked itself,
  // though its things can be, and wrapping all of them still nests the locked zone whole inside the new one
  const pickedZoneIds = useMemo(() => {
    const picked = new Set(pickedIds)
    return (scene.zones ?? [])
      .filter((zone) => !zoneLockedForMe(zone) && (zone.objectIds?.length ?? 0) > 0 && zone.objectIds?.every((id) => picked.has(id)))
      .map((zone) => zone.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedIds, scene.zones, studentView])
  // A locked thing (the teacher's, or its row padlock) only stops moving, turning, resizing and deleting.
  // It can still be picked, change zones and change place in the list, but keeps what it sits under:
  // under another thing it would move whenever that thing moved.
  const parentFixed = (movedId: string, newParent: string | null) => {
    const moved = scene.objects.find((object) => object.id === movedId)
    return !!moved && (teacherLocked(moved) || !!moved.ownLock) && (moved.parentId ?? null) !== newParent
  }
  // A dragged row let go. On a thing's middle: it goes inside that thing. On the line beside a row:
  // it takes that row's parent (none = top level) and sits next to it. On a zone's row: it goes into
  // that zone. Beside a zone's own things counts as in that zone; anywhere else takes it out of
  // its zone. Parent, list order and zone change together, as one undo step.
  const applyRowDrop = (movedId: string, target: NonNullable<typeof dropTarget>) => {
    const moved = scene.objects.find((object) => object.id === movedId)
    const row = target.kind === 'object' ? scene.objects.find((object) => object.id === target.id) : undefined
    if (!moved || (target.kind === 'object' && !row)) return
    const zones = scene.zones ?? []
    const newParent = target.kind === 'zone' ? null : target.place === 'inside' ? target.id : row?.parentId ?? null
    if (parentFixed(movedId, newParent)) { // the drag checks should stop this first
      showToast(`${moved.name} is locked, so it stays where it is in the list. Unlock it to put it inside something.`, 'warn')
      return
    }
    const reorder = (data: ProjectData, besideId: string, place: 'before' | 'after'): ProjectData =>
      ({ ...data, scenes: data.scenes.map((item) => (item.id === scene.id ? { ...item, objects: orderBeside(item.objects, movedId, besideId, place) } : item)) })
    try {
      // reparentObject keeps it where it is in the room, recomputing its local position
      let next = (moved.parentId ?? null) === newParent ? project : reparentEditorObject(project, scene.id, movedId, newParent).project
      if (target.kind === 'object' && target.place !== 'inside') next = reorder(next, target.id, target.place)
      const oldZone = zoneWrapping(scene.objects, zones, movedId)
      const newZone = zones.find((zone) => zone.id === target.zoneId)
      if (oldZone?.id !== newZone?.id) {
        // zones inside zones: leave every zone it is no longer in, join every zone it is now in
        const { leave, join } = zoneMoves(scene.objects, zones, movedId, newZone?.id ?? null)
        for (const zone of leave) next = takeOutOfZone(next, scene.id, zone.id, movedId).project
        for (const zone of join) {
          // measured where things stand now; moving parent doesn't move it in the room
          const footprint = measureFromFloor([...(zone.objectIds ?? []), movedId])
          if (!footprint) { showToast('Wait a moment for everything to finish loading, then drag it again.', 'warn'); return }
          // the same "too far apart" rule as making a zone (and as a thing dragged away in the room, dropStrays)
          const biggest = ZONE_SIZES[ZONE_SIZES.length - 1]
          if (footprint.across > biggest.across) {
            showToast(`${moved.name} is too far from ${zone.name}'s things to join it (${biggest.label} is about ${biggest.across} m across). Move it closer, then drag it in again.`, 'warn')
            return
          }
          next = addToZone(next, scene.id, zone.id, movedId, footprint).project
        }
        if (newZone) {
          // dropped on the zone's row: list it after the zone's last thing, so it shows inside the zone
          const last = [...scene.objects].reverse().find((object) => object.id !== movedId && newZone.objectIds?.includes(object.id))
          if (target.kind === 'zone' && last) next = reorder(next, last.id, 'after')
        }
      }
      // student words: shown when describeEdit spots nothing else (a move in the list), and in "Undid: ..."
      const label = newZone && oldZone?.id !== newZone.id ? `Moved ${moved.name} into ${newZone.name}`
        : oldZone && !newZone ? `Took ${moved.name} out of ${oldZone.name}`
        : target.kind === 'object' && target.place === 'inside' ? `Put ${moved.name} inside`
        : moved.parentId !== undefined && newParent === null ? `Took ${moved.name} out` : `Moved ${moved.name} in the list`
      commit(label, next)
    } catch (error) {
      // the checks while dragging should stop these first; say so rather than crash if one slips by
      showToast(error instanceof Error ? error.message : 'That move could not be done.', 'warn')
    }
  }
  // each zone's straight amber line in Things in this room, drawn a row at a time down past what
  // the zone holds, under the zone's fold arrow (14px per indent step; .zone-line in styles.css)
  const renderZoneLines = (lines: readonly ZoneLine[]) => lines.map((line) => (
    <span key={line.step} className={`zone-line ${line.edge}`} style={{ left: line.step * 14 + 7 }} aria-hidden="true" />
  ))
  // the padlock at the end of each row in Things in this room (V3.07): a teacher's lock shows
  // but can't be undone by a student; any other can be flipped on and off
  const renderRowLock = (item: { name: string; locked?: boolean; ownLock?: boolean }, toggle: () => void) => {
    if (teacherLocked(item)) {
      return <span className="tree-lock teacher" title="Locked by your teacher" aria-label="Locked by your teacher"><Lock size={13} strokeWidth={2.6} /></span>
    }
    const on = !!item.ownLock
    return (
      <button
        type="button"
        className={on ? 'tree-lock on' : 'tree-lock'}
        aria-pressed={on}
        aria-label={on ? `Unlock ${item.name}` : `Lock ${item.name}`}
        title={on ? 'Locked: click to unlock' : "Lock it so it can't be moved by accident"}
        onClick={toggle}
      >{on ? <Lock size={13} strokeWidth={2.6} /> : <LockOpen size={13} strokeWidth={2.4} />}</button>
    )
  }
  useStressTestKey(project, commit) // STRESS TEST — F8 spawns 100 pedestels
  const { loadDraft, importFile, reset, isAudioDemoLoaded, loadAudioDemo } = useProjectFile({
    project, scene, resetTimeline, setSelectedId, setSavedAt, setPersistenceState, fileInputRef,
  })

  const [category,setCategory]=useState<CatalogueCategoryId>('exhibits')
  // the catalogue strip scrolls sideways; let an ordinary mouse wheel move it
  const catalogueListRef = useWheelScrollsSideways<HTMLDivElement>()
  // the cards under the picked tab, then narrowed by the search box
  const shownAssets = filterAssets(assetQuery, assetsInCategory(category, visibleAssets))

  // The top bar's save badge: "Saved" unless a save is in flight or something went wrong.
  const saveProblem = savedAt === 'Save failed' || syncStatus === 'conflict'
  const saveLabel = savedAt === 'Save failed' ? 'Not saved' : syncStatus === 'conflict' ? 'Conflict' : syncStatus === 'pending' ? 'Saving…' : 'Saved'

  // Play keeps the top bar (Play turns into Stop) and swaps the building stage for the visitor's view.
  const playing = viewMode === 'runtime'

  // Esc lets go of everything picked, things and a zone, as the footer under the room says
  useEffect(() => {
    if (playing) return // in Play, Esc belongs to RuntimeView (it leaves Play); setting state here would swap its listener mid-press
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isTypingTarget(event.target)) return // Esc in a text box only leaves the box
      setPickedIds([])
      setSelectedZoneId(null)
      setSelectedId(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [playing]) // listen only while editing

  // Publish opens "Share your project" (SharePopup). A student's send goes to their teacher
  // (POST /projects/:id/submit, with who can visit) and goes live once the teacher approves it on
  // Review; anyone else's project is published straight away (PATCH /projects/:id). Either saves
  // first. A browser draft has no server row to share, and a teacher preview changes nothing.
  const sendsToTeacher = role === 'student'
  // The kick-off tutorial ("Getting started"); the "?" opens it again any time.
  // With a server, whether it was shown is saved on the student's ACCOUNT (GET /me answers
  // tutorial_seen, POST /me/tutorial-seen sets it), so each student gets it once, on any computer.
  // Without a server (offline picker mode), a teacher preview, or a browser test, it falls back to
  // this browser (tutorialSeen in KickoffTutorial.tsx). A teacher preview never marks it seen.
  const seenOnAccount = !!apiUrl && !preview && !navigator.webdriver
  const [tutorialOpen, setTutorialOpen] = useState(() => !seenOnAccount && !tutorialSeen())
  // The mission brief waits until the first tutorial is closed, then opens (manual: Opening a
  // project). After that it stays on screen, so reopening the tutorial with "?" keeps it open
  // or folded the way the student left it.
  const [briefReady, setBriefReady] = useState(() => !seenOnAccount && tutorialSeen())
  // The rooms button's "New" badge: saved on the account like the tutorial; hidden until /me answers
  const [roomsNewOpen, setRoomsNewOpen] = useState(() => !seenOnAccount && !roomsNewSeen())
  // Ask the account once when the editor opens. Until it answers, neither the tips nor the brief
  // show. If it cannot be asked, skip the tips rather than repeat them to someone who saw them.
  const askedAccountRef = useRef(false)
  useEffect(() => {
    if (!seenOnAccount || askedAccountRef.current) return
    askedAccountRef.current = true
    fetchSeenFlags(getToken).then(
      (seen) => {
        if (seen.tutorialSeen) setBriefReady(true)
        else setTutorialOpen(true)
        if (!seen.roomsNewSeen) setRoomsNewOpen(true)
      },
      () => setBriefReady(true),
    )
  }, [seenOnAccount, getToken])
  const closeTutorial = useCallback(() => {
    setTutorialOpen(false)
    // the Brief sound marks the brief opening for the first time, not every close of the tutorial
    if (!briefReady) uiSound.play('ui.brief')
    setBriefReady(true)
    if (preview) return
    // a failed save only means the tips may show once more next time; nothing to tell the student
    if (seenOnAccount) saveTutorialSeen(getToken).catch(() => {})
    else markTutorialSeen()
  }, [preview, briefReady, seenOnAccount, getToken])
  // First press of the rooms button: hide the badge and save it (a preview only hides it)
  const pressRoomsNew = useCallback(() => {
    setRoomsNewOpen(false)
    if (preview) return
    if (seenOnAccount) saveRoomsNewSeen(getToken).catch(() => {})
    else markRoomsNewSeen()
  }, [preview, seenOnAccount, getToken])
  // the Step 3 tip ("Make things happen"): only opened from "?" → Make it react, never on its own
  const [reactionsTipOpen, setReactionsTipOpen] = useState(false)
  const closeReactionsTip = useCallback(() => setReactionsTipOpen(false), [])
  const [makeFirstCount, setMakeFirstCount] = useState(0) // counts clicks, so each request gets a new key
  // "Make my first one": the thing to give a new reaction, and a fresh key per click
  const [makeFirst, setMakeFirst] = useState<{ objectId: string; key: number; zoneId?: string } | null>(null)
  const workspaceRef = useRef<HTMLDivElement>(null) // Try it's picture is taken at this size, the space Play opens in
  const [tryIt, setTryIt] = useState<{ objectId: string; ruleId: string; shows: string[]; pose?: CameraPose; cover?: string } | null>(null) // the reaction Try it is playing
  // Which tips may recommend a feature. Worked out once when the teacher saved the brief
  // (tidyBrief in mission/missionBrief.ts); no brief, or an older one, recommends everything.
  const reactionsOk = project.missionBrief?.tips?.reactions ?? true
  const zonesOk = project.missionBrief?.tips?.zones ?? true
  // "No reactions": the Step 3 tip opens by itself the first time the student goes to Step 3
  // (once per visit to the editor), so they are warned before they make one
  const reactionsWarnedRef = useRef(false)
  // the "Show me around" spotlight tour: from the last kick-off tip only (SpotlightTour.tsx)
  const [tourOpen, setTourOpen] = useState(false)
  const closeTour = useCallback(() => setTourOpen(false), [])
  // the Zones tip: the first time Zone is pressed with nothing picked, and from "?" -> Zones (ZonesTip.tsx)
  const [zonesTipOpen, setZonesTipOpen] = useState(false)
  const closeZonesTip = useCallback(() => setZonesTipOpen(false), [])
  // a press anywhere outside the Zones tip closes it, like the "?" menu
  useEffect(() => {
    if (!zonesTipOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as Element).closest('.zones-tip-card')) setZonesTipOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true) // true: hears the press first, before the room's camera controls can swallow it
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [zonesTipOpen])
  const [published, setPublished] = useState(initialLoad.status === 'published')
  const [sharing, setSharing] = useState<ProjectSharing>(
    initialLoad.sharing ?? { reviewStatus: null, shareWith: null, reviewComment: null, reviewGrade: null, teacherName: null, slug: null },
  )
  // a student's hand-in is waiting for the teacher: a first one, or an update to a published
  // museum (visitors keep seeing the approved save until the teacher OKs the update)
  const sent = sharing.reviewStatus === 'waiting'
  const shareStatus: ShareStatus = sent
    ? (published ? 'update-waiting' : 'submitted')
    : published ? 'published' : 'draft'
  const [shareOpen, setShareOpen] = useState(false)
  // the teacher's sent-back comment shows over the room; × folds it into a chip (Weian Ching)
  const [sentBackOpen, setSentBackOpen] = useState(true)
  const [publishing, setPublishing] = useState(false)
  const [publishError, setPublishError] = useState<string | null>(null)
  const canShare = !preview && isRemoteProject(project.id)
  const teacherName = sharing.teacherName ?? 'your teacher'
  // who assigned this museum, for "From Ms Tan" on the mission brief; none for a browser draft
  const [assignedByName, setAssignedByName] = useState<string | null>(null)
  useEffect(() => {
    if (!isRemoteProject(project.id)) return
    let current = true
    getProject(getToken, project.id).then(
      (row) => { if (current) setAssignedByName(row.assigned_by_name ?? null) },
      () => {},
    )
    return () => { current = false }
  }, [project.id])
  const publishTitle = preview ? 'Publishing is off in a preview'
    : !isRemoteProject(project.id) ? 'Open this project from your home page to publish it'
    : sent && published ? `Update sent to ${teacherName}: visitors see the approved version until they OK it`
    : sent ? `Sent to ${teacherName}: waiting for them to approve it`
    : published && sendsToTeacher ? 'Share your project, or send your changes to your teacher'
    : published ? 'This project is published'
    : 'Share this project'
  // shareWith is left out for an update: it keeps who-can-visit from the approved hand-in
  const publish = async (shareWith?: ShareWith) => {
    if (!canShare || publishing) return
    setPublishing(true)
    setPublishError(null)
    try {
      // the teacher reviews the save the hand-in points at, so the last edits must reach the server first
      await save()
      if (getProjectSyncStatus() !== 'idle') {
        setPublishError("Your latest changes haven't saved yet. Check your connection and try again.")
        return
      }
      if (sendsToTeacher) {
        const submission = await submitProject(getToken, project.id, shareWith)
        setSharing((current) => ({ ...current, reviewStatus: submission.status, shareWith: submission.share_with ?? current.shareWith, reviewComment: submission.comment, reviewGrade: submission.grade }))
        uiSound.play('publish.sent')
      } else {
        const saved = await setProjectStatus(getToken, project.id, 'published')
        setPublished(saved.status === 'published')
      }
    } catch (problem) {
      setPublishError(`That didn't go through: ${problem instanceof Error ? problem.message : 'unknown error'}`)
    } finally {
      setPublishing(false)
    }
  }
  // a student takes back a hand-in still waiting (DELETE /projects/:id/submit); the project goes
  // back to its earlier review state, so a sent-back comment from before shows again
  const withdraw = async () => {
    if (!canShare || publishing || !sent) return
    setPublishing(true)
    setPublishError(null)
    try {
      await withdrawSubmission(getToken, project.id)
      const [previous] = await listSubmissions(getToken, project.id).catch(() => [])
      setSharing((current) => ({
        ...current,
        reviewStatus: previous?.status ?? null,
        shareWith: previous?.share_with ?? current.shareWith,
        reviewComment: previous?.comment ?? null,
        reviewGrade: previous?.grade ?? null,
      }))
    } catch (problem) {
      setPublishError(`That didn't go through: ${problem instanceof Error ? problem.message : 'unknown error'}`)
    } finally {
      setPublishing(false)
    }
  }
  const closeShare = () => setShareOpen(false)

  const limitRooms = preview || role === 'student'
  const roomKinds = limitRooms ? studentRoomEnv(project) : environmentLibrary

  // the browser's media library feeds the panel's picture and video pickers
  const mediaLibrary = useLocalMediaLibrary()
  // YouTube links are named after their videos (youtubeTitles.ts), new ones and old ones alike
  useYouTubeTitles(mediaLibrary)
  // how many things in this project show each picture or video (a card's media, a video), for the picker's remove warning
  const mediaUses = new Map<string, number>()
  for (const room of project.scenes) {
    for (const object of room.objects) {
      const ids = new Set((object.attachments ?? []).map((item) => (item.kind === 'text' ? item.presentation.media?.assetId : item.kind === 'video' || item.kind === 'image' ? item.assetId : undefined)))
      ids.forEach((id) => { if (id) mediaUses.set(id, (mediaUses.get(id) ?? 0) + 1) })
    }
  }
  // the ones added in the editor (not the admin's library) can be removed from the picker
  const mediaChoices = mediaLibrary.map((entry) => ({ ...choiceFor(entry), removable: entry.addedBy === 'editor', usedOn: mediaUses.get(entry.id) ?? 0 }))

  // what each step still needs, for its green tick and for where a step click goes
  const roomRules = (project.rules ?? []).filter((rule) => scene.objects.some((object) => object.id === rule.objectId))
  const hasInfo = (object: SceneObject) => !!findCard(project, object)
  const hasReaction = (object: SceneObject) => roomRules.some((rule) => rule.objectId === object.id)
  // Add info and Make it react are about the exhibits, not the furniture; a room with none (the
  // built-in models are tagged Misc and Signs) uses all its things, so the steps still go somewhere
  const exhibitAssetIds = new Set(assetsInCategory('exhibits', visibleAssets).map((asset) => asset.assetId))
  // the mission brief and Share popup count only these as exhibits ("Place 3 exhibits")
  const isExhibit = exhibitsFrom(exhibitAssetIds)
  const exhibits = scene.objects.filter((object) => exhibitAssetIds.has(object.assetId))
  const reactable = exhibits.length > 0 ? exhibits : scene.objects
  const needInfo = reactable.filter((object) => !hasInfo(object))
  const withInfo = reactable.length - needInfo.length
  const needReaction = reactable.filter((object) => !hasReaction(object))
  const withReaction = reactable.length - needReaction.length
  // with a thing selected, steps 2 and 3 show that thing's status; otherwise the whole room's
  const stepDone: Record<TutorialStep, boolean> = {
    1: scene.objects.length > 0,
    2: selected ? hasInfo(selected) : reactable.length > 0 && needInfo.length === 0,
    3: selected ? hasReaction(selected) : reactable.length > 0 && needReaction.length === 0,
    4: published,
  }
  // what a step's tooltip adds about its status
  const stepStatus = (n: TutorialStep) => {
    if (n === 2 && reactable.length > 0) return selected ? `${selected.name} ${hasInfo(selected) ? 'has' : 'needs'} info` : `${withInfo} of ${reactable.length} exhibits have info`
    if (n === 3 && reactable.length > 0) return selected ? `${selected.name} ${hasReaction(selected) ? 'has a reaction' : 'needs a reaction'}` : `${withReaction} of ${reactable.length} have a reaction`
    return null
  }
  // bumped to frame the selected thing, after the render that selects it
  const [focusRequest, setFocusRequest] = useState(0)
  useEffect(() => {
    if (focusRequest > 0) viewportRef.current?.focusSelected()
  }, [focusRequest])

  // changing the panel's tab: stays on the thing being edited
  const openTab = (n: EditStep) => {
    setStepNotice(null)
    // moving to any step closes the Step 3 tip (the "?" menu reopens it after this)
    setReactionsTipOpen(false)
    setZonesTipOpen(false)
    setStep(n)
    // Add info opens the things list, where each thing shows whether it has its fact card yet
    if (n === 2) setThingsOpen(true)
  }

  // clicking a step in the top bar. Add info and Make it react take the student to a thing still
  // missing a fact card or a reaction; clicking again moves on, and once none are left it cycles
  // through them all (editor/stepTargets.ts).
  const goToStep = (n: TutorialStep) => {
    if (n === 4) {
      setTryIt(null) // the Play button plays everything, not a tried reaction
      setStepNotice(null)
      setReactionsTipOpen(false)
      setZonesTipOpen(false)
      setViewMode('runtime')
      return
    }
    const arriving = playing || step !== n
    if (playing) setViewMode('editor')
    openTab(n)
    if (n === 1) return
    if (n === 3 && !reactionsOk && !reactionsWarnedRef.current) {
      reactionsWarnedRef.current = true
      setReactionsTipOpen(true)
    }
    const next = n === 2
      ? nextStepThing(reactable, hasInfo, selectedId, arriving)
      : nextStepThing(reactable, hasReaction, selectedId, arriving)
    if (!next) {
      setStepNotice('Place something from the catalogue first.')
      return
    }
    setSelectedId(next.id)
    setFocusRequest((count) => count + 1)
    if (n === 2) {
      setStepNotice(needInfo.length > 0
        ? `${needInfo.length} ${needInfo.length === 1 ? 'exhibit still needs' : 'exhibits still need'} info. Now on ${next.name}.`
        : `Every exhibit has info. Showing ${next.name}.`)
      return
    }
    setStepNotice(needReaction.length > 0
      ? `Make ${next.name} react: pick what happens when visitors click it.`
      : `Everything here has a reaction. Showing ${next.name}.`)
  }

  // the Step 3 tip's "Make my first one": a new reaction with its WHEN picker open
  const makeFirstReaction = () => {
    if (reactable.length === 0) { // an empty room, nothing to react yet
      goToStep(1) // catalogue is on step 1
      setStepNotice('Place an exhibit first, then give it a reaction.')
      return
    }

    if (!selected) { // the tip stays open, so they can pick one and press it again
      setStepNotice('Click an exhibit in the room first, then press Make my first one.')
      return
    }

    openTab(3) // also closes the tip
    setMakeFirstCount(makeFirstCount + 1)
    setMakeFirst({ objectId: selected.id, key: makeFirstCount + 1 }) // a new key on every click
  }

  // the zone panel's "Make something happen here": a new reaction on a thing in the zone, already set to walking into it (Only avail option that zones can do)
  const makeZoneReaction = () => {
    const thingId = panelZone?.objectIds?.[0] // reactions belong to a thing, so use the first thing the zone wraps
    if (!panelZone || !thingId) {
      showToast('Wrap something in this zone first, then add a reaction.', 'warn')
      return
    }
    selectOnly(thingId)
    openTab(3) // Make it react
    setMakeFirstCount(makeFirstCount + 1)
    setMakeFirst({ objectId: thingId, key: makeFirstCount + 1, zoneId: panelZone.id })
  }

  // a reaction's Try it: straight into Play in front of its thing, running only that reaction
  const tryReaction = (ruleId: string) => {
    if (!selectedId) return
    const objectId = selectedId
    const rule = (project.rules ?? []).find((item) => item.id === ruleId)
    const byZone = rule?.zoneId && rule.triggers.some((trigger) => trigger === 'zoneEnter' || trigger === 'zoneExit')
    const zone = byZone ? (scene.zones ?? []).find((item) => item.id === rule.zoneId) : undefined
    const shows = Array.from(new Set([objectId, ...(zone?.objectIds ?? [])])) // a zone's reaction shows the whole zone; anything else, just this thing
    const gliding = viewportRef.current?.glideToTryIt(shows) ?? false // fit them in view first, so Play opens on the same view
    window.setTimeout(() => {
      const area = workspaceRef.current?.getBoundingClientRect() // Play opens in the same space as the editor
      const cover = area ? viewportRef.current?.snapshot(area.width, area.height) ?? undefined : undefined // the view we glided to, held up while Play loads
      const pose = viewportRef.current?.getCameraPose() // Play opens on exactly this view
      setTryIt({ objectId, ruleId, shows, pose, cover })
      setViewMode('runtime') // the step and the selection stay, so Back to building returns to this reaction's thing
    }, gliding ? TRY_IT_GLIDE_MS : 0)
  }
  const triedRule = tryIt ? (project.rules ?? []).find((rule) => rule.id === tryIt.ruleId) : undefined
  const triedReaction = tryIt && triedRule ? { objectId: tryIt.objectId, rule: triedRule, shows: tryIt.shows, pose: tryIt.pose, cover: tryIt.cover } : undefined

  // a thing dragged too far for its zone leaves it (dropStrays): describeEdit says so in that edit's own message

  // a card the teacher assigned, clicked in the mission brief: go to its thing, on Info
  const openCardTask = (objectId: string) => {
    const room = project.scenes.find((item) => item.objects.some((object) => object.id === objectId))
    if (!room) return
    if (room.id !== scene.id) commit('Went to another room', selectEditorScene(project, room.id).project)
    openTab(2)
    setSelectedId(objectId)
    setFocusRequest((count) => count + 1)
  }

  // CLICK A SPOT, THEN THE CATALOGUE: a click on a spot's pin, label or floor ring picks it (again
  // to unpick); a click anywhere else lets it go. Picking one opens Place things, where the
  // catalogue is.
  const pickSpot = ({ objectId, floorPoint, spotId }: ViewportPick) => {
    const hit = spotId ?? (!objectId && floorPoint ? spotAt(scene, floorPoint)?.id : null) ?? null
    if (!hit) {
      setPickedSpotId(null)
      return
    }
    setPickedSpotId((current) => (current === hit ? null : hit))
    if (step !== 1) goToStep(1)
    setSelectedId(null)
  }
  // PLACING: a catalogue click picks the thing up; it follows the pointer over the room (Viewport,
  // green where it fits, red in front of a door) until a click on the floor puts it down. Esc, ×
  // or a second click on the same card lets go. `ghost` is the thing as it would be made.
  const [placing, setPlacing] = useState<{ asset: Parameters<typeof addObject>[0]; ghost: SceneObject } | null>(null)
  // how far the thing being placed is turned (radians), so it can be fitted against a wall before it
  // is put down: R turns it clockwise, E anticlockwise (seen from above); a tap is a 45° step,
  // holding the key turns it smoothly.
  // A ref, not state: the Viewport reads it every frame, so a smooth turn doesn't re-render the
  // page 60 times a second. Kept from one thing to the next, so a row of things along a wall all
  // face the same way.
  const placingTurnRef = useRef(0)
  // stable (they only touch the ref), so the R handler below needn't be set up again on every render
  const turnPlacingBy = useCallback((radians: number) => {
    placingTurnRef.current = (((placingTurnRef.current + radians) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
  }, [])
  const turnPlacing = useCallback((direction: 1 | -1) => turnPlacingBy(direction * PLACING_TURN_STEP), [turnPlacingBy])
  // a catalogue click: onto the picked spot if there is one, swapping out what stands there (the
  // spot stays picked, so the student can try one thing after another until × or a click away);
  // otherwise it is picked up to be placed
  const placeFromCatalogue = (asset: Parameters<typeof addObject>[0]) => {
    if (pickedSpot) {
      addObject(asset, pickedSpot.position, onPickedSpot?.id)
      return
    }
    if (placing?.asset.assetId === asset.assetId) {
      setPlacing(null)
      return
    }
    const made = createEditorObject(project, scene.id, asset.kind, asset.assetId)
    const ghost = made.project.scenes.find((item) => item.id === scene.id)?.objects.find((item) => item.id === made.objectId)
    if (!ghost) return
    setPlacing({ asset, ghost })
  }
  // A NEW DOOR: adding a room puts a door in each room beside it. If this room is one of them and
  // something in it is too big to move out of that door's way, the room isn't added (the message
  // says what to move). Otherwise those rooms are noted, and when one is open the Viewport moves
  // anything in front of its new door out of the way (onClearDoorways). Undo takes the move back;
  // undo again takes the room away.
  const [doorwaysToClear, setDoorwaysToClear] = useState<string[]>([])
  const addRoom = (cell: RoomCell, kind: EnvironmentDefinition) => {
    const here = roomCell(project, scene)
    const side = here ? ROOM_SIDES.find((item) => { const next = cellBeside(here, item); return next.x === cell.x && next.z === cell.z }) : undefined
    const blockers = side ? viewportRef.current?.blockersOfNewDoor(side) ?? [] : []
    if (blockers.length > 0) {
      setStepNotice(blockedDoorwayMessage(blockers))
      return
    }
    const beside = ROOM_SIDES.map((item) => roomAt(project, cellBeside(cell, item))?.id).filter((id): id is string => !!id)
    addScene(cell, kind)
    setDoorwaysToClear((current) => [...new Set([...current, ...beside])])
  }
  const clearDoorways = (moves: { id: string; position: [number, number, number] }[], names: string[], stuck: string[]) => {
    setDoorwaysToClear((current) => current.filter((id) => id !== scene.id))
    let next = moves.reduce((draft, move) => updateEditorTransform(draft, scene.id, move.id, { position: move.position }).project, project)
    // the teacher's suggested spots too, so nothing is put on one in front of the door
    const moved = [...names]
    spots.forEach((spot, index) => {
      const way = viewportRef.current?.wayOutOfDoorways(areaAround(spot.position[0], spot.position[2], SPOT_REACH))
      if (!way || (way[0] === 0 && way[1] === 0)) return
      next = moveSpot(next, scene.id, spot.id, way[0], way[1])
      moved.push(`spot ${index + 1}`)
    })
    if (next !== project) commit('Clear the new doorway', next)
    const message = [clearedDoorwayMessage(moved), stuck.length > 0 ? stuckDoorwayMessage(stuck) : null].filter(Boolean).join(' ')
    if (message) setStepNotice(message)
  }
  const placeAt = (position: [number, number, number]) => {
    if (!placing) return
    addObject(placing.asset, position, undefined, placingTurnRef.current)
    setPlacing(null)
  }
  // Escape lets go of the thing being placed; so does going to another room
  useEffect(() => {
    if (!placing) return
    // R (clockwise) / E (anticlockwise): a tap turns it a 45° step; held past PLACING_HOLD_MS, it
    // turns smoothly until let go. The key's own repeats (sent while it is held) are ignored, or
    // holding it would jump in steps. One key at a time: the other is ignored while one is held.
    let held: { key: string; direction: 1 | -1; since: number; last: number; spinning: boolean; frame: number } | null = null
    const spin = (now: number) => {
      if (!held) return
      if (!held.spinning && now - held.since >= PLACING_HOLD_MS) {
        held.spinning = true
        held.last = now
      }
      if (held.spinning) {
        turnPlacingBy(held.direction * PLACING_TURN_SPEED * ((now - held.last) / 1000))
        held.last = now
      }
      held.frame = requestAnimationFrame(spin)
    }
    const letGo = (step: boolean) => {
      if (!held) return
      cancelAnimationFrame(held.frame)
      if (step && !held.spinning) turnPlacing(held.direction) // a tap, not a hold
      held = null
    }
    // which way each key turns it: three.js turns a positive angle anticlockwise, seen from above
    const TURN_KEYS: Record<string, 1 | -1> = { r: -1, e: 1 }
    const turnKeyOf = (event: KeyboardEvent): string | null => {
      // not while typing in a box, and not Ctrl+R (the browser's reload)
      const target = event.target as HTMLElement | null
      const typing = !!target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      const key = event.key.toLowerCase()
      return key in TURN_KEYS && !typing && !event.ctrlKey && !event.metaKey && !event.altKey ? key : null
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPlacing(null)
      const key = turnKeyOf(event)
      if (!key) return
      event.preventDefault()
      if (event.repeat || held) return
      const now = performance.now()
      held = { key, direction: TURN_KEYS[key], since: now, last: now, spinning: false, frame: requestAnimationFrame(spin) }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (held && event.key.toLowerCase() === held.key) letGo(true)
    }
    const onBlur = () => letGo(false) // the window lost focus mid-hold: stop, no extra step
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      letGo(false)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [placing, turnPlacing, turnPlacingBy])
  const [placingSceneId, setPlacingSceneId] = useState(scene.id)
  if (placingSceneId !== scene.id) {
    setPlacingSceneId(scene.id)
    setPlacing(null)
  }
  // where these things stand and how much room a round dome over them needs, measured from the room's floor
  const measureFromFloor = (ids: readonly string[]) => {
    const footprint = footprintOf(project, scene.id, ids, (id) => viewportRef.current?.localBoundsOf(id) ?? null)
    if (!footprint) return null
    const roomFloor = viewportRef.current?.floorHeight() ?? 0
    return { ...footprint, height: footprint.centre[1] + footprint.height - roomFloor } // the dome stands on the room's floor, so a raised thing counts from there
  }
  // wraps these things (and these zones) in a new zone, or selects the zone they already have, without a message; one undo step
  const wrapThings = (ids: string[], zoneIds: string[] = []) => {
    const existing = findZoneWrapping(project, scene.id, ids)
    if (existing) { // already wrapped: show its zone, no new one
      selectZone(existing.id)
      showToast(`${existing.name} already holds just these. Pick another zone or thing to put them in a bigger zone together.`, 'warn')
      return
    }
    const footprint = measureFromFloor(ids)
    if (!footprint) {
      showToast('Wait a moment for everything to finish loading, then press Zone again.', 'warn')
      return
    }

    const biggest = ZONE_SIZES[ZONE_SIZES.length - 1]
    if (footprint.across > biggest.across) { // even Extra big can't cover them, so no zone is made
      showToast(`Those are too far apart for one zone (${biggest.label} is about ${biggest.across} m across). Move them closer, then press Zone again.`, 'warn')
      return
    }
    const result = wrapZone(project, { sceneId: scene.id, zoneId: `zone-${Date.now()}`, objectIds: ids, zoneIds, footprint }) // ids made the same way as makeObject's
    commit('Made a zone', result.project)
    selectZone(result.zone.id, ids) // its things stay picked, as for any selected zone
  }
  // the Zone button: wraps the picked things, or explains how to pick them
  const wrapInZone = (button: HTMLElement) => {
    const ids = pickedIds.filter((id) => scene.objects.some((object) => object.id === id)) // the picked things still in this room (a picked zone's things are among them)
    if (ids.length === 0 && selectedZoneId) return // a zone with no things is showing, so there is nothing new to wrap or explain
    if (ids.length === 0) {
      // the very first press shows the Zones tip; every press after that shows the bubble
      if (!preview && !zonesTipSeen()) { markZonesTipSeen(); setZonesTipOpen(true); return }
      const box = button.getBoundingClientRect()
      setZoneHintAt({ x: box.left + box.width / 2, y: box.top }) // the bubble floats just above the Zone button
      return
    }

    setZoneHintAt(null)
    // any zone whose things are all picked goes in whole, so it nests like the prototype; that includes a
    // locked zone (it isn't changed, just wrapped). Only the outermost of them: the inner ones come inside.
    const picked = new Set(ids)
    const whole = (scene.zones ?? []).filter((zone) => zone.objectIds && zone.objectIds.length > 0 && zone.objectIds.every((id) => picked.has(id)))
    const insideOf = (inner: string, outer: string): boolean => (scene.zones ?? []).find((zone) => zone.id === outer)?.zoneIds?.some((id) => id === inner || insideOf(inner, id)) ?? false
    const outermost = whole.filter((zone) => !whole.some((other) => other.id !== zone.id && insideOf(zone.id, other.id))).map((zone) => zone.id)
    wrapThings(ids, outermost) // the same things as one zone already holds: refused there, with a message
  }
  // things in this room that no zone wraps yet
  const unzoned = scene.objects.filter((object) => !(scene.zones ?? []).some((zone) => zone.objectIds?.includes(object.id)))
  // what the Zones tip's Try button wraps, only from things without a zone: the selected thing, else the first exhibit, else the first thing; null = no Try button
  const zoneTryTarget = (selected && unzoned.includes(selected) ? selected : null)
    ?? unzoned.find((object) => exhibitAssetIds.has(object.assetId))
    ?? unzoned[0] ?? null
  // "Try it on the …" in the Zones tip
  const tryZoneOnThing = () => {
    setZonesTipOpen(false)
    if (!zoneTryTarget) return
    wrapThings([zoneTryTarget.id])
  }
  // the zone panel's actions, each one undo step
  const renameSelectedZone = (name: string) => {
    const trimmed = name.trim()
    if (!selectedZone || zoneLocked || !trimmed || trimmed === selectedZone.name) return
    commit('Renamed a zone', renameZone(project, scene.id, selectedZone.id, trimmed).project)
  }
  const resizeSelectedZone = (size: ZoneSize) => {
    if (!selectedZone || zoneLocked) return
    commit('Resized a zone', resizeZone(project, scene.id, selectedZone.id, size).project)
  }
  const removeSelectedZone = () => {
    if (!selectedZone || zoneLocked) return
    commit('Deleted a zone', removeZone(project, scene.id, selectedZone.id))
    setSelectedZoneId(null)
    setPickedIds([]) // its things were picked because it was selected
  }
  // which sizes − and + may step to: never smaller than the things' floor footprint, never wider than the room
  const zoneFit = panelZone?.objectIds ? measureFromFloor(panelZone.objectIds) : null
  const zoneSteps = panelZone?.size
    ? zoneSizeSteps(panelZone.size, zoneFit ? zoneFit.across : 0, viewportRef.current?.floorAcross() ?? Infinity) // − may go down to the floor footprint; the dome stretches up if needed
    : { bigger: null, smaller: null }
  // the doors in this room, and going to a room (from its door or the rooms pop-up)
  const roomDoors = useMemo(() => doorsFor(project, scene), [project, scene])
  const openRoom = (id: string) => {
    commit('Went to another room', selectEditorScene(project, id).project)
    setSelectedId(null)
  }
  // a picked spot belongs to its room: changing rooms lets it go
  useEffect(() => { setPickedSpotId(null); setSelectedZoneId(null) }, [scene.id]) // a selected zone belongs to its room too

  // the notice fades on its own after a few seconds
  useEffect(() => {
    if (!stepNotice) return
    const timer = window.setTimeout(() => setStepNotice(null), 6000)
    return () => window.clearTimeout(timer)
  }, [stepNotice])

  return (
    <main className="app-shell">
      {/* phone portrait only (responsive.css): asks to turn the device sideways */}
      <div className="rotate-notice" role="status"><RotateCwSquare size={56} strokeWidth={1.75} aria-hidden="true" /><strong>Turn your device sideways to build</strong><span>The editor needs a wider screen.</span></div>
      <header className="topbar">
        {/* project name + room; opens "Your rooms" (SceneRoomPopUp, at the end of this file) */}
        <SceneRoomPopUp
          project={project}
          roomKinds={roomKinds}
          fromTeacher={limitRooms}
          onSelectScene={openRoom}
          onAddRoom={addRoom}
          onDeleteRoom={removeScene}
          onRenameRoom={renameScene}
          onSetSurfaces={setSceneSurfaces}
          onSetLight={setSceneLight}
          onSetSky={setSceneSky}
          onSetMusic={setRoomMusic}
          showNew={roomsNewOpen}
          onNewSeen={pressRoomsNew}
          onMoveRoomTo={moveRoomTo}
          onSetTour={setSceneTour}
        />
        <span className="topbar-divider" />
        {/* Tutorial steps: the one being viewed shows its label, the rest only their number
            (the label stays in the tooltip) */}
        <nav className="Tutorial-steps" data-tour="steps">
        {tutorialSteps.map(({ step: n, label }) => {
          const viewing = n === (playing ? 4 : step)
          const colour = viewing ? 'viewing' : stepDone[n] ? 'green' : 'todo'
          // steps 2 and 3 count per thing
          const progress = n === 2 && reactable.length > 0 ? ` · ${withInfo}/${reactable.length}`
            : n === 3 && reactable.length > 0 ? ` · ${withReaction}/${reactable.length}` : ''
          const status = stepStatus(n)
          const title = `Step ${n}: ${label}${status ? ` (${status})` : ''}${stepDone[n] && !viewing ? ' (done)' : ''}`
          return (
            <button
              key={n}
              className={`button button--${colour}${viewing && stepDone[n] ? ' is-done' : ''}`}
              title={title}
              aria-label={title}
              aria-current={viewing ? 'step' : undefined}
              onClick={() => goToStep(n)}
            >
            {/* the step being viewed is purple, so its status shows as a tick in place of the number */}
            <span className="button-num">{viewing && stepDone[n] ? <Check size={16} strokeWidth={3.5} /> : n}</span>
              <span className="button-label">{label}{progress}</span>
            </button>
                  )})}
        </nav>

        <div className="top-actions"> {/**** Top bar buttons *****/}
          {/* "?": Show a tip again. Getting started reopens the kick-off tutorial; Make it react goes
              to Step 3 and shows its tip (the only way it opens); Zones goes to Step 1 and shows the Zones tip. */}
          <div className="help-anchor" ref={helpMenuRef} data-tour="help">
            <button className="top-icon-button top-help-button" onClick={() => { setReactionsTipOpen(false); setZonesTipOpen(false); setHelpMenuOpen((open) => !open) }} disabled={playing} aria-expanded={helpMenuOpen} title="Show a tip again" aria-label="Show a tip again">?</button>
            {helpMenuOpen && (
              <div className="help-menu" role="menu" aria-label="Show a tip again">
                <span className="help-menu-label">Show a tip again</span>
                <button type="button" role="menuitem" className="help-menu-item" onClick={() => { setHelpMenuOpen(false); setTutorialOpen(true) }}>
                  <strong>Getting started</strong>
                  <small>The 3 first tips</small>
                </button>
                <button type="button" role="menuitem" className="help-menu-item" onClick={() => { setHelpMenuOpen(false); goToStep(3); setReactionsTipOpen(true) }}>
                  <strong>Make it react</strong>
                  <small>WHEN and THEN</small>
                </button>
                <button type="button" role="menuitem" className="help-menu-item" onClick={() => { setHelpMenuOpen(false); goToStep(1); setZonesTipOpen(true) }}>
                  <strong>Zones</strong>
                  <small>Bubbles visitors walk into</small>
                </button>
              </div>
            )}
          </div>
          <button className="top-icon-button" onClick={undo} disabled={playing || !timelineRef.current.canUndo} title="Undo" aria-label="Undo"><Undo2 size={18} /></button>
          <button className="top-icon-button" onClick={redo} disabled={playing || !timelineRef.current.canRedo} title="Redo" aria-label="Redo"><Redo2 size={18} /></button>
          <span className="topbar-divider" />
          {/* Autosave runs on every change; clicking saves straight away */}
          <button
            className={saveProblem ? 'top-saved problem' : 'top-saved'}
            onClick={save}
            title={`${savedAt} · ${syncStatusLabel[syncStatus]} (click to save now)`}
          >
            {saveProblem ? <AlertTriangle size={15} /> : <Check size={15} />} {saveLabel}
          </button>
          <button data-tour="play" className={playing ? 'top-play playing' : 'top-play'} onClick={() => (playing ? setViewMode('editor') : goToStep(4))}><Play size={13} fill="currentColor" /> {playing ? 'Stop' : 'Play'}</button>
          {/* opens "Share your project"; the label follows where the project is: draft, waiting, live */}
          <button className="top-publish" onClick={() => { setPublishError(null); setShareOpen(true) }} disabled={!canShare} title={publishTitle}>
            {published ? <><Check size={15} /> Published</> : sent ? <><Clock size={15} /> Waiting</> : 'Publish'}
          </button>
          {/* Less-used actions, out of the way */}
          <div className={moreMenuOpen ? 'top-more open' : 'top-more'} ref={moreMenuRef}>
            <button className="top-icon-button" onClick={() => setMoreMenuOpen((open) => !open)} aria-expanded={moreMenuOpen} title="More" aria-label="More"><MoreHorizontal size={18} /></button>
            <div className="top-more-items" onClick={() => setMoreMenuOpen(false)}>
              <button className="button ghost" onClick={loadDraft}>Load draft</button>
              <button className="button ghost" onClick={loadAudioDemo} disabled={isAudioDemoLoaded} title={isAudioDemoLoaded ? 'Audio demo is already loaded in this project' : 'Add the bundled audio demo zones, rules, and SFX targets'}>{isAudioDemoLoaded ? 'Audio demo loaded' : 'Load audio demo'}</button>
            </div>
          </div>
        </div>
      </header>
      {shareOpen && (
        <SharePopup
          project={project}
          isExhibit={isExhibit}
          status={shareStatus}
          sharing={sharing}
          needsReview={sendsToTeacher}
          busy={publishing}
          error={publishError}
          onSend={(shareWith) => void publish(shareWith)}
          onSendUpdate={() => void publish()}
          onWithdraw={() => void withdraw()}
          onClose={closeShare}
        />
      )}
      {playing ? <RuntimeView project={project} tryIt={triedReaction} onExit={() => { setTryIt(null); setViewMode('editor') }} onRoomChange={openRoom} /> : <>
      <div className="workspace" ref={workspaceRef}>
        {/* TURNED OFF: left rail (Scene / Assets / Audio / Interactions panels) was removed so the
            editor is viewport + catalogue. Full code is in git commit 68caea5, EditorPage.tsx
            lines 268-499; the LeftTabs state above is still here for it. */}
        <section className="center-stage">
          {/* The viewport fills the stage; every control floats over one of its corners. */}
          <div className={layoutMode === 'quad' ? 'stage-canvas compact' : 'stage-canvas'} style={{ '--float-gap': `${FLOAT_GAP}px` } as CSSProperties}>
          {/*
            Keep both layouts mounted and toggle visibility with CSS.
            This avoids recreating WebGL contexts and reloading shaders,
            geometry, and textures whenever the layout changes.
          */}
          <AssetGate project={project}>
          <div className={layoutMode === 'quad' ? 'quad-viewport' : 'quad-viewport single-mode'}>
            <Viewport
              ref={viewportRef}
              objects={scene.objects}
              selectedId={selectedId}
              onSelect={(id, additive) => { if (!additive) selectOnly(id); else if (id) togglePick(id) }} // Shift-click adds or takes away
              onMove={moveObject}
              onScale={scaleObject}
              onRotate={rotateObject}
              gizmoMode={selectedLocked || (selectedSpot !== null && gizmoMode === 'move') ? 'select' : shownGizmo}
              scaleSpace={scaleSpace}
              rotateSpace={rotateSpace}
              snap={snapOn}
              sceneId={scene.id}
              environmentId={scene.environmentId}
              surfaces={scene.surfaces}
              light={scene.light}
              sky={scene.sky}
              startCamera={scene.startCamera}
              cameraMode={cameraMode}
              resetToken={resetToken}
              syncToken={syncToken}
              markers={sceneMarkers}
              onPick={spots.length > 0 ? pickSpot : undefined}
              placing={placing?.ghost ?? null} // the catalogue thing following the pointer
              placingTurn={placingTurnRef}
              onPlace={placeAt}
              clearDoorways={doorwaysToClear.includes(scene.id)} // a room was just added beside this one
              onClearDoorways={clearDoorways}
              // a door on the wall to a room beside this one: clicking it (or its label) opens that room
              doors={roomDoors}
              onDoor={openRoom}
              // The quad layout's main pane is always perspective - only the three reference
              // panes go orthographic - matching the "Perspective + Top + Front + Right" label.
              orthographic={layoutMode === 'quad' ? false : singleViewOrthographic}
              onOrthographicChange={layoutMode === 'quad' ? undefined : setSingleViewOrthographic}
              showOctaOrb={showOctaOrb}
              showAxisIndicator={showAxisIndicator}
              showStats={showStats}
              zones={scene.zones ?? []} // drawn as domes while editing
              selectedZoneId={selectedZoneId} // its dome is drawn stronger
              focusZoneIds={selectedId ? (scene.zones ?? []).filter((zone) => zone.objectIds?.includes(selectedId)).map((zone) => zone.id) : []} // a selected thing's zones stay clear, the rest fade
              textAssets={project.textAssets ?? []}
              compactOverlays={layoutMode === 'quad'}
              // in the quad layout the View bar sits over another pane, so the main pane's corner is free
              overlayInsetTop={layoutMode === 'quad' ? undefined : VIEW_BAR_CLEARANCE}
              walls={walls}
              onViewLabelChange={setViewLabel}
              showHint={false}
            />
            <ReferenceViewport objects={scene.objects} selectedId={selectedId} environmentId={scene.environmentId} axis="top" label="TOP" />
            <ReferenceViewport objects={scene.objects} selectedId={selectedId} environmentId={scene.environmentId} axis="front" label="FRONT" />
            <ReferenceViewport objects={scene.objects} selectedId={selectedId} environmentId={scene.environmentId} axis="right" label="RIGHT" />
          </div>
          </AssetGate>

          {/* Top-left: which handle is showing is picked in the object panel (Position tab); only the
              world/local choice for that handle lives here, since the panel has no equivalent. */}
          <div className="floating-controls top-left">
            {shownGizmo === 'scale' && (
              <div className="float-group">
                <button className={scaleSpace === 'world' ? 'float-button active' : 'float-button'} onClick={() => setScaleSpace('world')} title="Scale handles stay aligned to world X/Y/Z">World</button>
                <button className={scaleSpace === 'local' ? 'float-button active' : 'float-button'} onClick={() => setScaleSpace('local')} title="Scale handles rotate with the object, so they stay on its actual faces">Local</button>
              </div>
            )}
            {shownGizmo === 'rotate' && (
              <div className="float-group">
                <button className={rotateSpace === 'world' ? 'float-button active' : 'float-button'} onClick={() => setRotateSpace('world')} title="Rotation rings stay aligned to world X/Y/Z">World</button>
                <button className={rotateSpace === 'local' ? 'float-button active' : 'float-button'} onClick={() => setRotateSpace('local')} title="Rotation rings rotate with the object, so they stay on its actual axes">Local</button>
              </div>
            )}
          </div>

          {/* Top-left, under the tools: the students' mission brief, when the teacher set one */}
          {project.missionBrief && briefReady && <MissionBriefPanel brief={project.missionBrief} project={project} isExhibit={isExhibit} teacherName={assignedByName} onOpenCard={openCardTask} />}

          {/* steps 2 and 3 hide the catalogue; this takes the student back to step 1 to add more */}
          {step !== 1 && (
            <button type="button" className="add-things" onClick={() => goToStep(1)}>
              <Plus size={18} /> Add things
            </button>
          )}
          {/* phone landscape only (responsive.css): opens the catalogue sheet on step 1 */}
          {step === 1 && (
            <button type="button" className="add-things catalogue-sheet-toggle" aria-expanded={catalogueSheetOpen} onClick={() => { setThingsOpen(false); setCatalogueSheetOpen((open) => !open) }}>
              <Plus size={18} /> Add things
            </button>
          )}

          {/* Top-right: view angles; the OctaOrb column starts below them (overlayInsetTop) */}
          <div className="floating-controls top-right">
            <div className="float-group">
              <span className="float-label">View</span>
              {VIEW_PRESETS.map(({ preset, label }) => (
                <button key={preset} className={cameraMode === 'orbit' && activeViewPreset === preset ? 'float-button active' : 'float-button'} disabled={cameraMode !== 'orbit'} onClick={() => viewportRef.current?.setViewPreset(preset)}>{label}</button>
              ))}
              {/* phone landscape only (responsive.css): the same views as one dropdown */}
              <label className="float-select view-select">
                <select aria-label="View" value={cameraMode === 'orbit' ? activeViewPreset ?? '' : ''} disabled={cameraMode !== 'orbit'} onChange={(event) => { if (event.target.value) viewportRef.current?.setViewPreset(event.target.value as ViewPreset) }}>
                  <option value="" disabled>View</option>
                  {VIEW_PRESETS.map(({ preset, label }) => <option key={preset} value={preset}>{label}</option>)}
                </select>
              </label>
            </div>
          </div>
          {/* Bottom-left: "Things in this room" (folded until clicked). The list is the old Scene
              panel's object tree (commit 68caea5), for this room only. A room's kind is picked
              when it is added (the "+" in "Your rooms"), not changed afterwards. */}
          <div className="floating-controls bottom-left">
            <div className="float-group things-in-room">
              <button className="float-button things-toggle" aria-expanded={thingsOpen} onClick={() => { setCatalogueSheetOpen(false); setThingsOpen((open) => !open) }}>
                Things in this room · {scene.objects.length + (scene.zones ?? []).length}{step === 2 && reactable.length > 0 && <em className="things-info-count">{withInfo} with info</em>}{pickedIds.length > 1 && <em className="things-picked-count">{pickedIds.length} picked</em>}<ChevronDown className={thingsOpen ? 'things-toggle-chevron open' : 'things-toggle-chevron'} size={16} strokeWidth={2.6} aria-hidden="true" />
              </button>
              {thingsOpen && <div className="tree-list">
                {scene.objects.length === 0 && (scene.zones ?? []).length === 0
                  ? <div className="empty-state">Your scene is quiet.<br /><span>Place an asset to begin.</span></div>
                  : buildThingsList(scene.objects, scene.zones ?? [], collapsedZoneIds).map((row) => {
                    if (row.kind === 'zone') {
                      const { zone } = row
                      return (
                        <div
                          key={zone.id}
                          className={['tree-item zone-row', row.zoneLines.some((line) => line.edge !== 'start') ? 'zone-nested' : '', zone.id === selectedZoneId ? 'selected' : '', dropTarget?.kind === 'zone' && dropTarget.id === zone.id ? 'drop-inside' : ''].filter(Boolean).join(' ')}
                          // a zone inside a zone sits one step further in, like a folder inside a folder
                          style={{ paddingLeft: row.depth * 14, '--row-indent': `${row.depth * 14}px` } as CSSProperties}
                          // a thing dragged onto a zone's row goes into that zone
                          onDragOver={(event) => {
                            if (!draggedId || zoneWrapping(scene.objects, scene.zones ?? [], draggedId)?.id === zone.id) return // already in it (an outer zone can still take a thing out of an inner one)
                            if (zoneChangeBlocked(scene.objects, scene.zones ?? [], draggedId, zone.id, zoneLockedForMe) || parentFixed(draggedId, null)) { if (dropTarget?.id === zone.id) setDropTarget(null); return }
                            event.preventDefault()
                            event.dataTransfer.dropEffect = 'move'
                            if (dropTarget?.id !== zone.id) setDropTarget({ kind: 'zone', id: zone.id, place: 'inside', zoneId: zone.id })
                          }}
                          onDragLeave={(event) => {
                            if (!event.currentTarget.contains(event.relatedTarget as Node | null) && dropTarget?.id === zone.id) setDropTarget(null)
                          }}
                          onDrop={(event) => {
                            event.preventDefault()
                            if (draggedId && dropTarget?.id === zone.id) applyRowDrop(draggedId, dropTarget)
                            endRowDrag()
                          }}
                        >
                          {renderZoneLines(row.zoneLines)}
                          <button
                            type="button"
                            className={row.open ? 'tree-fold open' : 'tree-fold'}
                            onClick={() => setCollapsedZoneIds((ids) => { const next = new Set(ids); if (next.has(zone.id)) next.delete(zone.id); else next.add(zone.id); return next })}
                            aria-expanded={row.open}
                            aria-label={row.open ? `Fold ${zone.name}` : `Open ${zone.name}`}
                          ><ChevronDown size={14} strokeWidth={2.6} /></button>
                          {/* tick zones (and things) then press Zone to wrap them in a bigger zone */}
                          {/* a locked zone can be opened (read-only) but not picked; a free zone has no things to pick */}
                          {zoneLockedForMe(zone) || !zone.objectIds?.length
                            ? <span className="tree-pick-spacer" />
                            : <input type="checkbox" className="tree-pick" checked={pickedZoneIds.includes(zone.id)} onChange={() => togglePickZone(zone.id)} aria-label={`Pick ${zone.name}`} title="Pick this zone's things, to put them inside a bigger zone" />}
                          <button className="tree-item-select" onClick={(event) => { if (!event.shiftKey) selectZone(zone.id); else if (!zoneLockedForMe(zone)) togglePickZone(zone.id) }}>
                            <span className="object-dot zone" /><span className="tree-name">{zone.name}</span>
                            {row.count > 0 && <span className="tree-count" title={`${row.count} inside this zone`}>{row.count}</span>}
                          </button>
                          {renderRowLock(zone, () => commit(zone.ownLock ? 'Unlocked a zone' : 'Locked a zone', toggleZoneOwnLock(project, scene.id, zone.id)))}
                        </div>
                      )
                    }
                    const { object } = row
                    return (
                      <div
                        key={object.id}
                        className={['tree-item', row.zoneId ? 'in-zone' : '', object.id === selectedId ? 'selected' : pickedIds.includes(object.id) ? 'picked' : '', object.id === draggedId ? 'dragging' : '', dropTarget?.id === object.id ? `drop-${dropTarget.place}` : ''].filter(Boolean).join(' ')}
                        style={{ paddingLeft: row.depth * 14, '--row-indent': `${row.depth * 14}px` } as CSSProperties}
                        // drag this row onto another thing to make it that thing's child; a locked thing can still change zones and order
                        draggable
                        title={teacherLocked(object) || object.ownLock ? 'Locked: drag it into or out of a zone, or up and down the list' : 'Drag onto a thing or a zone to put it inside, or between things to take it out'}
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = 'move'
                          event.dataTransfer.setData('application/x-vthere-thing', object.id) // not 'Files', so the file-drop guard leaves it alone
                          setDraggedId(object.id)
                        }}
                        onDragEnd={endRowDrag}
                        onDragOver={(event) => {
                          if (!draggedId) return
                          // top 30% of the row: the line above it; bottom 30%: the line below; the middle: inside it
                          const box = event.currentTarget.getBoundingClientRect()
                          const y = (event.clientY - box.top) / box.height
                          const zones = scene.zones ?? []
                          // the zone it would end up in: beside one of a zone's own things = that zone; inside a thing or anywhere else = none
                          const zoneFor = (place: RowDropPlace) => (place !== 'inside' && object.parentId === undefined && row.zoneId ? row.zoneId : null)
                          const ok = (place: RowDropPlace) => (place === 'inside' ? canNestUnder(scene.objects, draggedId, object.id) : canPlaceBeside(scene.objects, draggedId, object.id))
                            && !parentFixed(draggedId, place === 'inside' ? object.id : object.parentId ?? null)
                            && zoneChangeBlocked(scene.objects, zones, draggedId, zoneFor(place), zoneLockedForMe) === null
                          const wanted: RowDropPlace = y < 0.3 ? 'before' : y > 0.7 ? 'after' : 'inside'
                          // not allowed where the pointer is: try the other kind (e.g. over its own parent: only the lines)
                          const fallback: RowDropPlace = wanted === 'inside' ? (y < 0.5 ? 'before' : 'after') : 'inside'
                          const place = ok(wanted) ? wanted : ok(fallback) ? fallback : null
                          if (!place) { if (dropTarget?.id === object.id) setDropTarget(null); return } // no drop here: the browser shows "not allowed"
                          event.preventDefault() // lets the drop happen
                          event.dataTransfer.dropEffect = 'move'
                          if (dropTarget?.id !== object.id || dropTarget.place !== place) setDropTarget({ kind: 'object', id: object.id, place, zoneId: zoneFor(place) })
                        }}
                        onDragLeave={(event) => {
                          // leaving for one of the row's own buttons isn't leaving the row
                          if (!event.currentTarget.contains(event.relatedTarget as Node | null) && dropTarget?.id === object.id) setDropTarget(null)
                        }}
                        onDrop={(event) => {
                          event.preventDefault()
                          if (draggedId && dropTarget?.id === object.id) applyRowDrop(draggedId, dropTarget)
                          endRowDrag()
                        }}
                      >
                        {renderZoneLines(row.zoneLines)}
                        {/* tick to pick more than one thing, e.g. to wrap them in one zone; locked things too */}
                        <input type="checkbox" className="tree-pick" checked={pickedIds.includes(object.id)} onChange={() => togglePick(object.id)} aria-label={`Pick ${object.name}`} title="Pick more than one thing" />
                        <button className="tree-item-select" onClick={(event) => (event.shiftKey ? togglePick(object.id) : selectOnly(object.id))}>
                          <span className={`object-dot ${object.assetKind}`} /><span className="tree-name">{object.name}</span>
                          {/* step 2 (Add info): a tick once it has a fact card */}
                        </button>
                        {renderRowLock(object, () => commit(object.ownLock ? 'Unlocked a thing' : 'Locked a thing', toggleObjectOwnLock(project, scene.id, object.id)))}
                      </div>
                    )
                  })}
              </div>}
            </div>
          </div>

          {/* Bottom-right: zoom, walls, framing, and the settings menu opening above them */}
          <div className={cameraMenuOpen ? 'floating-controls bottom-right camera-menu-open' : 'floating-controls bottom-right'} ref={advancedMenuRef}>
            {/* what the last few edits did, docked right above the bar */}
            <ActionMessages messages={actionMessages.messages} />
            {advancedMenuOpen && (
              <div className="float-group float-menu">
                <span className="float-menu-label">Camera</span>
                <div className="float-segment">
                  <button className={cameraMode === 'orbit' ? 'active' : ''} onClick={() => setCameraMode('orbit')} title="Look around the room from outside">Orbit</button>
                  <button className={cameraMode === 'walk' ? 'active' : ''} onClick={() => setCameraMode('walk')} title="Walk around the room like a visitor (WASD)">Walk</button>
                </div>
                <span className="float-menu-label">Layout</span>
                <div className="float-segment">
                  <button className={layoutMode === 'single' ? 'active' : ''} onClick={() => { setLayoutMode('single'); setSingleViewOrthographic(false) }} title="One full-size perspective view">Single</button>
                  <button className={layoutMode === 'quad' ? 'active' : ''} onClick={() => setLayoutMode('quad')} title="Perspective + Top + Front + Right, all at once">Quad</button>
                </div>
                <span className="float-menu-label">Show</span>
                <div className="float-segment">
                  <button className={showOctaOrb ? 'active' : ''} onClick={() => setShowOctaOrb((value) => !value)} title="Show or hide OctaOrb">Orb</button>
                  <button className={showAxisIndicator ? 'active' : ''} onClick={() => setShowAxisIndicator((value) => !value)} title="Show or hide the axis indicator">Axes</button>
                  {/* FPS and draw calls are for the team, not students: dev builds only */}
                  {import.meta.env.DEV && <button className={showStats ? 'active' : ''} onClick={() => setShowStats((value) => !value)} title="Show or hide FPS and object count">Stats</button>}
                </div>
              </div>
            )}
            {/* the dark step notice: just above the controls below */}
            {placing ? (
              <div className="step-notice" role="status">
                Click the floor to place the {placing.asset.label}. Green fits; red is kept clear for a door. R / E to turn (hold to turn smoothly), Esc to cancel.
                <button onClick={() => setPlacing(null)} aria-label="Stop placing">×</button>
              </div>
            ) : pickedSpot ? (
              <div className="step-notice" role="status">
                Spot {spots.indexOf(pickedSpot) + 1}{pickedSpot.text ? ` · ${pickedSpot.text}` : ''}: {onPickedSpot
                  ? `pick something from the catalogue to swap the ${onPickedSpot.name}.`
                  : 'pick something from the catalogue to put here.'}
                <button onClick={() => setPickedSpotId(null)} aria-label="Let go of this spot">×</button>
              </div>
            ) : stepNotice && (
              <div className="step-notice" role="status">
                {stepNotice}
                <button onClick={() => setStepNotice(null)} aria-label="Dismiss">×</button>
              </div>
            )}
            <div className="float-group">
              <button className="float-button icon" disabled={cameraMode !== 'orbit'} onClick={() => viewportRef.current?.zoomBy(0.8)} title="Zoom in">+</button>
              <button className="float-button icon" disabled={cameraMode !== 'orbit'} onClick={() => viewportRef.current?.zoomBy(1.25)} title="Zoom out">−</button>
              {/* Snap: drags land on the floor grid, in 15° turns and 0.25 size steps */}
              <button
                type="button"
                role="switch"
                aria-checked={snapOn}
                className="float-button float-snap"
                onClick={() => setSnapOn((on) => !on)}
                title="Drags land on the floor grid while this is on"
              >
                <span className={snapOn ? 'object-panel-snap-track on' : 'object-panel-snap-track'}><span className="object-panel-snap-knob" /></span>
                Snap
              </button>
              <button className="float-button" onClick={() => setWalls(NEXT_WALL_CUT[walls])} title="Cut the room's walls down so you can see inside">Walls: {WALL_CUT_LABEL[walls]}</button>
              <button className="float-button" disabled={!selected || cameraMode !== 'orbit'} onClick={() => viewportRef.current?.focusSelected()} title="Frame the selected object"><LocateFixed size={15} strokeWidth={2.2} aria-hidden="true" /> Focus <kbd>F</kbd></button>
              <button className="float-button" disabled={cameraMode !== 'orbit'} onClick={() => viewportRef.current?.frameAll()} title="Frame the whole room">⛶ Whole room <kbd>H</kbd></button>
              <button className={advancedMenuOpen ? 'float-button icon active' : 'float-button icon'} onClick={() => setAdvancedMenuOpen((open) => !open)} title="View settings: camera, layout and overlays" aria-label="View settings" aria-expanded={advancedMenuOpen}><Settings size={17} /></button>
            </div>
            {/* only shown by the tablet/phone CSS when the room is narrow: opens the buttons above */}
            <div className="float-group camera-menu-toggle">
              <button className={cameraMenuOpen ? 'float-button icon active' : 'float-button icon'} onClick={() => setCameraMenuOpen((open) => !open)} title="Camera controls" aria-label="Camera controls" aria-expanded={cameraMenuOpen}><SlidersHorizontal size={17} /></button>
            </div>
          </div>
          </div>
          <div className="stage-footer">{cameraMode === 'walk' ? <><span><kbd>Drag</kbd> look around</span><span><kbd>WASD</kbd> walk</span><span><kbd>Click</kbd> select</span></> : <><span><kbd>Click</kbd> select</span><span><kbd>Drag</kbd> move / gizmo handle</span><span><kbd>Esc</kbd> clear selection</span></>}<span className="stage-footer-hint">{viewportHintText(cameraMode, true, shownGizmo)}</span></div>
        </section>
        {/* nothing picked when Zone was pressed: a bubble just above the button */}
        {zoneHintAt && (
          <div className="zone-hint" role="status" style={{ left: zoneHintAt.x, top: zoneHintAt.y }}>
            Select one or more things first (Shift-click to add more), then press Zone.
          </div>
        )}
        {/* the teacher sent the museum back: what they said, until it is sent again (Weian Ching) */}
        {sharing.reviewStatus === 'sent_back' && !playing && (
          sentBackOpen ? (
            <div className="sent-back-banner" role="status">
              <span className="sent-back-icon" aria-hidden="true"><AlertTriangle size={20} /></span>
              <div>
                <strong>{teacherName[0].toUpperCase()}{teacherName.slice(1)} sent this back</strong>
                {sharing.reviewGrade && <span className="sent-back-grade">Grade {sharing.reviewGrade}</span>}
                <p>{sharing.reviewComment || 'Make your changes, then send it again.'}</p>
              </div>
              <button onClick={() => setSentBackOpen(false)} aria-label="Hide the teacher's comment">×</button>
            </div>
          ) : (
            <button className="sent-back-chip" onClick={() => setSentBackOpen(true)}>Teacher's comment</button>
          )
        )}
        {/* clicking a thing opens the panel on the tab of the step being worked on; it slides open
            and shut (styles.css) and stays mounted while shut so it can slide */}
        {(panelObject || panelZone) && <aside className={[selected || selectedZone ? 'inspector-popup open' : 'inspector-popup', foldedPanelId !== null && foldedPanelId === (selectedId ?? selectedZoneId) ? 'folded' : ''].filter(Boolean).join(' ')} inert={!selected && !selectedZone}>
          {/* tablet portrait only (responsive.css): folds the bottom sheet down and up again */}
          <button type="button" className="sheet-handle" aria-label="Fold the panel down or open it" onClick={() => setFoldedPanelId((id) => (id !== null && id === (selectedId ?? selectedZoneId) ? null : selectedId ?? selectedZoneId))}><GripHorizontal size={22} aria-hidden="true" /></button>
          {panelZone ? (
            <ZonePanel
              key={`${panelZone.id}:${panelZone.name}`} // a fresh name box after a save or an undo
              name={panelZone.name}
              around={(() => {
                // what it holds, as the list shows it (zoneNesting): the zones inside it first, as in
                // the prototype, then every thing in it, children of its things included
                const nesting = zoneNesting(scene.objects, scene.zones ?? [])
                const held = nesting.holds(panelZone)
                return [
                  ...nesting.innerOf(panelZone.id).map((zone) => ({ id: zone.id, name: zone.name, isZone: true })),
                  ...scene.objects.filter((object) => held.has(object.id)).map((object) => ({ id: object.id, name: object.name })),
                ]
              })()}
              size={panelZone.size ? zoneSizeInfo(panelZone.size) : null}
              canBigger={zoneSteps.bigger !== null}
              canSmaller={zoneSteps.smaller !== null}
              locked={zoneLocked}
              onUnlock={panelZone.ownLock && !teacherLocked(panelZone) ? () => commit('Unlocked a zone', toggleZoneOwnLock(project, scene.id, panelZone.id)) : undefined}
              onRename={renameSelectedZone}
              onBigger={() => { if (zoneSteps.bigger) resizeSelectedZone(zoneSteps.bigger) }}
              onSmaller={() => { if (zoneSteps.smaller) resizeSelectedZone(zoneSteps.smaller) }}
              onRemove={removeSelectedZone}
              onClose={() => setSelectedZoneId(null)}
              onPickThing={selectOnly}
              onPickZone={selectZone}
              onMakeSomethingHappen={makeZoneReaction}
            />
          ) : panelObject && (
          // the panel only shows things and calls back; every action below decides what happens
          <ObjectPanel
            // a fresh panel for each thing, as when it used to unmount between selections
            key={panelObject.id}
            object={{
              id: panelObject.id,
              name: panelObject.name,
              kind: panelObject.assetKind,
              position: panelObject.transform.position,
              rotation: panelObject.transform.rotation.map(radToDeg) as Vec3,
              scale: panelObject.transform.scale,
            }}
            step={step}
            onStepChange={(n) => openTab(n as EditStep)}
            onClose={() => { setSelectedId(null); setGizmoMode('select') }}
            tool={gizmoMode === 'select' || (selectedSpot !== null && gizmoMode === 'move') ? null : gizmoMode}
            onToolChange={setGizmoMode}
            onRotateBy={(degrees) => {
              const [x, y, z] = panelObject.transform.rotation
              updateSelected({ rotation: [x, degToRad(wrapDegrees(radToDeg(y) + degrees)), z] })
            }}
            onExactChange={(field, value) => {
              updateSelected({ [field]: field === 'rotation' ? value.map((degrees) => degToRad(wrapDegrees(degrees))) as Vec3 : value })
            }}
            snap={snapOn}
            onSnapChange={setSnapOn}
            onCopy={duplicateSelected}
            onRemove={deleteSelected}
            locked={selectedLocked}
            onUnlock={selected?.ownLock && !teacherLocked(selected) ? () => commit('Unlocked a thing', toggleObjectOwnLock(project, scene.id, selected.id)) : undefined}
            onSpot={selectedSpot ?? undefined}
            rules={(project.rules ?? []).filter((rule) => rule.objectId === panelObject.id)}
            onAddRule={addRule}
            onUpdateRule={updateRuleById}
            onRemoveRule={removeRuleById}
            onRuleDone={() => { endReactionStep(); showToast(`Saved ${panelObject.name}'s reaction`, 'saved') }} // picks save as they go, but only Done says so; the next reaction gets its own undo step
            makeFirst={makeFirst?.objectId === selectedId ? makeFirst.key : undefined} // selectedId is state, so no ref read
            makeFirstZone={makeFirst?.objectId === selectedId ? makeFirst.zoneId : undefined} // the zone a zone-panel request starts on
            onTryRule={tryReaction}
            onMakeFirstHandled={() => setMakeFirst(null)}
            roomName={scene.name}

            roomCards={scene.objects.flatMap((object) => {
              const card = findCard(project, object) // every fact card in this room, for "Which card?"
              return card ? [{ id: card.attachment.id, title: card.attachment.presentation.title || object.name }] : []
            })}

            roomVideos={scene.objects.flatMap((object) => (object.attachments ?? []).flatMap((item) =>
              item.kind === 'video' ? [{ id: item.id, title: mediaChoices.find((media) => media.assetId === item.assetId)?.label ?? object.name }] : []))} // every video in this room, for "Which video?"

            roomZones={(scene.zones ?? []).map((zone) => ({ id: zone.id, title: zone.name }))} // every zone in this room, for "Which zone?"
            
            textAssets={project.textAssets}
            infoCard={cardInputFor(project, panelObject)}
            infoCardId={findCard(project, panelObject)?.attachment.id}
            cardTasks={project.missionBrief?.cardTasks}
            mediaChoices={mediaChoices}
            onUploadMedia={async (file) => {
              const added = await addLocalMediaFile(file)
              return 'error' in added ? added : choiceFor(added)
            }}
            onRemoveMedia={(assetId) => {
              void removeLocalMedia(assetId)
              showToast('Removed from the library')
            }}
            onAddMediaLink={(url) => {
              const added = addLocalMediaLink(url, 'editor')
              if ('error' in added) return added
              showToast('Link sent to your teacher to approve', 'saved')
              return choiceFor(added)
            }}
            video={videoFor(panelObject, mediaLibrary)}
            onSaveVideo={(assetId) => {
              const result = saveObjectVideo(project, scene.id, panelObject.id, assetId)
              if (!result.ok) return result.error
              commit('Saved a video', result.project) // its message says it was saved
              return null
            }}
            onRemoveVideo={() => { commit('Removed a video', removeObjectVideo(project, scene.id, panelObject.id)) }}
            onSaveCard={(input) => {
              const result = saveObjectInfoCard(project, scene.id, panelObject.id, input)
              if (!result.ok) return result.error
              commit('Saved an info card', result.project) // its message says it was saved
              return null
            }}
            onRemoveCard={() => { commit('Removed an info card', removeObjectCard(project, scene.id, panelObject.id)) }}
          />
          )}
        </aside>}
      </div>
      {/* the catalogue slides down out of the way on steps 2-3 so the room grows into its space,
          and back up on step 1 (styles.css, .catalogue-slot); it stays mounted so it can slide */}
      {/* phone landscape only (responsive.css): tapping outside the catalogue sheet closes it */}
      {step === 1 && catalogueSheetOpen && <button type="button" className="catalogue-sheet-scrim" aria-label="Close the catalogue" onClick={() => setCatalogueSheetOpen(false)} />}
      <div className={[step === 1 ? 'catalogue-slot' : 'catalogue-slot closed', catalogueSheetOpen ? 'sheet-open' : ''].filter(Boolean).join(' ')} inert={step !== 1}>
      <div className="catalogue-clip">
      <section className="catalogue" data-tour="catalogue">
        <div className="catalogue-head">
          <h2>Catalogue</h2>
            <div className="catalogue-types" role="tablist">
              {catalogueCategories.map((item)=>{
               /* wait for asset panel assistance on moving over? const selected = item.id=== category*/
                  const selected = item.id ===category
                  const classes =['chip']
                  if(item.tone) classes.push(`tone-${item.tone}`)
                  if(selected) classes.push('is-selected')
                  return (
                    <button
                    className={classes.join(' ')}
                    key ={item.label}
                    role="tab"
                    title={`${item.label}`}
                    onClick={()=>setCategory(item.id)}
                    >{item.label}</button>
                  )
              })}
              {/* one Zone button, not a tab: wraps the picked things in a zone */}
              <button type="button" className="chip tone-zone" data-tour="zones-chip" onClick={(event) => wrapInZone(event.currentTarget)} title="Wrap the things you picked in a zone">
                <ZoneDomeIcon size={22} />Zone
              </button>
            </div>
            <div role="tabpanel">
              {/**add no items found part here */}
                <label className="catalogue-search">
                  <Search size={18} aria-hidden="true" />
                  <input aria-label="Search assets" placeholder="dinosaur, lamp, sign…" value={assetQuery} onChange={(event) => setAssetQuery(event.target.value)} />
                </label>
                <div className="catalogue-list" ref={catalogueListRef} onClick={() => setCatalogueSheetOpen(false)}>
                  {shownAssets.map((asset, index) => {
                    const Icon = catalogueIcons[asset.kind] ?? Box
                    return (
                    <button className={placing?.asset.assetId === asset.assetId ? 'asset-card is-placing' : 'asset-card'} aria-pressed={placing?.asset.assetId === asset.assetId} key={asset.assetId} disabled={asset.unavailable} title={asset.unavailable ? asset.detail : undefined} onClick={() => placeFromCatalogue(asset)}>
                      <span className={`asset-tile ${catalogueTileColours[index % catalogueTileColours.length]}`}><Icon size={20} strokeWidth={1.75} /></span>
                      <span className="asset-copy"><strong>{asset.label}</strong><small>{asset.detail}</small></span>
                      {isUserAsset(asset.assetId)
                        ? (() => {
                            const uses = countAssetUses(project, asset.assetId)
                            return (
                              <span
                                className={uses > 0 ? 'icon-button in-use' : 'icon-button'}
                                aria-disabled={uses > 0}
                                title={uses > 0 ? `In use by ${uses} object${uses === 1 ? '' : 's'} - delete ${uses === 1 ? 'it' : 'them'} to remove this asset` : 'Remove imported asset'}
                                onClick={(event) => { event.stopPropagation(); void deleteUserAsset(asset) }}
                              >×</span>
                            )
                          })()
                        : <span className="add-symbol">+</span>}
                    </button>
                    )
                  })}
                  {packNotice && <div className="asset-empty">{packNotice.lines.join(' ')} <button type="button" className="float-button" onClick={reloadPacks}>Try again</button></div>}
                  {shownAssets.length === 0 && <div className="asset-empty">{assetQuery.trim() ? 'No approved assets match this search.' : 'Nothing in this tab yet. Try another tab.'}</div>}
                </div>
            </div>
        </div>
      </section>
      </div>
      </div>
      </>}
      {tutorialOpen && (
        <KickoffTutorial
          onClose={closeTutorial}
          // Show me around: close the tips (which also opens the brief), make sure the catalogue
          // is up (Step 1), then light up the editor one part at a time
          onShowAround={() => { closeTutorial(); goToStep(1); setTourOpen(true) }}
          reactionsOk={reactionsOk}
        />
      )}
      {tourOpen && !tutorialOpen && !playing && <SpotlightTour onClose={closeTour} stops={tourStops(reactionsOk)} />}
      {/* the Zones tip sits on the catalogue, which is only up on Step 1 */}
      {zonesTipOpen && step === 1 && !tutorialOpen && !tourOpen && !playing && (
        <ZonesTip
          onClose={closeZonesTip}
          onTry={tryZoneOnThing}
          tryOn={zoneTryTarget ? zoneTryTarget.name.toLowerCase() : null} // the button reads "Try it on the display case"
          recommended={zonesOk}
        />
      )}
      {/* never over the kick-off tutorial or while playing */}
      {reactionsTipOpen && !tutorialOpen && !playing && (
        <ReactionsTip onClose={closeReactionsTip} onMakeFirst={makeFirstReaction} recommended={reactionsOk} />
      )}
    </main>
  )
}

const radToDeg = (radians: number) => radians * (180 / Math.PI)
const degToRad = (degrees: number) => degrees * (Math.PI / 180)

const wrapDegrees = (degrees: number) => ((degrees % 360) + 360) % 360

// the card on an object as the form's input, or null when it has none
// a library entry as a picker choice for the object panel
const choiceFor = (entry: LocalMediaEntry) => ({ assetId: entry.id, kind: entry.kind, label: entry.label, status: entry.approval })

// the object's video, named from the library (or plainly "Video" if it is not in this browser)
const videoFor = (object: SceneObject, library: readonly LocalMediaEntry[]) => {
  const video = findVideo(object)
  if (!video) return null
  return { attachmentId: video.id, assetId: video.assetId, label: library.find((entry) => entry.id === video.assetId)?.label ?? 'Video' }
}

const cardInputFor = (project: ProjectData, object: SceneObject): CardInput | null => {
  const card = findCard(project, object)
  if (!card || card.attachment.presentation.mode !== 'card') return null
  const { title, media, autoCloseMs, fields, taskId, inRoom } = card.attachment.presentation
  return {
    title: title ?? '',
    body: card.meta?.content ?? '',
    ...(media ? { media } : {}),
    ...(autoCloseMs !== undefined ? { autoCloseMs } : {}),
    ...(fields && taskId ? { fields, taskId } : {}),
    ...(inRoom ? { inRoom } : {}),
  }
}

/*
 * The top-left of the editor: the cube (back to the home page), the project button
 * ("Dinosaur museum / Room 1 · Entrance hall") and the "Your rooms" popup it opens, in four tabs:
 *   - ROOMS: the rooms map, five cells in a plus. The LOBBY is the middle one: visitors start
 *     there and every other room has one door, to it. "You're here" marks the room being edited.
 *     Tap a room to go there, tap "+" to add one ("What kind of room?" then lists the kinds on
 *     offer: roomKinds; for a student, only the kinds the teacher turned on), or DRAG a room onto
 *     another cell to move it (onto a room = the two swap). Under the map, for the room you are
 *     in: which side it is on (or "Make it the lobby"), its name, and "Remove room" (after a
 *     "Remove?" check; never the lobby or the only room).
 *   - STYLE: the wall and floor style of the room you are in (saved; the viewport swaps the
 *     textures straight away).
 *   - MUSIC: background music, one track for every room or one per room, plus volume.
 *   - TOUR: the room's tour spots in the order Play's "Tour spots" visits them, each on or off
 *     (saved on the room; editor/tourStops.ts).
 * HOW A ROOM REMEMBERS ITS SIDE: each scene stores its cell on the rooms map (SceneData.layout;
 * see editor/roomLayout.ts).
 * MUSIC: each room's track and volume (saved on the room, SceneData.music; played in Play by
 *   runtime/useRoomMusic.ts). "Same music in every room" saves a pick to every room at once.
 */
interface RoomPopupProps {
  project: ProjectData
  // the kinds of room a "+" offers (EditorPage decides: the teacher's kinds for a student)
  roomKinds: EnvironmentDefinition[]
  // true when roomKinds are the teacher's pick, for the note under them
  fromTeacher: boolean
  // go to (start editing) another room
  onSelectScene: (sceneId: string) => void
  // add a room of this kind in this empty cell of the map, staying in the current one
  onAddRoom: (cell: RoomCell, kind: EnvironmentDefinition) => void
  onDeleteRoom: (sceneId: string) => void
  onRenameRoom: (sceneId: string, name: string) => void
  // change a room's wall and/or floor style
  onSetSurfaces: (sceneId: string, change: Partial<RoomSurfaces>) => void
  // change the lighting mood of this room (one undo step)
  onSetLight: (sceneId: string, light: LightMood) => void
  // put a ceiling over this room, or open it to a painted sky (one undo step)
  onSetSky: (sceneId: string, sky: RoomSky) => void
  // save the background music of these rooms (one undo step)
  onSetMusic: (sceneIds: string[], music: RoomMusic) => void
  // the "New" badge, and the press that clears it
  showNew: boolean
  onNewSeen: () => void
  // move a room to another cell of the map (a room already there swaps with it)
  onMoveRoomTo: (sceneId: string, cell: RoomCell) => void
  // save a room's tour stops: order and on/off
  onSetTour: (sceneId: string, tour: TourStopSetting[]) => void
}

// Fits the room box; the project file itself allows up to 200 characters.
const ROOM_NAME_MAX = 40
// the map has five cells, so five rooms at most
const MAX_ROOMS = 5

const ORIGIN: RoomCell = { x: 0, z: 0 }
const isOrigin = (cell: RoomCell | undefined) => !!cell && cell.x === 0 && cell.z === 0
// The map is fixed: the five allowed cells, the origin in the middle of a 3x3 grid and one cell on each side.
const MAP_CELLS: { cell: RoomCell; words: string }[] = [
  { cell: ORIGIN, words: 'in the middle' },
  ...ROOM_SIDES.map((side) => ({ cell: cellBeside(ORIGIN, side), words: { north: 'at the top', east: 'on the right', south: 'at the bottom', west: 'on the left' }[side] })),
]
const placeOf = (cell: RoomCell) => ({ gridRow: cell.z + 2, gridColumn: cell.x + 2 })
const cellKey = (cell: RoomCell) => `${cell.x},${cell.z}`
// the side picker: North, South, East, West
const SIDE_CHOICES: { side: RoomSide; label: string }[] = [
  { side: 'north', label: 'North' }, { side: 'south', label: 'South' }, { side: 'east', label: 'East' }, { side: 'west', label: 'West' },
]
const sideOf = (cell: RoomCell | undefined): RoomSide | undefined =>
  cell ? ROOM_SIDES.find((side) => cellKey(cellBeside(ORIGIN, side)) === cellKey(cell)) : undefined

type RoomsTab = 'rooms' | 'style' | 'music' | 'tour'
const ROOMS_TABS: { id: RoomsTab; label: string }[] = [
  { id: 'rooms', label: 'Rooms' }, { id: 'style', label: 'Style' }, { id: 'music', label: 'Music' }, { id: 'tour', label: 'Tour' },
]

// The background tracks are in content/roomMusic.ts. Picking one saves it on the room (played in Play)
// and plays a short preview, which stops by itself after this long
const PREVIEW_SECONDS = 12

// swatch colour per room kind, in library order (the same colours as template setup's room chips)
const KIND_TONES = ['blue', 'green', 'peach', 'lilac', 'rose', 'sky']
const kindTone = (environmentId: string) => KIND_TONES[Math.max(0, environmentLibrary.findIndex((env) => env.id === environmentId)) % KIND_TONES.length]

// a room being dragged on the map: where the pointer started, how far it has gone, and the cell under it
type RoomDrag = { sceneId: string; pointerId: number; startX: number; startY: number; dx: number; dy: number; moved: boolean; over: RoomCell | null }
// how far (px) a press must travel before it counts as a drag rather than a tap
const DRAG_START = 6

function SceneRoomPopUp({ project, roomKinds, fromTeacher, onSelectScene, onAddRoom, onDeleteRoom, onRenameRoom, onSetSurfaces, onSetLight, onSetSky, onSetMusic, showNew, onNewSeen, onMoveRoomTo, onSetTour }: RoomPopupProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [tab, setTab] = useState<RoomsTab>('rooms')
  // the empty cell whose "+" was tapped, waiting on "What kind of room?"; null when not adding
  const [addingAt, setAddingAt] = useState<{ cell: RoomCell; words: string } | null>(null)
  // The current room's name while it is being edited; null when not renaming.
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  // the room waiting on its "Remove?" check, or null
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  // the map cell a room was just added in, for the note under the map
  const [justAdded, setJustAdded] = useState<{ cell: RoomCell; words: string } | null>(null)
  const [drag, setDrag] = useState<RoomDrag | null>(null)
  // a drag ends in a click on the same button; this swallows it
  const swallowClickRef = useRef(false)
  // "Same music in every room": while on, a pick is saved to every room. It shows on when every
  // room has the same music as the pop-up opens, so it reads right after a reload
  const everyRoomSame = project.scenes.every((room) => isSameMusic(room.music ?? NO_MUSIC, project.scenes[0].music ?? NO_MUSIC))
  const [sameMusic, setSameMusic] = useState(everyRoomSame)
  const [mood, setMood] = useState<MusicMood | null>(null)
  // the track whose preview is playing, or null; one preview at a time
  const [previewing, setPreviewing] = useState<string | null>(null)
  const previewRef = useRef<{ audio: HTMLAudioElement; timer: number } | null>(null)
  const stopPreview = useCallback(() => {
    const current = previewRef.current
    if (current) {
      current.audio.pause()
      window.clearTimeout(current.timer)
    }
    previewRef.current = null
    setPreviewing(null)
  }, [])
  const startPreview = (trackId: string, volume: RoomMusic['volume']) => {
    stopPreview()
    const url = musicUrl(trackId)
    if (!url) return
    const audio = new Audio(url)
    audio.volume = MUSIC_LEVEL[volume]
    audio.play().catch(() => setPreviewing(null)) // a blocked or missing file just shows as not playing
    previewRef.current = { audio, timer: window.setTimeout(stopPreview, PREVIEW_SECONDS * 1000) }
    setPreviewing(trackId)
  }
  // closing the pop-up (any way) or leaving the Music tab stops the preview; so does leaving the editor
  const closePopup = useCallback(() => {
    stopPreview()
    setIsOpen(false)
  }, [stopPreview])
  useEffect(() => () => {
    previewRef.current?.audio.pause()
    if (previewRef.current) window.clearTimeout(previewRef.current.timer)
  }, [])
  const anchorRef = useRef<HTMLDivElement>(null)
  // the cube goes home: /teacher for a teacher, /student for a student (the same rule as sign-in)
  const { role, admin } = useSession()
  const home = role ? homePath(role, admin) : '/'

  // Escape, or a click anywhere outside, closes it
  useEffect(() => {
    if (!isOpen) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && closePopup()
    const onPointer = (event: PointerEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) closePopup()
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [isOpen, closePopup])

  // "Room 2 · Fossil lab": numbered in visit order
  const labelOf = (sceneId: string) => {
    const index = project.scenes.findIndex((scene) => scene.id === sceneId)
    return `Room ${index + 1} · ${project.scenes[index].name}`
  }
  const current = project.scenes.find((scene) => scene.id === project.activeSceneId) ?? project.scenes[0]
  const lobby = roomAt(project, ORIGIN)
  const currentCell = roomCell(project, current)
  const currentIsLobby = isOrigin(currentCell)
  const currentSide = sideOf(currentCell)

  // The name saves on blur (Enter blurs too), so it runs once; Escape marks the edit cancelled first.
  // An empty name keeps the old one (onRenameRoom ignores it).
  const nameCancelledRef = useRef(false)
  const saveName = () => {
    if (nameDraft !== null && !nameCancelledRef.current) onRenameRoom(current.id, nameDraft)
    nameCancelledRef.current = false
    setNameDraft(null)
  }

  // this room's music (saved on it); a pick goes to every room while "Same music" is on
  const sound = current.music ?? NO_MUSIC
  const setSound = (change: Partial<RoomMusic>) =>
    onSetMusic(sameMusic ? project.scenes.map((room) => room.id) : [current.id], { ...sound, ...change })
  // saved on the room itself; a style name the buttons do not know shows as the default
  const surfaces = current.surfaces ?? DEFAULT_ROOM_SURFACES
  const styleOf = (value: string): RoomStyle => (ROOM_STYLE_OPTIONS as readonly string[]).includes(value) ? value as RoomStyle : 'Style 1'
  const stops = tourStopsFor(project, current)

  const addRoom = (kind: EnvironmentDefinition) => {
    if (!addingAt) return
    onAddRoom(addingAt.cell, kind)
    setJustAdded(addingAt)
    setAddingAt(null)
  }
  const goTo = (sceneId: string) => {
    if (sceneId !== current.id) onSelectScene(sceneId)
    setAddingAt(null)
    setJustAdded(null)
    setConfirmDeleteId(null)
    setNameDraft(null)
  }
  const moveRoom = (sceneId: string, cell: RoomCell) => {
    onMoveRoomTo(sceneId, cell)
    setAddingAt(null)
    setJustAdded(null)
  }
  const deleteRoom = (sceneId: string) => {
    onDeleteRoom(sceneId)
    setConfirmDeleteId(null)
    setAddingAt(null)
    setJustAdded(null)
  }

  // DRAG a room: press, move past DRAG_START, let go over another cell. The cell under the
  // pointer is found from its data-cell.
  const cellUnder = (x: number, y: number): RoomCell | null => {
    const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-cell]')
    if (!target?.dataset.cell) return null
    const [cx, cz] = target.dataset.cell.split(',').map(Number)
    return { x: cx, z: cz }
  }
  const startDrag = (event: ReactPointerEvent<HTMLButtonElement>, sceneId: string) => {
    if (event.button !== 0) return
    setDrag({ sceneId, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, dx: 0, dy: 0, moved: false, over: null })
  }
  const moveDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!drag || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    const moved = drag.moved || Math.hypot(dx, dy) > DRAG_START
    if (moved && !drag.moved) event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ ...drag, dx, dy, moved, over: moved ? cellUnder(event.clientX, event.clientY) : null })
  }
  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!drag || drag.pointerId !== event.pointerId) return
    if (drag.moved) {
      swallowClickRef.current = true
      const from = roomCell(project, project.scenes.find((scene) => scene.id === drag.sceneId) ?? current)
      if (drag.over && (!from || cellKey(from) !== cellKey(drag.over))) moveRoom(drag.sceneId, drag.over)
    }
    setDrag(null)
  }

  // one cell of the map: a room (tap to go there, drag to move it) or a dashed "+"
  const mapCell = ({ cell, words }: (typeof MAP_CELLS)[number]) => {
    const key = cellKey(cell)
    const place = placeOf(cell)
    const room = roomAt(project, cell)
    const isDropTarget = !!drag?.moved && drag.over !== null && cellKey(drag.over) === key && drag.sceneId !== room?.id
    if (room) {
      const here = room.id === current.id
      const dragging = !!drag?.moved && drag.sceneId === room.id
      const classes = ['rooms-cell', 'rooms-cell-room', here && 'is-here', isOrigin(cell) && 'is-lobby', dragging && 'is-dragging', isDropTarget && 'is-drop-target'].filter(Boolean).join(' ')
      return (
        <button
          key={key}
          type="button"
          data-cell={key}
          className={classes}
          style={{ ...place, ...(dragging && drag ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` } : {}) }}
          onPointerDown={(event) => startDrag(event, room.id)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={() => setDrag(null)}
          onClick={() => {
            if (swallowClickRef.current) { swallowClickRef.current = false; return }
            goTo(room.id)
          }}
          title={here ? `${labelOf(room.id)} (you're here). Drag to move it.` : `Go to ${labelOf(room.id)}. Drag to move it.`}
          aria-current={here ? 'location' : undefined}
        >
          {here && <span className="rooms-here-badge" aria-hidden="true"><User size={11} strokeWidth={3} /></span>}
          <span className="rooms-cell-name">{room.name}</span>
          {isOrigin(cell) && <span className="rooms-lobby-badge">Lobby</span>}
        </button>
      )
    }
    const addWords = `Add a room ${words}`
    const picking = addingAt !== null && cellKey(addingAt.cell) === key
    const full = project.scenes.length >= MAX_ROOMS
    return (
      <button
        key={key}
        type="button"
        data-cell={key}
        className={['rooms-cell', 'rooms-cell-add', picking && 'picking', isDropTarget && 'is-drop-target'].filter(Boolean).join(' ')}
        style={place}
        disabled={full}
        onClick={() => { setJustAdded(null); setAddingAt(picking ? null : { cell, words }) }}
        title={addWords}
        aria-label={addWords}
        aria-pressed={picking}
      >
        <Plus size={18} />
      </button>
    )
  }
  const justAddedRoom = justAdded ? roomAt(project, justAdded.cell) : undefined

  // the tour: move a stop up or down, or switch it on/off, then save the whole list
  const moveStop = (index: number, step: -1 | 1) => {
    const target = index + step
    if (target < 0 || target >= stops.length) return
    const next = [...stops]
    ;[next[index], next[target]] = [next[target], next[index]]
    onSetTour(current.id, tourSettings(next))
  }
  const switchStop = (index: number) =>
    onSetTour(current.id, tourSettings(stops.map((stop, at) => at === index ? { ...stop, on: !stop.on } : stop)))
  // the number each stop shows: its place among the stops that are on (0 = off)
  let onCount = 0
  const stopNumbers = stops.map((stop) => (stop.on ? ++onCount : 0))
  const stopNote = (stop: (typeof stops)[number]) =>
    stop.on ? (stop.explore ? 'Added with the exhibit · faces it' : 'Nothing to explore yet · faces it') : 'Switched off · skipped'

  const subtitle = {
    rooms: 'Tap + to add a room. Drag a room to move it.',
    style: 'How the room you are in looks.',
    music: sameMusic ? 'Music for every room.' : 'Music for the room you are in.',
    tour: 'Where the tour stops, in order.',
  }[tab]
  const tracks = MUSIC_TRACKS.filter((track) => !mood || track.mood === mood)

  return (
    <div className="rooms-anchor" ref={anchorRef}>
      <Link to={home} className="rooms-home" title="Back to home"><VectorSpaceMark size={34} /></Link>{/* THE LOGO: back to the home page (the editor saves as you go, so nothing is lost) */}
      <button type="button" className="rooms-trigger" data-tour="rooms" onClick={() => { if (showNew) onNewSeen(); if (isOpen) closePopup(); else { setSameMusic(everyRoomSame); setIsOpen(true) } }} aria-expanded={isOpen}>{/* THE BUTTON: project name, then which room is being edited; opens "Your rooms" */}
        <span className="rooms-trigger-text">
          <strong>{project.name}</strong>
          <span className="rooms-trigger-room">
            <DoorOpen size={14} /> {labelOf(current.id)}{project.scenes.length > 1 ? ` (${project.scenes.length} rooms)` : ''} <ChevronDown size={14} />
            {showNew && <span className="rooms-new-badge">New</span>}
          </span>
        </span>
      </button>
      {isOpen && (
        <div className="rooms-popup" role="dialog" aria-label="Your rooms">
          <div className="rooms-head">{/* TITLE and close */}
            <div>
              <h2 className="rooms-title">Your rooms</h2>
              <p className="rooms-sub">{subtitle}</p>
            </div>
            <button type="button" className="rooms-close" onClick={closePopup} title="Close"><X size={16} /></button>
          </div>
          <div className="rooms-tabs" role="tablist" aria-label="Your rooms">{/* TABS */}
            {ROOMS_TABS.map((item) => (
              <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? 'rooms-tab is-on' : 'rooms-tab'} onClick={() => { if (item.id !== 'music') stopPreview(); setTab(item.id) }}>
                {item.label}
              </button>
            ))}
          </div>

          {tab === 'rooms' && (
            <>
              <div className={drag?.moved ? 'rooms-grid is-dragging' : 'rooms-grid'}>{/* THE MAP: always the same five cells; the lobby is the middle one */}
                {MAP_CELLS.map(mapCell)}
              </div>
              <div className="rooms-legend">
                <span><span className="rooms-legend-here"><User size={10} strokeWidth={3} /></span> You're here</span>
                <span><span className="rooms-legend-lobby" /> Lobby: visitors start here</span>
                <span className="rooms-legend-count">{project.scenes.length} of {MAX_ROOMS} rooms</span>
              </div>
              {/* WHAT KIND: after a "+", the kinds of room on offer; picking one adds the room there */}
              {addingAt && (
                <div className="rooms-kinds" role="group" aria-label="What kind of room?">
                  <div className="rooms-kinds-head">
                    <h3>What kind of room?</h3>
                    <button type="button" className="rooms-kinds-cancel" onClick={() => setAddingAt(null)}>Cancel</button>
                  </div>
                  {roomKinds.length === 0 ? (
                    <p className="rooms-sub">{fromTeacher ? "Your teacher hasn't turned on any room types to add." : 'There are no kinds of room to pick from yet.'}</p>
                  ) : (
                    <div className="rooms-kinds-list">
                      {roomKinds.map((kind) => (
                        <button key={kind.id} type="button" className="rooms-kind" onClick={() => addRoom(kind)}>
                          <span className={`rooms-kind-swatch tone-${kindTone(kind.id)}`} />
                          <span>
                            <strong>{kind.name}</strong>
                            {/* most descriptions only repeat the name, so those are left out */}
                            {kind.description && kind.description !== kind.name && <small>{kind.description}</small>}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="rooms-kinds-note">{fromTeacher ? 'Only rooms your teacher picked. ' : ''}A door appears on the shared wall.</p>
                </div>
              )}
              {/* WHERE the room you are in is: a side of the lobby, or the lobby itself */}
              {!addingAt && !currentIsLobby && (
                <div className="rooms-where">
                  <span className="rooms-where-label">{current.name} is on the</span>
                  <div className="rooms-where-row">
                    <div className="rooms-sides" role="group" aria-label={`Which side ${current.name} is on`}>
                      {SIDE_CHOICES.map(({ side, label }) => (
                        <button key={side} type="button" className={currentSide === side ? 'rooms-side is-on' : 'rooms-side'} aria-pressed={currentSide === side} onClick={() => moveRoom(current.id, cellBeside(ORIGIN, side))}>
                          {label}
                        </button>
                      ))}
                    </div>
                    <button type="button" className="rooms-make-lobby" onClick={() => moveRoom(current.id, ORIGIN)}>Make it the lobby</button>
                  </div>
                </div>
              )}
              {/* NAME and REMOVE the room you are in (never the lobby or the only room), after a "Remove?" check */}
              {!addingAt && (confirmDeleteId === current.id ? (
                <div className="rooms-delete confirm">
                  <span>
                    Remove {current.name}
                    {current.objects.length > 0 ? ` and its ${current.objects.length} thing${current.objects.length === 1 ? '' : 's'}` : ''}?
                  </span>
                  <button type="button" className="rooms-delete-yes" onClick={() => deleteRoom(current.id)}>Remove</button>
                  <button type="button" className="rooms-delete-no" onClick={() => setConfirmDeleteId(null)}>Keep</button>
                </div>
              ) : (
                <div className="rooms-name-row">
                  <input
                    className="rooms-name"
                    aria-label="Room name"
                    value={nameDraft ?? current.name}
                    maxLength={ROOM_NAME_MAX}
                    onFocus={(event) => { nameCancelledRef.current = false; setNameDraft(current.name); event.target.select() }}
                    onChange={(event) => setNameDraft(event.target.value)}
                    onBlur={saveName}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.currentTarget.blur()
                      if (event.key === 'Escape') { event.stopPropagation(); nameCancelledRef.current = true; event.currentTarget.blur() }
                    }}
                  />
                  <button
                    type="button"
                    className="rooms-remove"
                    disabled={currentIsLobby || project.scenes.length === 1}
                    onClick={() => setConfirmDeleteId(current.id)}
                    title={currentIsLobby ? 'Visitors start in the lobby, so it stays. Make another room the lobby to remove this one.' : `Remove ${current.name}`}
                  >
                    Remove room
                  </button>
                </div>
              ))}
              {!addingAt && (
                <p className="rooms-note">
                  {justAdded && justAddedRoom
                    ? `${justAddedRoom.name} was added ${justAdded.words}. Tap it to start building there.`
                    : currentIsLobby
                      ? `${current.name} is in the middle, so every room has a door to it. To move a room, open it or drag it.`
                      : lobby
                        ? 'Each room has one door, to the lobby in the middle.'
                        : 'No room is in the middle yet. Make a room the lobby so visitors know where to start.'}
                </p>
              )}
            </>
          )}

          {tab === 'style' && (
            <div className="rooms-section">{/* STYLE of the room you are in: saved on the room, and the viewport swaps the textures straight away */}
              <div className="rooms-section-head">
                <House size={18} />
                <h3>Room style · {current.name}</h3>
              </div>
              <div className="rooms-style-row">
                <span className="rooms-choice-label">Sky</span>
                <div className="rooms-style-options">
                  {ROOM_SKIES.map((choice) => {
                    const on = (current.sky ?? DEFAULT_SKY) === choice.id
                    return (
                      <button key={choice.id} type="button" className={on ? 'rooms-style is-on' : 'rooms-style'} aria-pressed={on} title={choice.hint} onClick={() => onSetSky(current.id, choice.id)}>
                        <span className={`rooms-swatch rooms-swatch-${choice.swatch}`} aria-hidden="true" />
                        {choice.label}
                      </button>
                    )
                  })}
                </div>
              </div>
              {(['walls', 'floor'] as const).map((part) => (
                <div key={part} className="rooms-style-row">
                  <span className="rooms-choice-label">{part === 'walls' ? 'Walls' : 'Floor'}</span>
                  <div className="rooms-style-options">
                    {ROOM_STYLE_CHOICES[part].map((choice) => {
                      const on = styleOf(surfaces[part]) === choice.style
                      return (
                        <button key={choice.style} type="button" className={on ? 'rooms-style is-on' : 'rooms-style'} aria-pressed={on} onClick={() => onSetSurfaces(current.id, { [part]: choice.style })}>
                          <span className={`rooms-swatch rooms-swatch-${choice.swatch}`} aria-hidden="true" />
                          {choice.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
              <div className="rooms-style-row">
                <span className="rooms-choice-label">Lighting</span>
                <div className="rooms-style-options">
                  {LIGHT_MOODS.map((mood) => {
                    const on = (current.light ?? DEFAULT_LIGHT_MOOD) === mood.id
                    return (
                      <button key={mood.id} type="button" className={on ? 'rooms-style is-on' : 'rooms-style'} aria-pressed={on} title={mood.hint} onClick={() => onSetLight(current.id, mood.id)}>
                        <span className={`rooms-swatch rooms-swatch-${mood.swatch}`} aria-hidden="true" />
                        {mood.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'music' && (
            <div className="rooms-section">{/* BACKGROUND MUSIC: saved on the room, played in Play */}
              <div className="rooms-section-head">
                <Music size={18} />
                <h3>Background music · {sameMusic ? 'All rooms' : current.name}</h3>
              </div>
              <div className="rooms-switch-row">
                <span id="rooms-same-music">Same music in every room</span>
                <button type="button" role="switch" aria-checked={sameMusic} aria-labelledby="rooms-same-music" className={sameMusic ? 'rooms-switch is-on' : 'rooms-switch'} onClick={() => {
                  // turning it on gives every room this room's music; off keeps each room's music as it is
                  if (!sameMusic) onSetMusic(project.scenes.map((room) => room.id), sound)
                  setSameMusic(!sameMusic)
                }}><span /></button>
              </div>
              <div className="rooms-moods" role="group" aria-label="Mood">
                <button type="button" className={mood === null ? 'rooms-mood is-on' : 'rooms-mood'} aria-pressed={mood === null} onClick={() => setMood(null)}>All</button>
                {MUSIC_MOODS.map((item) => (
                  <button key={item} type="button" className={mood === item ? 'rooms-mood is-on' : 'rooms-mood'} aria-pressed={mood === item} onClick={() => setMood(item)}>{item}</button>
                ))}
              </div>
              <div className="rooms-tracks">
                {!mood && (
                  <button type="button" className={sound.track === null ? 'rooms-track is-on' : 'rooms-track'} aria-pressed={sound.track === null} onClick={() => { setSound({ track: null }); stopPreview() }}>
                    <span className="rooms-track-dot is-silent" aria-hidden="true" />
                    <span><strong>No music</strong><small>Silence</small></span>
                  </button>
                )}
                {tracks.map((track) => (
                  <button key={track.id} type="button" className={sound.track === track.id ? 'rooms-track is-on' : 'rooms-track'} aria-pressed={sound.track === track.id} title={previewing === track.id ? 'Stop the preview' : 'Pick and hear a preview'} onClick={() => {
                    setSound({ track: track.id })
                    if (previewing === track.id) stopPreview()
                    else startPreview(track.id, sound.volume)
                  }}>
                    <span className="rooms-track-dot" aria-hidden="true">{previewing === track.id ? <Square size={11} fill="currentColor" /> : <Play size={12} fill="currentColor" />}</span>
                    <span><strong>{track.name}</strong><small>{track.mood} · {track.length}</small></span>
                  </button>
                ))}
              </div>
              <div className="rooms-choice">
                <span className="rooms-choice-label">Volume</span>
                <div className="rooms-choice-options">
                  {MUSIC_VOLUMES.map((option) => (
                    <button key={option} type="button" className={`rooms-choice-option ${option === sound.volume ? 'rooms-choice-on' : ''}`} aria-pressed={option === sound.volume} onClick={() => { setSound({ volume: option }); if (previewRef.current) previewRef.current.audio.volume = MUSIC_LEVEL[option] }}>
                      {option}
                    </button>
                  ))}
                </div>
              </div>
              <p className="rooms-foot">From VThere sound packs: {MUSIC_PACKS.join(', ')}</p>
            </div>
          )}

          {tab === 'tour' && (
            <div className="rooms-section">{/* TOUR: this room's stops, in order, each on or off (saved on the room) */}
              {stops.length === 0 ? (
                <p className="rooms-sub">No exhibits in {current.name} yet. Add one from the Exhibits tab and it joins the tour.</p>
              ) : (
                <ol className="rooms-stops">
                  {stops.map((stop, index) => (
                    <li key={stop.object.id} className={stop.on ? 'rooms-stop' : 'rooms-stop is-off'}>
                      <span className="rooms-stop-number" aria-hidden="true">{stop.on ? stopNumbers[index] : '–'}</span>
                      <span className="rooms-stop-text">
                        <strong>{stop.object.name}</strong>
                        <small>{stopNote(stop)}</small>
                      </span>
                      <button type="button" className="rooms-stop-move" disabled={index === 0} onClick={() => moveStop(index, -1)} title={`Visit ${stop.object.name} earlier`} aria-label={`Visit ${stop.object.name} earlier`}><ChevronUp size={16} /></button>
                      <button type="button" className="rooms-stop-move" disabled={index === stops.length - 1} onClick={() => moveStop(index, 1)} title={`Visit ${stop.object.name} later`} aria-label={`Visit ${stop.object.name} later`}><ChevronDown size={16} /></button>
                      <button type="button" role="switch" aria-checked={stop.on} aria-label={`Stop at ${stop.object.name}`} className={stop.on ? 'rooms-switch is-on' : 'rooms-switch'} onClick={() => switchStop(index)}><span /></button>
                    </li>
                  ))}
                </ol>
              )}
              <p className="rooms-note">The tour visits each exhibit in this room in order, facing it, starting at 1. Change the order or switch stops off here.</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
