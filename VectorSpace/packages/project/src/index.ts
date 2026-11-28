/**
 * @file       index.ts
 * @project    Spatial Experience Builder
 * @author     Sherman Goh Wee Hao
 * @author     Weian Ching
 * @author     Goh Pin Kai
 * @author     Daniel Tee
 * @author     Chloe Lau Rey En
 * @date       2026-09-13
 * @reviewed   2026-11-25
 * @brief      Canonical shared project, scene, object, and transform model.
 *
 * @responsibility
 * Defines renderer-independent project data and creates safe default and
 * cloned project values for editor, serializer, and runtime consumers.
 *
 * @inputs
 * AssetKind and object index values for makeObject(); ids and names for makeScene().
 *
 * @outputs
 * Typed project structures, defaultProject(), cloneProject(), makeScene(), and makeObject().
 *
 * @members
 * Objects and rooms: AssetKind, TransformData, SceneObject, SceneData, ProjectData,
 * EnvironmentDefinition, environmentLibrary, findEnvironment, CameraPose,
 * RoomSurfaces, RoomMusic, LightMood, RoomSky, RoomCell, SuggestedSpot, TourStopSetting.
 * Zones and rules: ZoneShape, ZoneDefinition, ActionSpec, InteractionRule.
 * Audio: ChannelId, AudioAssetMeta, AudioSettings, defaultAudioSettings.
 * Attachments and cards: MediaKind, AssetRefKind, Attachment (audio/text/image/video),
 * CardMedia, MediaViewState, MediaViewProps, TextFormat, TextStyle, TextPresentation,
 * TextAssetMeta, CardField, CardTask.
 * Mission brief: MissionTodo, MissionRule, MissionBrief, BriefTips, emptyMissionBrief.
 * Factories: defaultProject, cloneProject, makeScene, makeObject.
 * Re-exported: attachment lookup (./attachments), attachment capabilities
 * (./capabilities), triggers (./triggers), and zone sizes (./zoneSizes).
 *
 * @boundary
 * This file is the package's only entry point: package.json declares
 * `"exports": "./src/index.ts"` as a single string, so anything consumers need
 * must be re-exported here.
 *
 * @copyright  Copyright (C) 2026 DigiPen Institute of Technology.
 *             Reproduction or disclosure of this file or its contents without the
 *             prior written consent of DigiPen Institute of Technology is prohibited.
 *
 * @documentation
 * Larger system guide: https://github.com/gsherman01/Project5_Team17_DoReMi-yaki/wiki/Project-Serialization
 */
/****************************************************************************************************/

import type { ZoneSize } from './zoneSizes' // used by ZoneDefinition below

// Single-entry package (package.json "exports" is one string), so the
// attachment lookup helpers must be re-exported here to be importable.
export { assetRefForAttachment, collectAttachments, findAttachment } from './attachments'
export type { AttachmentHostRef, AttachmentLocation } from './attachments'
export { getAttachmentCapabilities, listAttachmentCapabilities } from './capabilities'
export type {
  ActionParamSpec, AttachmentActionDescriptor, AttachmentCapabilities, AttachmentCapabilityKey,
  AttachmentEventDescriptor, CapabilityStatus,
} from './capabilities'

// shared reaction trigger list (labels, follow-ups, built or not) for the editor pickers and runtime
export { TRIGGERS, WHEN_PICKER, isTriggerName, triggerLabel } from './triggers'
export type { TriggerFollowUp, TriggerInfo, TriggerName, TriggerStatus } from './triggers'

// zone sizes and wrap maths for the Zone panel, wrap action and serializer
export { ZONE_SIZES, domeFitAcross, isZoneSize, smallestFittingSize, wrapFootprint, zoneRadius, zoneSizeInfo, zoneSizeSteps } from './zoneSizes'
export type { FloorRect, WrapFootprint, ZoneSize, ZoneSizeInfo } from './zoneSizes'

export type AssetKind = 'cube' | 'sphere' | 'cylinder' | 'model'

