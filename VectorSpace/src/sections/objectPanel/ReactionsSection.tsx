/**
 * @file        ReactionsSection.tsx
 * @project     Spatial Experience Builder
 * @author      Weian Ching
 * @author      Chloe Lau Rey En
 * @brief       The Reactions tab, laid out like the approved prototype: numbered reactions, one
 *              open at a time. The open reaction has WHEN and THEN buttons that open pickers
 *              beside the panel, a follow-up under each where the choice needs one, a Saved tick,
 *              and Delete / Try it / Done. Done folds it to a two-line summary with Edit.
 *
 * @responsibility
 * Shows rules and calls back; it builds nothing itself. Every pick saves straight away: through
 * onAdd the first time both WHEN and THEN are set, through onUpdate after that, so each pick is
 * one undo step. A half-made reaction lives only in this component and is dropped when another
 * reaction is opened or the tab is left. A reaction can't close and show the same fact card, or
 * that card would pop back up forever. After a first fact card is saved, a box suggests what to
 * add next. A fact card's own click reaction is listed first, saved as a rule only once edited.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import { cardReactionId, isUntouchedCardReaction } from '../../runtime/builtInInteractions'
import { useRef, useState, useLayoutEffect, useEffect } from 'react'
import { Check, ChevronDown, Pencil, Play, Trash2 } from 'lucide-react'
import { TRIGGERS, WHEN_PICKER, isTriggerName, triggerLabel, type ActionSpec, type InteractionRule, type TextAssetMeta } from '@vectorspace/project'
import { audioAssetCatalog } from '../../content/audioAssets'
import { CHANGE_COLOR_KIND } from '../../viewport/actions/changeColorActionBuilder'
import { MAX_MESSAGE_LENGTH, choiceFromAction, whenFromRule, type ReactionChoice, type ReactionWhen } from '../../editor/ruleEditorOperations'
import { ReactionPicker, type PickerOption } from './ReactionPicker'
import { FollowUpCycle, FollowUpSelect } from './FollowUpSelect'
import { OptionRow, StepperRow } from './ReactionOptionRow'
import './ReactionsSection.css'

// one fact card in the room, for "Which card?"
export type RoomCard = { id: string; title: string }

type ThenAction = ReactionChoice['action']

// the summary words for a saved action; an unknown action shows its raw name, so no rule is hidden
const thenText = (action: ActionSpec, roomCards: readonly RoomCard[] = [], roomVideos: readonly RoomCard[] = []): string => {
  if (action.kind === CHANGE_COLOR_KIND) return 'change its colour'
  if (action.kind === 'showPanel') {
    const shown = action.params?.attachmentId
    if (typeof shown !== 'string') return 'show a message'
    const title = roomCards.find((card) => card.id === shown)?.title // name the card, like "closes a card · …" does
    return title ? `show a card · ${title}` : 'show its info card'
  }
  if (action.kind === 'playMedia') {
    const title = roomVideos.find((item) => item.id === action.params?.attachmentId)?.title // name the video, like the card does
    return title ? `play a video · ${title}` : 'play its video'
  }
  if (action.kind === 'playAudio' || action.kind === 'stopAudio') {
    const assetId = action.params?.assetId
    const sound = typeof assetId === 'string' ? audioAssetCatalog.find((asset) => asset.assetId === assetId)?.label ?? assetId : null
    return `${action.kind === 'playAudio' ? 'play' : 'stop'} ${sound ?? 'a sound'}`
  }
  return action.kind
}

// the summary words for a saved WHEN; "closes a card" and "walks into a zone" also name which one, as in the prototype
const whenText = (rule: InteractionRule, roomCards: readonly RoomCard[], roomZones: readonly RoomCard[] = []): string =>
  rule.triggers.map((trigger) => {
    const cardId = rule.triggerParams?.cardId
    const title = trigger === 'panelClosed' ? roomCards.find((card) => card.id === cardId)?.title
      : trigger === 'zoneEnter' ? roomZones.find((zone) => zone.id === rule.zoneId)?.title // which zone
        : undefined
    return title ? `${triggerLabel(trigger)} · ${title}` : triggerLabel(trigger)
  }).join(' or ')

// what the THEN button says once something is picked (colour and message only appear on older reactions)
const thenLabel: Record<ThenAction, string> = {
  showCard: 'show a card',
  playAudio: 'play a sound',
  playVideo: 'play a video',
  changeColor: 'change its colour',
  showText: 'show a message',
}

// the THEN list in the prototype's wording; the last three show greyed until they're built
const THEN_ROWS: { id: string; label: string; description: string }[] = [
  { id: 'showCard', label: 'show a card', description: 'Pop up a fact card or picture' },
  { id: 'playAudio', label: 'play a sound', description: 'Narration, music or a sound effect' },
  { id: 'playVideo', label: 'play a video', description: 'Open a video from the library in a pop-up' },
  { id: 'moveCamera', label: 'move the camera', description: 'Glide the view to a spot' },
  { id: 'showHide', label: 'show or hide something', description: 'Make a thing appear or disappear' },
  { id: 'goToRoom', label: 'go to another room', description: 'Take the visitor to another room' },
]
const THEN_NOT_BUILT = new Set(['moveCamera', 'showHide', 'goToRoom'])

// only the THEN choices that need a question underneath
const thenQuestion: Partial<Record<ThenAction, string>> = { showCard: 'Which card?', playVideo: 'Which video?', changeColor: 'Which colour?', playAudio: 'Which sound?', showText: 'What message?' }

// "Volume" buttons as playAudio volumes (0-1, the audio system caps a sound at 1)
type VolumeLevel = 'quiet' | 'normal' | 'loud'
const VOLUME: Record<VolumeLevel, number> = { quiet: 0.35, normal: 0.7, loud: 1 }
// a saved volume back to its button; no volume means the sound plays at full, so Loud
const volumeLevel = (volume: number | undefined): VolumeLevel => {
  const level = volume ?? 1
  return level < 0.5 ? 'quiet' : level < 0.85 ? 'normal' : 'loud'
}
const CARD_AUTO_CLOSE_MS = 5000 // "After 5s"
const MAX_WAIT_SECONDS = 30 // "Wait first" goes 0-30s

// the sound a new "play a sound" starts on: the triceratops roar (it suits the museum and reads as a
// reward, not a fail), else the first sound effect in the catalog, else any sound
const PREFERRED_SOUND_ID = 'sfx-triceratops-roar'
const defaultSoundId = audioAssetCatalog.find((asset) => asset.assetId === PREFERRED_SOUND_ID)?.assetId
  ?? audioAssetCatalog.find((asset) => asset.defaultChannel === 'sfx')?.assetId ?? audioAssetCatalog[0]?.assetId ?? ''

// the picks a saved reaction shows; used when it opens and again when undo/redo changes it
const picksFrom = (rule: InteractionRule, textAssets: readonly TextAssetMeta[]) => {
  const choice = choiceFromAction(rule.actions[0], { textAssets: [...textAssets] })
  const card = rule.triggerParams?.cardId
  return {
    when: whenFromRule(rule).trigger as string,
    whenCard: typeof card === 'string' ? card : null,
    whenZone: typeof rule.zoneId === 'string' ? rule.zoneId : null, // the zone whose walking-in starts it
    thenCard: choice?.action === 'showCard' ? choice.attachmentId : null, // the card THEN shows
    thenVideo: choice?.action === 'playVideo' ? choice.attachmentId : null, // the video THEN plays
    then: choice?.action ?? null,
    hex: choice?.action === 'changeColor' ? `#${choice.color.toString(16).padStart(6, '0')}` : '#ff0000',
    soundId: choice?.action === 'playAudio' ? choice.assetId : defaultSoundId,
    message: choice?.action === 'showText' ? choice.message : '',
    firstTime: rule.firstTimeOnly === true, // older reactions have no field, so they show Every time (what they do)
    wait: rule.delaySeconds ?? 0,
    autoClose: choice?.action === 'showCard' && choice.autoCloseMs !== undefined,
    loop: (choice?.action === 'playAudio' || choice?.action === 'playVideo') && choice.loop === true && !(choice.action === 'playAudio' && choice.whileThere === true), // "Play it" means the same for sounds and videos; While there loops too, but isn't On repeat
    whileThere: choice?.action === 'playAudio' && choice.whileThere === true, // "Play it: While there"
    muted: choice?.action === 'playVideo' && choice.muted === true,
    volume: choice?.action === 'playAudio' ? volumeLevel(choice.volume) : 'normal' as VolumeLevel, // switching to a sound later starts on Normal
  }
}

// the id the open reaction uses before it's saved
const DRAFT = 'draft'

// the picker row id for the green SUGGESTED row
const SUGGESTED_ID = 'suggested-card-closed'

// the curved line that joins a follow-up to its WHEN or THEN button
const Elbow = ({ tone }: { tone: 'when' | 'then' }) => (
  <svg className={`react-elbow ${tone}`} width="14" height="22" viewBox="0 0 14 22" aria-hidden="true"><path d="M3 0v13a4 4 0 004 4h6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
)

// a folded reaction: its number, two summary lines and Edit
function RuleCard({ rule, num, roomCards, roomVideos, roomZones, onEdit }: { rule: InteractionRule; num: number; roomCards: readonly RoomCard[]; roomVideos: readonly RoomCard[]; roomZones: readonly RoomCard[]; onEdit: () => void }) {
  const when = whenText(rule, roomCards, roomZones)
  const then = rule.actions.map((action) => thenText(action, roomCards, roomVideos)).join(', then ')
  return (
    <button className="react-card" aria-label={`Reaction ${num}: when ${when}, then ${then}. Edit`} onClick={onEdit}>
      <span className="react-num">{num}</span>
      <span className="react-lines">
        <span className="react-line"><span className="react-word">When</span> <span className="react-when">{when}</span></span>
        <span className="react-line"><span className="react-word">then</span> <span className="react-then">{then}</span></span>
      </span>
      <span className="react-edit"><Pencil size={14} aria-hidden="true" />Edit</span>
    </button>
  )
}

interface OpenReactionProps {
  num: number
  rule?: InteractionRule // absent while it's a draft
  presetThen?: ThenAction | null // a suggestion chip starts the draft with THEN picked
  presetZone?: string | null // started from a zone panel: WHEN is "walks into" this zone
  cardId?: string
  videoId?: string
  roomName?: string
  roomCards: readonly RoomCard[]
  roomZones: readonly RoomCard[] // every zone in this room, for "Which zone?"
  roomVideos: readonly RoomCard[] // every video in this room, for "Which video?"
  suggestCard?: RoomCard // this object's card, when another reaction already shows it
  textAssets: readonly TextAssetMeta[]
  onAdd: (when: ReactionWhen, choice: ReactionChoice, ruleId?: string) => string | null
  builtIn?: boolean // the fact card's own reaction, not saved as a rule until it's changed
  onUpdate?: (ruleId: string, when: ReactionWhen, choice: ReactionChoice) => void
  onRemove: (ruleId: string) => void
  onSaved: (ruleId: string) => void // a draft just became a saved reaction
  onClose: () => void
  openWhen?: number // a new number opens the WHEN picker ("Make my first one")
  onDone?: () => void // Done on a saved reaction: the editor says it was saved
  onTryIt?: (ruleId: string) => void // plays this saved reaction straight away
}

// settings a single pick can change; anything left out keeps its current value
type SaveOverrides = { sound?: string; colour?: string; words?: string; card?: string | null; zone?: string | null; thenCard?: string | null; thenVideo?: string | null; firstTime?: boolean; wait?: number; autoClose?: boolean; loop?: boolean; whileThere?: boolean; muted?: boolean; volume?: VolumeLevel }

// the one reaction being edited: WHEN and THEN buttons, their follow-ups, and Delete / Try it / Done
function OpenReaction({ builtIn, num, rule, presetThen, presetZone, cardId, videoId, roomName, roomZones, roomVideos, roomCards, suggestCard, textAssets, onAdd, onUpdate, onRemove, onSaved, onClose, openWhen, onDone, onTryIt }: OpenReactionProps) {
  const initial = rule ? picksFrom(rule, textAssets) : null // fills the pickers for Edit
  const [when, setWhen] = useState<string | null>(initial?.when ?? (presetZone ? 'zoneEnter' : null)) // a zone-panel request starts on walking into that zone
  const [whenCard, setWhenCard] = useState<string | null>(initial?.whenCard ?? null) // the card whose closing starts it
  const [whenZone, setWhenZone] = useState<string | null>(initial?.whenZone ?? presetZone ?? null) // the zone whose walking-in starts it
  const [thenCard, setThenCard] = useState<string | null>(initial?.thenCard ?? null) // the card "show a card" shows
  const [thenVideo, setThenVideo] = useState<string | null>(initial?.thenVideo ?? null) // the video "play a video" plays
  const [then, setThen] = useState<ThenAction | null>(initial?.then ?? presetThen ?? null)
  const [hex, setHex] = useState(initial?.hex ?? '#ff0000')
  const [soundId, setSoundId] = useState(initial?.soundId ?? defaultSoundId)
  const [message, setMessage] = useState(initial?.message ?? '')
  const [firstTime, setFirstTime] = useState(initial?.firstTime ?? true) // a new reaction starts on First time, as in the prototype
  const [wait, setWait] = useState(initial?.wait ?? 0)
  const [autoClose, setAutoClose] = useState(initial?.autoClose ?? false) // Tap X
  const [loop, setLoop] = useState(initial?.loop ?? false) // Once
  const [whileThere, setWhileThere] = useState(initial?.whileThere ?? false) // Play it: While there (zone reactions)
  const [muted, setMuted] = useState(initial?.muted ?? false) // Sound: On
  const [volume, setVolume] = useState<VolumeLevel>(initial?.volume ?? 'normal')
  const [picker, setPicker] = useState<'when' | 'then' | null>(null)
  const [pickerTop, setPickerTop] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)

  // undo/redo can change the saved rule while it's open, so copy its picks back in to keep the buttons honest
  const ruleKey = rule ? JSON.stringify(rule) : null
  const [seenKey, setSeenKey] = useState(ruleKey)
  if (ruleKey !== seenKey) {
    setSeenKey(ruleKey)
    if (initial) {
      setWhen(initial.when); setWhenCard(initial.whenCard); setWhenZone(initial.whenZone); setThen(initial.then); setHex(initial.hex); setSoundId(initial.soundId); setMessage(initial.message); setProblem(null)
      setFirstTime(initial.firstTime); setWait(initial.wait); setAutoClose(initial.autoClose); setLoop(initial.loop); setWhileThere(initial.whileThere); setVolume(initial.volume); setThenCard(initial.thenCard); setThenVideo(initial.thenVideo); setMuted(initial.muted) // the option rows and THEN card follow undo too
    }
  }

  // the fact card's own reaction always shows that card, so only its WHEN and options can change
  const isCardOwn = !!rule && !!cardId && rule.id === cardReactionId(cardId)

  const cardRef = useRef<HTMLDivElement>(null)
  const whenRef = useRef<HTMLButtonElement>(null)
  const thenRef = useRef<HTMLButtonElement>(null)
  // a saved action the THEN picker can't show (e.g. stop a sound): keep its words on the button
  const oldThenLabel = rule && !initial?.then ? rule.actions.map((action) => thenText(action, roomCards, roomVideos)).join(', then ') : null

  // the cards WHEN's "Which card?" may offer: never the card THEN shows, or it would loop
  const cardsFor = (thenAction: ThenAction | null) => roomCards.filter((card) => !(thenAction === 'showCard' && card.id === (thenCard ?? cardId)))
  // the cards THEN's "Which card?" may offer: never the card whose closing starts it, for the same reason
  const showableCards = (whenNow: string | null, closing: string | null) => roomCards.filter((card) => !(whenNow === 'panelClosed' && card.id === closing))
  // the card show a card starts on: what's picked if still allowed, else this object's own, else the first allowed
  const startingCard = (allowed: readonly RoomCard[]): string | null =>
    allowed.some((card) => card.id === thenCard) ? thenCard : allowed.some((card) => card.id === cardId) ? cardId ?? null : allowed[0]?.id ?? null

  // turns the THEN pick and its settings into a choice, or the sentence explaining what's missing
  const choiceFor = (action: ThenAction, sound: string, colour: string, words: string, shown: string | null, video: string | null): ReactionChoice | string => {
    if (action === 'showCard') return shown ? { action, attachmentId: shown } : 'Add a fact card on the Info tab first'
    if (action === 'playVideo') return video ? { action, attachmentId: video } : 'Add a video on the Info tab first'
    if (action === 'playAudio') return sound ? { action, assetId: sound } : 'There are no sounds to play yet'
    if (action === 'changeColor') return { action, color: parseInt(colour.slice(1), 16) }
    return words.trim() ? { action: 'showText', message: words.trim() } : 'Write the message visitors will see'
  }

  // saves the reaction as soon as both halves are set: added the first time, updated after
  const save = (nextWhen: string | null, nextThen: ThenAction | null, over: SaveOverrides = {}) => {
    if (!nextWhen || !nextThen || !isTriggerName(nextWhen)) return // not complete yet, so it stays a draft
    const card = 'card' in over ? over.card : whenCard
    if (nextWhen === 'panelClosed' && !card) return setProblem('Pick which card closing starts it')
    const zone = 'zone' in over ? over.zone : whenZone
    if (nextWhen === 'zoneEnter' && !zone) return setProblem('Pick which zone starts it') // a zone reaction needs its zone 
    const shown = 'thenCard' in over ? over.thenCard ?? null : thenCard ?? cardId ?? null // the picked card, or this object's own like before
    const video = 'thenVideo' in over ? over.thenVideo ?? null : thenVideo ?? videoId ?? null // the picked video, or this object's own like before
    const choice = choiceFor(nextThen, over.sound ?? soundId, over.colour ?? hex, over.words ?? message, shown, video)
    if (typeof choice === 'string') return setProblem(choice)
    setProblem(null)
    // "closes a card" and "walks into a zone" have a follow-up answer to save
    const whenValue: ReactionWhen = nextWhen === 'panelClosed' ? { trigger: nextWhen, triggerParams: { cardId: card } }
      : nextWhen === 'zoneEnter' ? { trigger: nextWhen, zoneId: zone ?? undefined } // which zone
        : { trigger: nextWhen }
    const firstTimeOnly = over.firstTime ?? firstTime // the new pick if a button called this, else what's showing
    const delaySeconds = over.wait ?? wait
    const fullWhen: ReactionWhen = { ...whenValue, ...(firstTimeOnly ? { firstTimeOnly } : {}), ...(delaySeconds > 0 ? { delaySeconds } : {}) } // How often + Wait first
    const there = nextWhen === 'zoneEnter' && (over.whileThere ?? whileThere) // "While there" only means something for zone reactions
    const fullChoice: ReactionChoice = // the THEN's own options ride on its choice
      choice.action === 'showCard' ? { ...choice, ...((over.autoClose ?? autoClose) ? { autoCloseMs: CARD_AUTO_CLOSE_MS } : {}) }
        : choice.action === 'playAudio' ? { ...choice, ...((over.loop ?? loop) || there ? { loop: true } : {}), ...(there ? { whileThere: true } : {}), volume: VOLUME[over.volume ?? volume] } // While there keeps looping until they walk out
          : choice.action === 'playVideo' ? { ...choice, ...((over.loop ?? loop) ? { loop: true } : {}), ...((over.muted ?? muted) ? { muted: true } : {}) } // video's Play it + Sound
            : choice
    if (rule && !builtIn) onUpdate?.(rule.id, fullWhen, fullChoice)
    else {
      const id = onAdd(fullWhen, fullChoice, builtIn ? rule?.id : undefined)
      if (id) onSaved(id) // the draft is now a real reaction
    }
  }

  // opens a picker level with this reaction
  const openPicker = (which: 'when' | 'then') => {
    setPickerTop(cardRef.current?.getBoundingClientRect().top ?? 120)
    setPicker((current) => (current === which ? null : which))
  }

  // "Make my first one": open WHEN after layout, so the picker lines up with this card
  useLayoutEffect(() => {
    if (!openWhen) return // 0 or absent: nobody asked
    setPickerTop(cardRef.current?.getBoundingClientRect().top ?? 120) // same spot openPicker uses
    setPicker(presetZone ? 'then' : 'when') // a zone reaction already has its WHEN, so THEN opens; set, not toggled
  }, [openWhen, presetZone])

  const pickWhen = (id: string) => {
    if (id === SUGGESTED_ID && suggestCard) { // the suggestion: "closes a card" with this object's card already chosen
      setWhen('panelClosed')
      setWhenCard(suggestCard.id)
      setPicker(then ? null : 'then')
      save('panelClosed', then, { card: suggestCard.id })
      return
    }

    const allowed = cardsFor(then)
    // "closes a card" starts on the card already chosen if it's still allowed, else the first allowed one
    const card = id === 'panelClosed' ? (allowed.some((item) => item.id === whenCard) ? whenCard : allowed[0]?.id ?? null) : null
    // "walks into a zone" starts on the zone already chosen if it still exists, else the first zone here
    const zone = id === 'zoneEnter' ? (roomZones.some((item) => item.id === whenZone) ? whenZone : roomZones[0]?.id ?? null) : null
    setWhen(id)
    setWhenCard(card)
    setWhenZone(zone)
    setPicker(then ? null : 'then') // picking WHEN opens THEN if THEN is still empty
    save(id, then, { card, zone })
  }
  const pickThen = (id: string) => {
    const action = id as ThenAction
    const shown = action === 'showCard' ? startingCard(showableCards(when, whenCard)) : thenCard // only show a card needs a card
    // play a video starts on the picked video if it still exists, else this object's own, else the first in the room
    const video = action === 'playVideo'
      ? roomVideos.some((item) => item.id === thenVideo) ? thenVideo : roomVideos.some((item) => item.id === videoId) ? videoId ?? null : roomVideos[0]?.id ?? null
      : thenVideo
    setThen(action)
    setThenCard(shown)
    setThenVideo(video) // remembered so the dropdown shows it
    setPicker(null)
    save(when, action, { thenCard: shown, thenVideo: video })
  }
  // WHEN rows from the shared trigger list, greyed where they aren't usable yet
  const whenOptions: PickerOption[] = WHEN_PICKER.map((name) => ({
    id: name,
    label: TRIGGERS[name].label,
    description: TRIGGERS[name].description,
    disabledReason: TRIGGERS[name].status !== 'ready' ? 'Coming soon'
      : name === 'panelClosed' && cardsFor(then).length === 0 ? 'No other fact cards here' // nothing to pick in "Which card?"
        : name === 'zoneEnter' && roomZones.length === 0 ? 'Make a zone first' // nothing to pick in "Which zone?"
          : undefined,
  }))

  // the green SUGGESTED row: only when it's allowed (no loop) and not already what WHEN is set to
  const suggested: PickerOption | undefined =
    suggestCard && cardsFor(then).some((card) => card.id === suggestCard.id) && !(when === 'panelClosed' && whenCard === suggestCard.id)
      ? { id: SUGGESTED_ID, label: `someone closes a card · ${suggestCard.title}`, description: 'Do something next, after visitors close it' }
      : undefined

  // THEN rows; a card or video can only be shown if this object has one, and never the card that's closing
  const thenOptions: PickerOption[] = THEN_ROWS.map((row) => ({
    ...row,
    disabledReason: THEN_NOT_BUILT.has(row.id) ? 'Coming soon'
      : row.id === 'showCard' && roomCards.length === 0 ? 'Add a fact card first'
        : row.id === 'showCard' && showableCards(when, whenCard).length === 0 ? 'This card is the one closing' // the only card here is the one closing
          : row.id === 'playVideo' && roomVideos.length === 0 ? 'Add a video first' // any video in the room will do now
            : undefined,
  }))

  const chipClass = (filled: boolean, active: boolean, warm = false) =>
    `react-chip${filled ? ' filled' : ''}${filled && warm ? ' warm' : ''}${active ? ' active' : ''}` // dashed until picked

  return (
    <div className="react-editor" ref={cardRef}>
      <div className="react-editor-head">
        <div className="react-editor-num">{num}</div>
        <div className="react-editor-titles">
          <span className="react-editor-title">Reaction {num}</span>
          <div className="react-sub">Pick when, then what happens.</div>
        </div>
        {rule && <span className="react-saved"><Check size={14} aria-hidden="true" />Saved</span>}
      </div>

      <div className="react-grid">
        <div className="react-label when">WHEN</div>
        <button ref={whenRef} className={chipClass(!!when, picker === 'when')} aria-haspopup="dialog" aria-expanded={picker === 'when'} onClick={() => openPicker('when')}>
          <span className="react-chip-text">{when ? triggerLabel(when) : 'pick what starts it'}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        {when === 'sceneStart' && (
          <>
            <div />
            <div className="react-extra">
              <Elbow tone="when" />
              {/* rules only run for things in the room being played, so it's always this room for now */}
              <div className="react-chip filled react-extra-chip">
                <span className="react-extra-q when">Which room?</span>
                <span className="react-extra-value">{roomName ?? 'This room'}</span>
              </div>
            </div>
          </>
        )}
        {when === 'panelClosed' && (
          <>
            <div />
            <div className="react-extra">
              <Elbow tone="when" />
              <div className="react-chip filled react-extra-chip">
                <span className="react-extra-q when">Which card?</span>
                <FollowUpCycle tone="when" label="Card" value={whenCard ?? ''}
                  options={cardsFor(then).map((card) => ({ value: card.id, label: card.title }))}
                  onChange={(value) => { setWhenCard(value); save(when, then, { card: value }) }} />
              </div>
            </div>
          </>
        )}

        {when === 'zoneEnter' && (
          <>
            <div />
            <div className="react-extra">
              <Elbow tone="when" />
              <div className='react-chip filled react-extra-chip'>
                <span className='react-extra-q when'>Which zone?</span>
                <FollowUpCycle tone="when" label='Zone' value={whenZone ?? ''}
                  options={roomZones.map((zone) => ({ value: zone.id, label: zone.title }))}
                  onChange={(value) => { setWhenZone(value); save(when, then, { zone: value }) }} />
              </div>
            </div>
          </>
        )}

        <div className="react-label then">THEN</div>
        <button ref={thenRef} className={chipClass(!!then || !!oldThenLabel, picker === 'then', true)} aria-haspopup="dialog" aria-expanded={picker === 'then'} disabled={isCardOwn} title={isCardOwn ? 'This is the fact card\'s own reaction. Add another reaction to do something else.' : undefined} onClick={() => openPicker('then')}>
          <span className="react-chip-text">{then ? thenLabel[then] : oldThenLabel ?? 'pick what happens'}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        {then && thenQuestion[then] && (
          <>
            <div />
            <div className="react-extra">
              <Elbow tone="then" />
              <div className="react-chip filled warm react-extra-chip">
                <span className="react-extra-q">{thenQuestion[then]}</span>
                {then === 'playAudio' && (
                  <FollowUpSelect tone="then" label="Sound" value={soundId}
                    options={audioAssetCatalog.map((asset) => ({ value: asset.assetId, label: asset.label }))}
                    onChange={(value) => { setSoundId(value); save(when, then, { sound: value }) }} />
                )}
                {then === 'showCard' && isCardOwn && <span className="react-extra-value">{roomCards.find((card) => card.id === cardId)?.title ?? 'Its fact card'}</span>}
                {then === 'showCard' && !isCardOwn && (
                  <FollowUpCycle tone="then" label="Card" value={thenCard ?? cardId ?? ''}
                    options={showableCards(when, whenCard).map((card) => ({ value: card.id, label: card.title }))}
                    onChange={(value) => { setThenCard(value); save(when, then, { thenCard: value }) }} />
                )}
                {then === 'playVideo' && (
                  <FollowUpSelect tone="then" label="Video" value={thenVideo ?? videoId ?? ''}
                    options={roomVideos.map((item) => ({ value: item.id, label: item.title }))}
                    onChange={(value) => { setThenVideo(value); save(when, then, { thenVideo: value }) }} />
                )}
                {/* colour and message save when the field is left, so dragging or typing isn't many undo steps */}
                {then === 'changeColor' && <input aria-label="Colour" type="color" value={hex} onChange={(event) => setHex(event.target.value)} onBlur={() => save(when, then)} />}
                {then === 'showText' && (
                  <textarea aria-label="Message" rows={2} maxLength={MAX_MESSAGE_LENGTH} value={message} onChange={(event) => setMessage(event.target.value)} onBlur={() => save(when, then)} />
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {!when && !then && <div className="react-sub">Pick what starts it and what happens. Then you can fine-tune it here.</div>}
      {problem && <div className="info-problem" role="alert">{problem}</div>}
      {/* fine-tune rows, only once WHEN and THEN are both picked */}
      {when && then && (
        <div className="react-opts">
          <OptionRow label="How often" value={firstTime ? 'first' : 'every'}
            choices={[{ value: 'first', label: 'First time' }, { value: 'every', label: 'Every time' }]}
            onPick={(value) => { const next = value === 'first'; setFirstTime(next); save(when, then, { firstTime: next }) }} />
          {then === 'showCard' && (
            <OptionRow label="Card closes" value={autoClose ? 'auto' : 'tap'}
              choices={[{ value: 'tap', label: 'Tap X' }, { value: 'auto', label: 'After 5s' }]}
              onPick={(value) => { const next = value === 'auto'; setAutoClose(next); save(when, then, { autoClose: next }) }} />
          )}
          {then === 'playAudio' && (
            <>
              <OptionRow label="Play it" value={when === 'zoneEnter' && whileThere ? 'there' : loop ? 'repeat' : 'once'}
                choices={[{ value: 'once', label: 'Once' }, { value: 'repeat', label: 'On repeat' }, ...(when === 'zoneEnter' ? [{ value: 'there', label: 'While there' }] : [])]} // While there only for zone reactions
                onPick={(value) => { const nextLoop = value === 'repeat'; const nextThere = value === 'there'; setLoop(nextLoop); setWhileThere(nextThere); save(when, then, { loop: nextLoop, whileThere: nextThere }) }} />
              <OptionRow label="Volume" value={volume}
                choices={[{ value: 'quiet', label: 'Quiet' }, { value: 'normal', label: 'Normal' }, { value: 'loud', label: 'Loud' }]}
                onPick={(value) => { setVolume(value); save(when, then, { volume: value }) }} />
              {/* nothing to save yet: Will be implemented once spatial sound exists */}
              <OptionRow label="Who hears" value="everyone"
                choices={[{ value: 'everyone', label: 'Everyone' }, { value: 'nearby', label: 'Only nearby', disabledReason: 'Coming soon' }]}
                onPick={() => {}} />
            </>
          )}
          {then === 'playVideo' && (
            <>
              <OptionRow label="Play it" value={loop ? 'repeat' : 'once'}
                choices={[{ value: 'once', label: 'Once' }, { value: 'repeat', label: 'On repeat' }]}
                onPick={(value) => { const next = value === 'repeat'; setLoop(next); save(when, then, { loop: next }) }} />
              <OptionRow label="Sound" value={muted ? 'muted' : 'on'}
                choices={[{ value: 'on', label: 'On' }, { value: 'muted', label: 'Muted' }]}
                onPick={(value) => { const next = value === 'muted'; setMuted(next); save(when, then, { muted: next }) }} />
            </>
          )}
          <StepperRow label="Wait first" value={wait} min={0} max={MAX_WAIT_SECONDS} unit="s"
            onChange={(value) => { setWait(value); save(when, then, { wait: value }) }} />
        </div>
      )}

      <div className="react-editor-actions">
        {/* the card's own reaction goes when the card does; an edited one can go back to how it started,
            "WHEN clicked, THEN show this card", and stays saved so Try it still finds it */}
        {!builtIn && !(isCardOwn && rule && isUntouchedCardReaction(rule)) && (
          <button className="react-delete" onClick={() => {
            if (rule && isCardOwn && cardId && onUpdate) onUpdate(rule.id, { trigger: 'click' }, { action: 'showCard', attachmentId: cardId })
            else if (rule) onRemove(rule.id)
            onClose()
          }}>
            <Trash2 size={14} aria-hidden="true" />{isCardOwn ? 'Reset' : 'Delete'}
          </button>
        )}
        <div className="object-panel-spacer" />
        {/* plays just this reaction in Play; it needs saving first, so a half-made one can't be tried.
            The fact card's own reaction isn't a saved rule until it's changed, so it can't be tried yet. */}
        <button className="react-tryit" disabled={!rule || builtIn || !onTryIt} title={builtIn ? 'Click the thing in Play to see its card' : rule ? 'Try this reaction' : 'Pick WHEN and THEN first'} onClick={() => { if (rule && !builtIn) onTryIt?.(rule.id) }}>
          <Play size={14} fill="currentColor" aria-hidden="true" /> Try it
        </button>
        <button className="react-done" onClick={() => { onClose(); if (rule && !builtIn) onDone?.() }}> {/* only a saved reaction says so */}
          <Check size={14} aria-hidden="true" />Done
        </button>
      </div>

      {picker === 'when' && (
        <ReactionPicker key="when" tone="when" title="When… what starts it?" placeholder='Search, like "click" or "zone"'
          options={whenOptions} suggested={suggested} top={pickerTop} returnFocusTo={whenRef} onPick={pickWhen} onClose={() => setPicker(null)} />
      )}
      {picker === 'then' && (
        <ReactionPicker key="then" tone="then" title="Then… what happens?" placeholder='Search, like "sound" or "card"'
          options={thenOptions} top={pickerTop} returnFocusTo={thenRef} onPick={pickThen} onClose={() => setPicker(null)} />
      )}
    </div>
  )
}

export function ReactionsSection({ rules: savedRules, cardId, videoId, roomName, roomCards = [], roomVideos = [], roomZones = [], textAssets = [], suggest, onDismissSuggest, onAdd, onUpdate, onRemove, makeFirst, makeFirstZone, onMakeFirstHandled, onDone, onTryIt }: {
  rules: InteractionRule[]
  cardId?: string     // the object's info card attachment, if it has one
  videoId?: string    // the object's video attachment, if it has one
  roomName?: string   // the room this object is in, for "Which room?"
  roomCards?: readonly RoomCard[] // every fact card in this room, for "Which card?"
  roomZones?: readonly RoomCard[] // every zone in this room, for "Which zone?"
  roomVideos?: readonly RoomCard[] // every video in this room, for "Which video?"
  textAssets?: readonly TextAssetMeta[] // so Edit can show an older reaction's message
  suggest?: boolean   // a fact card was just made: suggest what to add next
  onDismissSuggest?: () => void
  onAdd: (when: ReactionWhen, choice: ReactionChoice, ruleId?: string) => string | null
  onUpdate?: (ruleId: string, when: ReactionWhen, choice: ReactionChoice) => void
  onRemove: (ruleId: string) => void
  makeFirst? : number // "Make my first one": a new number opens a draft with WHEN showing
  makeFirstZone?: string // set when the zone panel asked: the new reaction starts on walking into this zone
  onMakeFirstHandled?: () => void // called once the request is used, so a remound does not repeat it
  onDone?: () => void // Done pressed on a saved reaction
  onTryIt?: (ruleId: string) => void // a saved reaction's Try it
}) {
  // a new fact card saves its own click reaction (saveObjectInfoCard); a card from an older save has
  // none, so it shows here as the first reaction until the student edits it (runtime/builtInInteractions.ts)
  const builtInRule: InteractionRule | null = cardId && !savedRules.some((rule) => rule.id === cardReactionId(cardId))
    ? { id: cardReactionId(cardId), triggers: ['click'], actions: [{ kind: 'showPanel', params: { attachmentId: cardId } }] }
    : null
  const rules = builtInRule ? [builtInRule, ...savedRules] : savedRules
  const [openId, setOpenId] = useState<string | null>(null) // a rule id, DRAFT, or nothing open
  const [preset, setPreset] = useState<ThenAction | null>(null)
  const [presetZone, setPresetZone] = useState<string | null>(null) // the zone a zone-panel request starts on
  // an undo can remove the open reaction; then nothing is open, so "+ Add reaction" comes back
  const activeId = openId === DRAFT || rules.some((rule) => rule.id === openId) ? openId : null

  const [whenRequest, setWhenRequest] = useState(0) // bumped to open the draft's WHEN picker
  const [seenMakeFirst, setSeenMakeFirst] = useState<number | undefined>(undefined) //the last request acted on
  if (makeFirst !== undefined && makeFirst !== seenMakeFirst) {
    setSeenMakeFirst(makeFirst);
    setPresetZone(makeFirstZone ?? null) // from the zone panel: start on walking into that zone
    if (activeId !== DRAFT || makeFirstZone) { setPreset(null); setOpenId(DRAFT) } // reuse an open draft, else start one; a zone request always starts fresh
    setWhenRequest((count) => count + 1) // open its WHEN picker (or THEN, for a zone request)
  }
  // parent updates wait until after rendered; Reat warns if they happen during it
  useEffect(() => {
    if (makeFirst === undefined) return
    onDismissSuggest?.() // like what startNew does
    onMakeFirstHandled?.()
  }, [makeFirst, onDismissSuggest, onMakeFirstHandled])

  // opening another reaction drops a half-made draft, since its state lives only in the open card
  const startNew = (presetThen?: ThenAction) => {
    setPreset(presetThen ?? null)
    setPresetZone(null) // a draft started by hand has no zone
    setWhenRequest(0) // a draft started by hand opens with its pickers closed
    setOpenId(DRAFT)
    onDismissSuggest?.()
  }

  const shared = { cardId, videoId, roomName, roomCards, roomVideos, roomZones, textAssets, onAdd, onUpdate, onRemove, onDone, onTryIt, onClose: () => setOpenId(null) }
  const ownCard = roomCards.find((card) => card.id === cardId)
  // suggest "closes a card" when some OTHER reaction on this object shows its card
  const suggestFor = (ruleId?: string) =>
    ownCard && rules.some((rule) => rule.id !== ruleId && rule.actions.some((action) => action.kind === 'showPanel' && action.params?.attachmentId === cardId))
      ? ownCard
      : undefined

  return (
    <div className="object-panel-tab-body react-list">
      {suggest && activeId === null && (
        <div className="react-suggest" role="status">
          <div className="react-suggest-head">
            <Check size={16} aria-hidden="true" className="react-suggest-tick" />
            <span><b>Fact card ready.</b> Visitors see it when they click this exhibit or reach it on a tour.</span>
          </div>
          <div className="react-suggest-label">Make it react too:</div>
          <div className="react-suggest-row">
            {videoId && <button className="react-suggest-chip" onClick={() => startNew('playVideo')}>Play its video</button>}
            <button className="react-suggest-chip" onClick={() => startNew('playAudio')}>Play a sound</button>
          </div>
        </div>
      )}
      {rules.length === 0 && activeId === null && (
        <div className="react-empty">
          <b>No reactions yet.</b>{' '}
          {videoId
              ? 'Its video already opens when visitors click it or reach it on a tour. Add a reaction to do more.'
              : 'Visitors can look at this exhibit, but nothing happens when they click it or walk near.'}
        </div>
      )}

      {rules.map((rule, index) => activeId === rule.id
        ? <OpenReaction key={`open-${rule.id}`} builtIn={rule === builtInRule} num={index + 1} rule={rule} suggestCard={suggestFor(rule.id)} onSaved={setOpenId} {...shared} />
        : <RuleCard key={rule.id} rule={rule} num={index + 1} roomCards={roomCards} roomVideos={roomVideos} roomZones={roomZones} onEdit={() => setOpenId(rule.id)} />)}

      {activeId === DRAFT && <OpenReaction key={`draft-${presetZone ?? ''}`} num={rules.length + 1} presetThen={preset} presetZone={presetZone} suggestCard={suggestFor()} onSaved={setOpenId} openWhen={whenRequest} {...shared} />}

      {/* only offered when nothing is open, as in the prototype */}
      {activeId === null && <button className="react-add" onClick={() => startNew()}>+ Add reaction</button>}
    </div>
  )
}