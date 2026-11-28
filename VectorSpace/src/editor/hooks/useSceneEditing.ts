/**
 * @file        useSceneEditing.ts
 * @author      Sherman Goh Wee Hao (editor operations, scene and object edits),
 *              Chloe Lau Rey En (move/scale commits, interaction rules),
 *              Goh Pin Kai (rotate commit, environment and start view)
 * @date        2026-10-12
 * @extracted   2026-10-12 by Sherman Goh Wee Hao, from src/pages/EditorPage.tsx
 * @brief       Every edit the editor makes to the active scene, as one undoable step each.
 *
 * @responsibility
 * Turns a UI gesture into an editorOperations/ruleEditorOperations call and sends the
 * result through commit (or runCommand for transforms): environment, add,
 * transform, rename, asset id, delete, duplicate, reparent, indent/outdent, visible,
 * enabled, reactions (add, edit, remove) and new scene.
 *
 * @inputs
 * The project, active scene and selection, plus commit, runCommand and setSelectedId.
 *
 * @outputs
 * One function per gesture; EditorPage hands them to the panels as props.
 *
 * @boundary
 * Undo/redo live in useEditorHistory. Nothing here saves; autosave reacts to the
 * project changing.
 *
 * @documentation
 * https://github.com/gsherman01/Project5_Team17_DoReMi-yaki/wiki/Application-Shell-and-Routing
 */
import { DEFAULT_ROOM_SURFACES } from '../../content/roomSurfaces'
import { DEFAULT_LIGHT_MOOD, DEFAULT_SKY } from '../../content/roomLighting'
import { ProjectData, type EnvironmentDefinition, type RoomSurfaces, type LightMood, type RoomSky, type RoomMusic, type RoomCell, type TourStopSetting, SceneData, SceneObject, makeScene } from '../../project/model'
import { AssetDefinition } from '../../content/assets'
import {
  createEditorObject,
  createEditorScene,
  duplicateEditorObject,
  moveEditorObjectCommand,
  removeEditorObject,
  removeEditorScene,
  renameEditorObject,
  reparentEditorObject,
  rotateEditorObjectAboutPivotCommand,
  rotateEditorObjectCommand,
  scaleEditorObjectCommand,
  selectEditorScene,
  setEditorObjectAssetId,
  setEditorObjectEnabled,
  setEditorObjectVisible,
  transformEditorObjectCommand,
  updateEditorScene,
  updateEditorTransform,
  type EditorCommandBuilder,
} from '../editorOperations'
import { addEditorRule, removeEditorRule, updateEditorRule, type ReactionChoice, type ReactionWhen } from '../ruleEditorOperations' // any-trigger add + edit for the reaction pickers
import { grandparentId, previousSibling } from '../sceneTree'
import { freeCell, isAllowedCell, roomAt, roomCell, withLobby } from '../roomLayout'
import { unlockNewObjects } from '../teacherTools'

type SceneEditingInputs = {
  project: ProjectData
  scene: SceneData
  selected: SceneObject | null
  setSelectedId: (id: string | null) => void
  commit: (label: string, next: ProjectData) => void
  runCommand: (build: EditorCommandBuilder) => unknown
  // true for an object may not move, turn, resize, delete or re-parent; absent = nothing is locked
  isLocked?: (objectId: string) => boolean
  // called instead of the edit when it hits a locked object
  onLocked?: (object: SceneObject) => void
  // true for a object may turn and resize but not move; absent = nothing is pinned
  isPinned?: (objectId: string) => boolean
  // called instead of the move when it hits a pinned thing
  onPinned?: (object: SceneObject) => void
}