export interface TransformData {
  position: [number, number, number]
  rotation: [number, number, number]
  scale: [number, number, number]
}

export interface SceneObject {
  id: string
  name: string
  assetId: string
  assetKind: AssetKind
  visible: boolean
  enabled: boolean
  // absent = top-level object; must reference an object in the same scene, no cycles
  parentId?: string
  transform: TransformData
  // absent in files written before attachments existed; left undefined (not
  // backfilled) to keep files small — attachments live on their host so
  // delete/duplicate/undo carry them automatically
  attachments?: Attachment[]
  // absent = fall back to colorFor(assetKind)'s shape-based default. A hex color
  // (e.g. 0x4ea7a0) that overrides the primitive material for just this object,
  // without needing a new AssetKind or touching asset resolution.
  color?: number
  // Set by the teacher on a template (template setup, "Lock things"): a student can't move,
  // turn, resize or delete it. Absent = not locked; the teacher can always change it.
  locked?: boolean
  // Set with the padlock on its row in Things in this room: whoever is building locked it so it
  // can't be knocked out of place. Unlike `locked`, they can unlock it again. Absent = not locked.
  ownLock?: boolean
}

/**
* `procedural` environments are created directly in the app. 
* `glb` environments are loaded from a URL. 
* Procedural environments are used as temporary placeholders until 
* the final environment assets are approved. 
* This allows loading, orbit mode, and walk mode to be tested now.
 */
export type EnvironmentKind = 'procedural' | 'glb'

export interface EnvironmentDefinition {
  id: string
  name: string
  kind: EnvironmentKind
  description: string
  proceduralId?: string
  url?: string
}

export interface CameraPose {
  position: [number, number, number]
  target: [number, number, number]
}

export const environmentLibrary: EnvironmentDefinition[] = [
    {
    id: 'env-empty',
    name: 'Empty',
    kind: 'procedural',
    proceduralId: 'empty',
    description: 'a blank scene.',
  },
  // `url` for these is relative to the app's src/ — the app bundles src/env/*.glb and
  // resolves it to the built file. The ids stay the same
  // when a room's model is updated, so saved projects keep their rooms.
  {
    id: 'env-classroom',
    name: 'Classroom',
    kind: 'glb',
    url: 'env/classroom.glb',
    description: 'Classroom',
  },
  {
    id: 'env-exhibition',
    name: 'Exhibition',
    kind: 'glb',
    url: 'env/exhibition.glb',
    description: 'Exhibition',
  },
  {
    id: 'env-museum',
    name: 'Museum',
    kind: 'glb',
    url: 'env/museum.glb',
    description: 'Museum',
  },
  {
    id: 'env-highlight-exhibit',
    name: 'Highlight Exhibit',
    kind: 'glb',
    url: 'env/highlight_exhibit.glb',
    description: 'Highlight Exhibit',
  },
]

export const defaultEnvironmentId =
  environmentLibrary.find((item) => item.proceduralId === 'empty')?.id ?? environmentLibrary[0].id

export const findEnvironment = (environmentId: string): EnvironmentDefinition =>
  environmentLibrary.find((item) => item.id === environmentId) ??
  environmentLibrary.find((item) => item.id === defaultEnvironmentId) ??
  environmentLibrary[0]

export const defaultCameraPose = (): CameraPose => ({ position: [7, 5.5, 8], target: [0, 0.7, 0] })

/**
 * A volume the WHEN→DO runtime tests occupancy against, to turn "someone walked
 * in here" into an event. Zones are spatial, so they belong to a scene; rules,
 * which reference them, belong to the project.
 */
export type ZoneShape =
  | { kind: 'box'; size: [number, number, number] }
  | { kind: 'sphere'; radius: number }

export interface ZoneDefinition {
  id: string
  name: string
  shape: ZoneShape
  position: [number, number, number]
  // same contract as SceneObject.attachments; a zone attachment has no
  // transform of its own — the zone's position and shape apply
  attachments?: Attachment[]
  // 'hotspot': a visible marker visitors click to open the zone's info card.
  // Absent = an ordinary invisible trigger zone, as in every save before hotspots.
  marker?: 'hotspot'
  objectIds?: string[] // things this zone wsraps; absent = a free zone (older saves, audio demo)
  zoneIds?: string[] // zones inside this one (its objectIds also lists every thing in them); absent = none
  size?: ZoneSize // Small / Medium / Big / Extra big; shape.radius always matches it
  locked?: boolean // a teacher's zone: students can't rename, resize or delete it
  ownLock?: boolean // locked with its row's padlock by whoever is building; they can unlock it again
}

/**
 * One DO action a rule asks for. `params` carries arguments a bare kind string
 * could not — a componentId for showPanel, an assetId for playAudio.
 */
export interface ActionSpec {
  kind: string
  params?: Record<string, unknown>
}

/**
 * An authored WHEN→DO rule. Field names mirror the backend's interaction_rules
 * columns so the record round-trips without translation; objectId is optional
 * for the same reason its column is nullable — a sceneStart rule names no object.
 */
export interface InteractionRule {
  id: string
  objectId?: string
  zoneId?: string
  triggers: string[]
  // Extra detail for the WHEN that a trigger name cannot hold, e.g. { cardId } = which card's close fires it.
  // Optional, so saves made before this field existed still load unchanged.
  triggerParams?: Record<string, unknown>
  actions: ActionSpec[]
  priority?: number
  firstTimeOnly?: boolean // "How often: First time": fires once per Play run; absent = every time, like older saves
  delaySeconds?: number // "Wait first": seconds between the WHEN and the THEN (0-30); absent = straight away
}

export interface SceneData {
  id: string
  name: string
  objects: SceneObject[]
  environmentId: string
  startCamera: CameraPose
  // absent in files written before zones existed; the serializer backfills to []
  zones?: ZoneDefinition[]
  // Cell on the rooms map: x grows east, z grows south. Absent on scenes made before
  // the map existed; the editor treats an unplaced first scene as the origin.
  layout?: RoomCell
  // Wall and floor style picked in "Your rooms" defaults to the model looks
  surfaces?: RoomSurfaces
  // Background music picked in "Your rooms" > Music, played in Play. Absent = no music
  music?: RoomMusic
  // Lighting mood picked in "Your rooms" > Style (content/roomLighting.ts). Absent = bright
  light?: LightMood
  // What is above the room in Play, picked in "Your rooms" > Style: a ceiling, or a painted sky
  // (content/roomLighting.ts). Absent = a ceiling
  sky?: RoomSky
  // Numbered spots the teacher suggests on the floor ("Put an exhibit here"); students see
  // them while they build. Absent = none. Their number is their place in this list.
  spots?: SuggestedSpot[]
  // Tour spots in this room, in the order Play visits them, each on or off (in tour rab under the rooms management UI)
  tour?: TourStopSetting[]
}

export interface TourStopSetting {
  objectId: string
  on: boolean
}

export interface SuggestedSpot {
  id: string
  position: [number, number, number]
  text: string
}

export interface RoomSurfaces {
  walls: string
  floor: string
}

/** A room's background music: a track id from content/roomMusic.ts (null = no music), and how loud. */
export interface RoomMusic {
  track: string | null
  volume: 'Quiet' | 'Normal' | 'Loud'
}

/** A room's lighting: even daylight, cosy evening lamps, or a dim room with spotlit exhibits. */
export type LightMood = 'bright' | 'warm' | 'dramatic'

/** What is above a room: a ceiling, or one of the painted skies. */
export type RoomSky = 'ceiling' | 'day' | 'sunset' | 'night'

export interface RoomCell {
  x: number
  z: number
}

/** A mix group with its own volume and mute. The four below always exist; a project may add custom ids. */
export type ChannelId = 'bgm' | 'sfx' | 'narration' | 'ambient' | (string & {})

/**
 * Authored presettings for one audio asset, stored on the project. Core
 * playback fields only — see https://github.com/gsherman01/Project5_Team17_DoReMi-yaki/wiki/Audio-System for the
 * full field set (spatial, captions, loop points, etc.) not yet implemented.
 */