export function useSceneEditing({ project, scene, selected, setSelectedId, commit, runCommand, isLocked, onLocked, isPinned, onPinned }: SceneEditingInputs) {
  // refuses an edit to a locked object, and says so; true when the edit may go ahead
  const allowed = (objectId: string) => {
    if (!isLocked?.(objectId)) return true
    const object = scene.objects.find((item) => item.id === objectId)
    if (object) onLocked?.(object)
    return false
  }
  // refuses a move of a pinned thing, and says so; true when it may move
  const movable = (objectId: string) => {
    if (!isPinned?.(objectId)) return true
    const object = scene.objects.find((item) => item.id === objectId)
    if (object) onPinned?.(object)
    return false
  }
  const setEnvironment = (environmentId: string) => {
    commit('Changed the room', updateEditorScene(project, project.activeSceneId, { environmentId }).project)
  }
  const addObject = (asset: AssetDefinition, at?: [number, number, number], replaceId?: string, turn = 0) => {
    const start = replaceId && allowed(replaceId) ? removeEditorObject(project, scene.id, replaceId).project : project
    const result = createEditorObject(start, scene.id, asset.kind, asset.assetId)
    let next = result.project
    const made = result.objectId ? next.scenes.find((item) => item.id === scene.id)?.objects.find((item) => item.id === result.objectId) : undefined
    if (at && made) {
      next = updateEditorTransform(next, scene.id, made.id, { position: [at[0], made.transform.position[1], at[2]] }).project
    }
    // turned while it was being placed (R in the editor): it stands that way
    if (turn && made) {
      const [x, y, z] = made.transform.rotation
      next = updateEditorTransform(next, scene.id, made.id, { rotation: [x, y + turn, z] }).project
    }
    commit(replaceId ? 'Swapped a thing' : 'Added a thing', next)
    setSelectedId(result.objectId ?? null)
  }
  const updateSelected = (changes: Partial<SceneObject['transform']>) => {
    if (!selected || !allowed(selected.id)) return
    // a pinned thing keeps its place: drop a position change, keep the rest
    if (changes.position && !movable(selected.id)) {
      const { position: _kept, ...rest } = changes
      changes = rest
      if (Object.keys(changes).length === 0) return
    }
    const builder = transformEditorObjectCommand(scene.id, selected.id, changes)
    if (builder) runCommand(builder)
  }
  const moveObject = (id: string, position: [number, number, number]) => {
    if (!allowed(id) || !movable(id)) return
    runCommand(moveEditorObjectCommand(scene.id, id, position))
  }
  const scaleObject = (id: string, scale: [number, number, number]) => {
    if (!allowed(id)) return
    runCommand(scaleEditorObjectCommand(scene.id, id, scale))
  }
  const rotateObject = (id: string, rotation: [number, number, number], position?: [number, number, number]) => {
    if (!allowed(id)) return
    // turning about an off-centre pivot would shift a pinned thing, so it turns in place
    runCommand(position && !isPinned?.(id)
      ? rotateEditorObjectAboutPivotCommand(scene.id, id, rotation, position)
      : rotateEditorObjectCommand(scene.id, id, rotation))
  }
  const renameSelected = (name: string) => {
    if (!selected) return
    commit('Renamed a thing', renameEditorObject(project, scene.id, selected.id, name).project)
  }
  const setSelectedAssetId = (assetId: string) => {
    if (!selected) return
    commit("Changed a thing's model", setEditorObjectAssetId(project, scene.id, selected.id, assetId).project)
  }
  const deleteSelected = () => {
    if (!selected || !allowed(selected.id)) return
    commit('Removed a thing', removeEditorObject(project, scene.id, selected.id).project)
    setSelectedId(null)
  }
  const duplicateSelected = () => {
    if (!selected) return
    const result = duplicateEditorObject(project, scene.id, selected.id)
    // a copy of a locked thing is the copier's own, so it comes out unlocked
    commit('Copied a thing', unlockNewObjects(project, result.project, scene.id))
    setSelectedId(result.objectId ?? null)
  }
  const reparentObjectTo = (objectId: string, parentId: string | null) => {
    if (!allowed(objectId)) return
    commit('Moved a thing in the list', reparentEditorObject(project, scene.id, objectId, parentId).project)
  }
  const indentObject = (objectId: string) => {
    const target = previousSibling(scene.objects, objectId)
    if (target) reparentObjectTo(objectId, target.id)
  }
  const outdentObject = (objectId: string) => {
    const object = scene.objects.find((item) => item.id === objectId)
    if (object?.parentId === undefined) return
    reparentObjectTo(objectId, grandparentId(scene.objects, objectId))
  }
  const setSelectedVisible = (value: boolean) => {
    if (!selected) return
    commit('Showed or hid a thing', setEditorObjectVisible(project, scene.id, selected.id, value).project)
  }

  // removes one interaction rule by its id as one undoable step
  const removeRuleById = (ruleId: string) => {
    commit('Removed a reaction', removeEditorRule(project, ruleId).project)
  }

  // adds a reaction with any WHEN to the selected object as one undoable step; returns its id, or null if nothing is selected
  const addRule = (when: ReactionWhen, choice: ReactionChoice, ruleId?: string): string | null => {
    if (!selected) return null
    const result = addEditorRule(project, scene.id, selected.id, when, choice, ruleId)
    commit('Added a reaction', result.project) // one undo removes the reaction (and its message, if any)
    return result.ruleId // lets the Reactions tab track the saved reaction it just made
  }

  // changes a saved reaction's WHEN and THEN in place as one undoable step
  const updateRuleById = (ruleId: string, when: ReactionWhen, choice: ReactionChoice) => {
    commit('Changed a reaction', updateEditorRule(project, ruleId, when, choice).project) // picks on one reaction fold into one undo step (useEditorHistory)
  }

  const setSelectedEnabled = (value: boolean) => {
    if (!selected) return
    commit('Turned a thing on or off', setEditorObjectEnabled(project, scene.id, selected.id, value).project)
  }
  // Rooms from before the map existed have no stored cell: store the one roomCell infers
  // (or a free one), so it stays put; part of the caller's undo step.
  const withStoredCell = (from: ProjectData, room: SceneData): ProjectData =>
    room.layout ? from : updateEditorScene(from, room.id, { layout: roomCell(from, room) ?? freeCell(from) }).project

  // Adds a room of the selected environment in an empty cell of the rooms map (one of the
  // five allowed cells)
  const addScene = (cell: RoomCell, environment: EnvironmentDefinition) => {
    // after a delete, scenes.length + 1 can name a scene that still exists, so skip taken ids
    let number = project.scenes.length + 1
    while (project.scenes.some((item) => item.id === `scene-${number}`)) number += 1
    // pin the first room where the map shows it, so adding at the origin can't move it
    const base = project.scenes[0] ? withStoredCell(project, project.scenes[0]) : project
    if (!isAllowedCell(cell) || roomAt(base, cell)) return
    // a new room starts with the music of the room it was added from (so "Same music in every room" stays true)
    const room = { ...makeScene(`scene-${number}`, environment.name), environmentId: environment.id, layout: cell, ...(scene.music ? { music: scene.music } : {}) }
    // createScene makes the new scene active; switch back in the same undo step
    commit('Added a room', selectEditorScene(createEditorScene(base, room).project, scene.id).project)
  }
  const renameScene = (sceneId: string, name: string) => {
    const trimmed = name.trim()
    const current = project.scenes.find((item) => item.id === sceneId)
    if (!trimmed || !current || current.name === trimmed) return
    commit('Renamed a room', updateEditorScene(project, sceneId, { name: trimmed }).project)
  }
  // Changes a room's wall and/or floor style (from "Your rooms"); the other one keeps its style.
  const setSceneSurfaces = (sceneId: string, change: Partial<RoomSurfaces>) => {
    const current = project.scenes.find((item) => item.id === sceneId)
    if (!current) return
    const surfaces: RoomSurfaces = { ...DEFAULT_ROOM_SURFACES, ...current.surfaces, ...change }
    commit('Changed the walls and floor', updateEditorScene(project, sceneId, { surfaces }).project)
  }
  // Changes a room's lighting mood (from "Your rooms" > Style).
  const setSceneLight = (sceneId: string, light: LightMood) => {
    const current = project.scenes.find((item) => item.id === sceneId)
    if (!current || (current.light ?? DEFAULT_LIGHT_MOOD) === light) return
    commit('Changed the lighting', updateEditorScene(project, sceneId, { light }).project)
  }
  // Puts a ceiling over a room, or opens it to a painted sky (from "Your rooms" > Style).
  const setSceneSky = (sceneId: string, sky: RoomSky) => {
    const current = project.scenes.find((item) => item.id === sceneId)
    if (!current || (current.sky ?? DEFAULT_SKY) === sky) return
    commit(sky === 'ceiling' ? 'Added the ceiling' : 'Changed the sky', updateEditorScene(project, sceneId, { sky }).project)
  }
  // Saves the background music of these rooms (one room, or every room for "Same music in every room").
  const setRoomMusic = (sceneIds: string[], music: RoomMusic) => {
    let next = project
    for (const sceneId of sceneIds) {
      const room = next.scenes.find((item) => item.id === sceneId)
      if (!room || (room.music?.track === music.track && room.music?.volume === music.volume)) continue
      next = updateEditorScene(next, sceneId, { music }).project
    }
    if (next !== project) commit('Change room music', next)
  }
  // Moves a room to another cell of the rooms map (dragged there, a side picked, or "Make it
  // the lobby" = the middle). A room already there swaps into the moved room's old cell, so the
  // map never loses a room and the middle is never left empty.
  const moveRoomTo = (sceneId: string, cell: RoomCell) => {
    if (!isAllowedCell(cell)) return
    // store every room's cell first: an implicit or missing one could move on its own otherwise
    let next = project
    for (const room of project.scenes) next = withStoredCell(next, next.scenes.find((item) => item.id === room.id) ?? room)
    const moving = next.scenes.find((item) => item.id === sceneId)
    if (!moving?.layout) return
    const from = moving.layout
    if (from.x === cell.x && from.z === cell.z) return
    const there = roomAt(next, cell)
    // a room swapped out of the map's five cells would vanish from it, so only swap into an allowed cell
    if (there && !isAllowedCell(from)) return
    next = updateEditorScene(next, sceneId, { layout: cell }).project
    if (there) next = updateEditorScene(next, there.id, { layout: from }).project
    // the lobby moved out to an empty cell: another room takes the middle, so the rooms stay joined
    next = withLobby(next, sceneId)
    commit('Moved a room in the list', next)
  }
  // Saves a room's tour stops: their order and which are on.
  const setSceneTour = (sceneId: string, tour: TourStopSetting[]) => {
    if (!project.scenes.some((item) => item.id === sceneId)) return
    commit('Changed the tour', updateEditorScene(project, sceneId, { tour }).project)
  }
  const removeScene = (sceneId: string) => {
    if (project.scenes.length === 1) return
    // store every room's cell first (as moveRoomTo does), so none moves on its own
    let next = project
    for (const room of project.scenes) next = withStoredCell(next, next.scenes.find((item) => item.id === room.id) ?? room)
    // the lobby removed: another room takes the middle, so the rooms stay joined (one undo step)
    next = withLobby(removeEditorScene(next, sceneId).project)
    commit('Deleted a room', next)
    setSelectedId(null)
  }

  return {
    setEnvironment, addObject, updateSelected, moveObject, scaleObject, rotateObject,
    renameSelected, setSelectedAssetId, deleteSelected, duplicateSelected, reparentObjectTo,
    indentObject, outdentObject, setSelectedVisible, addRule, updateRuleById, removeRuleById,
    setSelectedEnabled, addScene, removeScene, renameScene, setSceneSurfaces, setSceneLight, setSceneSky, setRoomMusic,
    moveRoomTo, setSceneTour,
  }
}