export interface AudioAssetMeta {
  assetId: string
  name: string
  channel: ChannelId
  volume: number
  loop: boolean
}

export interface AudioSettings {
  master: number
  channels: Record<ChannelId, { volume: number; muted: boolean }>
}

/**
 * The media kinds the attachment model can bind to a host. Every kind now has
 * an Attachment shape: audio and text from the start, image and video added
 * for info cards (docs/handover/info-card-and-media-overview.md, Step 0).
 */
export type MediaKind = 'audio' | 'image' | 'video' | 'text'

/** What AssetRef.kind widens to: a placeable primitive/model or a media kind. */
export type AssetRefKind = AssetKind | MediaKind

export type TextFormat = 'plain' | 'markdown-lite'

/**
 * fontFamily names a role, never a font file or URL, so an author cannot pull
 * in remote type; the app maps roles to real fonts. Colours are validated as
 * hex so styling cannot smuggle a css url() (text-system.md section 4).
 */
export interface TextStyle {
  fontFamily?: 'body' | 'heading' | 'mono'
  sizePx?: number
  color?: string
  background?: string
  align?: 'left' | 'center' | 'right'
}

/**
 * One piece of a teacher's info card task (see CardTask): either the
 * teacher's own words (locked) or a spot the student fills in. On a student's
 * card the filled-in answer is `value`.
 */
export interface CardField {
  key: string
  label: string      // locked: the teacher's words; a question: the question; a blank: empty
  locked?: boolean   // the teacher's text, which a student cannot change
  prompt?: string    // the hint shown in an empty blank or answer box
  value?: string     // the student's answer (on the student's card only)
}

/**
 * An info card the teacher wants students to complete, set in the mission
 * brief. 'blanks': a passage with gaps, its fields in reading order (locked
 * words and blanks). 'prompts': pointers or questions, one unlocked field each.
 */
export interface CardTask {
  id: string
  title: string
  kind: 'blanks' | 'prompts'
  fields: CardField[]
  objectId?: string   // the thing in the template the teacher suggests this card for
  inRoom?: boolean    // a card started from this task begins as a sign in the room
}

/**
 * How a text attachment is shown. 'panel' is the plain pop-up and 'card' is
 * the info card (title, text, one media slot). 'label', 'surface' and
 * 'dialogue' are reserved names that nothing renders yet; they stay so saves
 * that already use them keep loading.
 */
export interface TextPresentation {
  mode: 'panel' | 'card' | 'label' | 'surface' | 'dialogue'
  title?: string
  anchor?: 'center' | 'top' | 'bottom' | 'left' | 'right'
  size?: [number, number]
  offset?: [number, number, number]
  style?: TextStyle
  modal?: boolean
  autoCloseMs?: number
  paging?: 'none' | 'auto'
  media?: CardMedia     // card mode only: the image or video under the title, by reference
  fields?: CardField[]  // card mode only: the teacher's task, with the student's answers
  taskId?: string       // card mode only: the CardTask in the mission brief this card completes
  inRoom?: boolean      // card mode only: also shown as a sign floating above its thing in the room
}

/**
 * Author text stored inline in the project — there is no file-backed text
 * kind and no network fetch for text content, by decision (text-system.md
 * section 1). Size is bounded by the serializer's 64 KB per-asset and 512 KB
 * per-project caps instead of a storage tier.
 */
export interface TextAssetMeta {
  assetId: string
  name: string
  format: TextFormat
  lang: string                       // BCP 47, e.g. 'en'
  content: string
  variants?: Record<string, string>  // T2: content by language
  maxLength?: number                 // author-set cap, never above the system limit
  title?: string
}

/**
 * A binding of one asset to one host. Behaviour is not here: an attachment
 * declares that content belongs to a host; a WHEN→DO rule says when it happens
 * (attachment-integration.md section 2).
 */
export interface AttachmentBase {
  id: string        // unique across the whole project, objects and zones alike
  name?: string
}
export interface AudioAttachment extends AttachmentBase { kind: 'audio'; assetId: string }
export interface TextAttachment extends AttachmentBase { kind: 'text'; assetId: string; presentation: TextPresentation }
/**
 * Image and video attachments hold only the id of a media library entry. The
 * entry (an uploaded file or a teacher-approved link) is looked up at run
 * time, so no bytes or URLs are ever stored in ProjectData.
 */
export interface ImageAttachment extends AttachmentBase { kind: 'image'; assetId: string }
// screen: saves from when a video could also show on a screen in the room; no longer used,
// kept so those saves load
export interface VideoAttachment extends AttachmentBase { kind: 'video'; assetId: string; screen?: boolean }
export type Attachment = AudioAttachment | TextAttachment | ImageAttachment | VideoAttachment

/**
 * The one media slot on an info card: an image or a video, by reference.
 * assetId names a media library entry; caption and alt are short author text
 * shown with it. Nothing reads this until the card mode lands (Track A1).
 */
export interface CardMedia {
  kind: 'image' | 'video'
  assetId: string
  caption?: string
  alt?: string
  play?: { loop: boolean; muted: boolean } // set only when a "play a video" reaction opens it: start playing straight away, with these options
}

/** What MediaView reports as it loads and plays; 'unavailable' is the visible fallback, not an error. */
export type MediaViewState = 'loading' | 'ready' | 'playing' | 'paused' | 'ended' | 'unavailable'

/**
 * The fixed seam between the info card and the media player. Kept here, not
 * in the component, so the card and the player can be built apart and joined
 * with one import. Change it only with both sides agreeing.
 */
export interface MediaViewProps {
  media: CardMedia
  autoplay?: boolean   // video only; default false
  onState?: (state: MediaViewState) => void
}

/**
 * The mission brief a teacher writes on a template: what students must do (to-dos), what they
 * must keep to (rules), and when it is due. Copied with the template into every student's
 * project. To-do text is the teacher's own words; src/mission/parseTodo.ts works out what to
 * count from it each time. The one derived thing stored is `tips` (below), worked out once
 * when the brief is saved so the editor never has to read the sentences.
 */
export interface MissionTodo {
  id: string
  text: string
}

export interface MissionRule {
  id: string
  text: string
}

export interface MissionBrief {
  // shown as written, e.g. "Friday, 16 Oct"
  due: string
  todos: MissionTodo[]
  rules: MissionRule[]
  // info cards the teacher wants written; absent in briefs saved before card tasks
  cardTasks?: CardTask[]
  // which tutorial tips should recommend a feature, set by tidyBrief() when the brief is saved.
  // false = the brief rules it out ("No reactions"), so that tip advises against it.
  // Absent (briefs saved before this) means every tip recommends as normal.
  tips?: BriefTips
}

export interface BriefTips {
  reactions: boolean
  zones: boolean
}

export interface ProjectData {
  schemaVersion: 1
  id: string
  name: string
  scenes: SceneData[]
  activeSceneId: string
  // absent in files written before rules existed; the serializer backfills to []
  rules?: InteractionRule[]
  // absent in files written before audio existed; the serializer backfills to []
  audioAssets?: AudioAssetMeta[]
  // absent in files written before audio existed; the serializer backfills to defaultAudioSettings()
  audioSettings?: AudioSettings
  // absent in files written before text existed; the serializer backfills to []
  textAssets?: TextAssetMeta[]
  // absent = no brief (any project not made from a template, and files written before briefs
  // existed); left undefined rather than backfilled, so those files keep their exact shape
  missionBrief?: MissionBrief
  // the environment a student may add, set by the teacher in template setup.
  validateEnvironment?: string[]
}

export const defaultAudioSettings = (): AudioSettings => ({
  master: 1,
  channels: {
    bgm: { volume: 1, muted: false },
    sfx: { volume: 1, muted: false },
    narration: { volume: 1, muted: false },
    ambient: { volume: 1, muted: false },
  },
})

export const emptyMissionBrief = (): MissionBrief => ({ due: '', todos: [], rules: [] })

export const makeScene = (id: string, name: string): SceneData => ({
  id,
  name,
  objects: [],
  environmentId: defaultEnvironmentId,
  startCamera: defaultCameraPose(),
})

export const defaultProject = (): ProjectData => ({
  schemaVersion: 1,
  id: 'project-vectorspace-demo',
  name: 'Tide Lines Exhibition',
  activeSceneId: 'scene-gallery',
  scenes: [makeScene('scene-gallery', 'Gallery')],
})

export const cloneProject = (project: ProjectData): ProjectData =>
  JSON.parse(JSON.stringify(project)) as ProjectData

// half the height of each primitive's geometry, so a freshly placed object rests on the
// floor. GLB models carry no known height here — 0 assumes the source model's own pivot
// sits at its base; the author repositions it via the transform gizmo if that's not true.
const restingHeight: Record<AssetKind, number> = { cube: 0.55, sphere: 0.65, cylinder: 0.6, model: 0 }

export const makeObject = (assetKind: AssetKind, index: number, assetId?: string): SceneObject => ({
  id: `${assetKind}-${Date.now()}-${index}`,
  name: `${assetKind[0].toUpperCase()}${assetKind.slice(1)} ${index}`,
  assetId: assetId ?? `primitive-${assetKind}`,
  assetKind,
  visible: true,
  enabled: true,
  transform: {
    position: [0, restingHeight[assetKind], 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  },
})

/**
 * PSEUDO-CODE: responsibilities retained by this project package.
 *
 * This is documentation only. The executable lifecycle operations live in
 * `packages/authoring-engine`. This package remains the canonical, serializable
 * project contract and must not become a mutable object registry.
 *
 * ProjectData:
 *   owns project identity, schemaVersion, scene ordering, and active scene ID
 *   contains every authored SceneObject exactly once
 *   is safe to clone, serialize, migrate, validate, and restore
 *   owns InteractionRule[] (WHEN→DO rules); zones live on SceneData because
 *   they are spatial. Both were added by additive migration — optional and
 *   backfilled to [], so schemaVersion stayed 1, as with parentId. Because they
 *   are ProjectData fields, undo/redo covers them with no extra work.
 *   Runtime state is deliberately NOT here: see
 *   https://github.com/gsherman01/Project5_Team17_DoReMi-yaki/wiki/When-Do-Dispatch-Engine
 * Links point at the project wiki; migration is still in progress.
 *
 * SceneObject:
 *   owns persistent object identity, display name, asset identity, asset kind,
 *   visibility/enabled flags, optional parentId, and transform data
 *   visible, enabled, and parentId were added through schema migration; the
 *   serializer backfills or validates them on load. `status` remains future
 *   work behind another migration.
 *
 * Project package pure helpers:
 *   makeScene(sceneId, name)
 *     -> create a valid empty scene with default environment and camera
 *
 *   makeObject(assetKind, displayIndex)
 *     -> create default primitive data for an authoring command to insert
 *
 *   cloneProject(project)
 *     -> return a defensive snapshot copy for history or editing
 *
 *   findScene(project, sceneId)
 *     -> read-only lookup; return a scene or an explicit missing-scene result
 *
 *   findObject(project, sceneId, objectId)
 *     -> read-only lookup; return an object or an explicit missing-object result
 *
 * Authoring-engine boundary:
 *   input = { projectSnapshot, operation, dependencies }
 *   result = authoringEngine.apply(input)
 *   result.projectSnapshot = a new validated ProjectData value
 *   result.historyData = undo/redo information for the command timeline
 *
 *   create / duplicate / remove / transform / rename operations
 *     -> belong to `packages/authoring-engine`
 *     -> never mutate this package's global state because none exists
 *
 * Persistence and renderer boundaries:
 *   serializer.save(projectSnapshot)
 *   viewport.observe(projectSnapshot)
 *   runtime.load(validatedProjectSnapshot)
 *
 * None of those adapters may become the authority for object meaning. They
 * observe or restore ProjectData; the authoring engine creates the next
 * snapshot, and the project package defines its shape.
 */

