/**
 * @file        InfoCardSection.tsx
 * @project     Spatial Experience Builder
 * @author      Weian Ching
 * @brief       The Info tab, laid out like the V3 prototype: what is on this
 *              exhibit (its fact card and video), buttons to add a fact card,
 *              a video or a sound, and the fact card and video forms, each with
 *              Back and Done.
 *
 * @responsibility
 * Holds only the draft being typed and which form is open. Done calls
 * onSaveCard or onSaveVideo; EditorPage turns that into a project change
 * (cardEditorOperations.ts), so one undo removes it. A fact card is the info
 * card (a text attachment in 'card' mode) with an optional picture; a video is
 * the object's video attachment, which a "play a video" reaction plays.
 *
 * @documentation
 * docs/handover/info-card-work-package.md step A5; VectorSpace-V3.03_Demo.html.
 */
/******************************************************************************/
import { useState } from 'react'
import { triggerLabel, type InteractionRule } from '@vectorspace/project'
import type { CardMedia } from '../../project/model'
import { checkCardInput, MAX_CARD_CAPTION_LENGTH, MAX_CARD_TITLE_LENGTH, type CardInput } from '../../editor/cardEditorOperations'
import type { CardField, CardTask } from '../../project/model'
import { ALL_TASKS, OWN_TEXT, cardBody, factCardBody, fieldsForTasks, groupByTask, isComplete } from '../../mission/cardTasks'
import MediaView from '../../runtime/MediaView'

/** One entry the pickers offer from the media library: a file from this computer or a link. */
export interface MediaChoice {
  assetId: string
  kind: CardMedia['kind']
  label: string
  // a link added in the editor waits for an admin; until then cards show it as unavailable
  status?: 'approved' | 'pending' | 'rejected'
  // added in the editor (an upload or a link), so it can be removed from the picker; the admin's
  // library entries can't be
  removable?: boolean
  // how many things in this project show it (a card's picture or video, a video), for the warning
  usedOn?: number
}

/** Adds a file or a link to the library; returns the new choice, or an error to show. */
export type AddMedia = {
  upload?: (file: File) => Promise<MediaChoice | { error: string }>
  link?: (url: string) => MediaChoice | { error: string }
  // takes an entry out of the library (asked first in the picker)
  remove?: (assetId: string) => void
}

const ACCEPT: Record<CardMedia['kind'], string> = { image: 'image/png,image/jpeg,image/webp', video: 'video/mp4,video/webm' }

/**
 * The list of library entries of one kind, plus "Upload from computer" and a
 * box to paste a link. Picking, uploading or adding a link all select it.
 */
function MediaPicker({ kind, choices, selectedId, onPick, onRemoved, addMedia }: {
  kind: CardMedia['kind']
  choices: MediaChoice[]
  selectedId: string
  onPick: (choice: MediaChoice) => void
  // an entry was removed from the library (the picker lets go of it if it was picked)
  onRemoved?: (assetId: string) => void
  addMedia: AddMedia
}) {
  const [link, setLink] = useState('')
  // the entry whose "Remove?" is showing, or null
  const [confirming, setConfirming] = useState<string | null>(null)
  const what = kind === 'image' ? 'picture' : 'video'
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const upload = async (file: File | undefined) => {
    if (!file || !addMedia.upload) return
    setBusy(true)
    const result = await addMedia.upload(file)
    setBusy(false)
    if ('error' in result) return setProblem(result.error)
    if (result.kind !== kind) return setProblem(kind === 'image' ? 'That is a video, not a picture' : 'That is a picture, not a video')
    setProblem(null)
    onPick(result)
  }
  const addLink = () => {
    if (!addMedia.link) return
    const result = addMedia.link(link)
    if ('error' in result) return setProblem(result.error)
    if (result.kind !== kind) return setProblem(kind === 'image' ? 'That link is a video, not a picture' : 'That link is a picture, not a video')
    setLink('')
    setProblem(null)
    onPick(result)
  }
  const shown = choices.filter((choice) => choice.kind === kind)
  return (
    <div className="info-pick-list">
      {shown.length === 0 && <div className="info-note">Nothing in the media library yet. Upload one or paste a link.</div>}
      {shown.map((choice) => confirming === choice.assetId ? (
        // REMOVE?: asked in the row, saying what it would break
        <div key={choice.assetId} className="info-pick-confirm" role="group" aria-label={`Remove ${choice.label}?`}>
          <span className="info-pick-confirm-text">
            Remove <b>{choice.label}</b> from the library?
            {choice.usedOn ? ` It's on ${choice.usedOn} ${choice.usedOn === 1 ? 'thing' : 'things'} in this project, which will show "${kind === 'image' ? 'Image' : 'Video'} unavailable".` : ''}
          </span>
          <span className="info-pick-confirm-actions">
            <button type="button" className="info-pick-confirm-yes" onClick={() => { addMedia.remove?.(choice.assetId); onRemoved?.(choice.assetId); setConfirming(null) }}>Remove</button>
            <button type="button" className="info-pick-confirm-no" onClick={() => setConfirming(null)}>Keep</button>
          </span>
        </div>
      ) : (
        <div key={choice.assetId} className="info-pick-row">
          <button
            className={selectedId === choice.assetId ? 'info-pick selected' : 'info-pick'}
            disabled={choice.status === 'rejected'}
            title={choice.status === 'rejected' ? 'Your teacher sent this link back' : undefined}
            onClick={() => onPick(choice)}
          >
            <span className="info-pick-label">{choice.label}</span>
            {choice.status === 'pending'
              ? <span className="info-pick-status">Waiting for approval</span>
              : choice.status === 'rejected' ? <span className="info-pick-status rejected">Sent back</span>
              : kind === 'video' && <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" /></svg>}
          </button>
          {addMedia.remove && choice.removable && (
            <button type="button" className="info-pick-remove" onClick={() => setConfirming(choice.assetId)} title={`Remove this ${what} from the library`} aria-label={`Remove ${choice.label}`}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
            </button>
          )}
        </div>
      ))}
      {addMedia.upload && (
        <label className={busy ? 'info-upload busy' : 'info-upload'}>
          {busy ? 'Saving…' : `+ Upload ${kind === 'image' ? 'a picture' : 'a video'} from this computer`}
          <input type="file" accept={ACCEPT[kind]} disabled={busy} onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = '' }} />
        </label>
      )}
      {addMedia.link && (
        <div className="info-link-row">
          <input
            aria-label={kind === 'image' ? 'Image link' : 'YouTube link'}
            placeholder={kind === 'image' ? 'Paste an image link (https://…/picture.png)' : 'Paste a YouTube link'}
            value={link}
            onChange={(event) => { setLink(event.target.value); setProblem(null) }}
          />
          <button className="info-link-add" disabled={!link.trim()} onClick={addLink}>Add</button>
        </div>
      )}
      {addMedia.link && <div className="info-note">Links play once an admin approves them.</div>}
      {problem && <div className="info-problem" role="alert">{problem}</div>}
    </div>
  )
}

type View = 'list' | 'fact' | 'video'

const CardIcon = ({ stroke = 'currentColor' }: { stroke?: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <path d="M8 9h8M8 13h8M8 17h5" />
  </svg>
)
const VideoIcon = ({ stroke = 'currentColor' }: { stroke?: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="6" width="13" height="12" rx="2" />
    <path d="M16 10l5-3v10l-5-3z" />
  </svg>
)

// the line under an item: in Play, clicking the exhibit (or reaching it on a tour) shows it
function ShowsWhenLine({ onGo, when = 'someone clicks it' }: { onGo: () => void; when?: string }) {
  return (
    <button className="info-rule-line" onClick={onGo}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#C98414" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M13 3L5 14h6l-1 7 8-11h-6z" />
      </svg>
      <span>Shows when: <b className="info-rule-when">{when}</b></span>
      <span className="info-rule-action">Change</span>
    </button>
  )
}

// the green note under an item: the built-in behaviour, and where to add more
function AutoNote() {
  return (
    <div className="info-auto">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E9E6A" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      <span>Visitors will see this when they click the exhibit or reach it on a tour. You can change that in Step 3.</span>
    </div>
  )
}

// "Show it": a pop-up only, or inside the room as well
function ShowAs({ value, onChange, off, on, note }: { value: boolean; onChange: (value: boolean) => void; off: string; on: string; note?: string }) {
  return (
    <div className="info-field">
      Show it
      <div className="info-show-as" role="radiogroup" aria-label="Show it">
        <button role="radio" aria-checked={!value} className={!value ? 'object-panel-seg active' : 'object-panel-seg'} onClick={() => onChange(false)}>{off}</button>
        <button role="radio" aria-checked={value} className={value ? 'object-panel-seg active' : 'object-panel-seg'} onClick={() => onChange(true)}>{on}</button>
      </div>
      {note && <div className="info-note">{note}</div>}
    </div>
  )
}

// a card from a task whose task was since removed still opens: its kind is read from its fields
const kindOf = (fields: CardField[]): CardTask['kind'] => (fields.some((field) => field.locked) ? 'blanks' : 'prompts')

// what the student wrote themselves: kept apart from the answers on a card with tasks
const ownText = (card: CardInput | null) =>
  card?.taskId ? card.fields?.find((field) => field.key === OWN_TEXT)?.value ?? '' : card?.body ?? ''

/** The teacher's card as the student fills it in: the passage with boxes, or each question with a box. */
function TaskFields({ kind, fields, onChange }: { kind: CardTask['kind']; fields: CardField[]; onChange: (fields: CardField[]) => void }) {
  const answer = (key: string, value: string) => onChange(fields.map((field) => (field.key === key ? { ...field, value } : field)))
  if (kind === 'blanks') {
    return (
      <div className="info-field">
        Fill in the blanks
        <p className="task-fill">
          {fields.map((field) => field.locked
            ? <span key={field.key}>{field.label}</span>
            : (
              <input
                key={field.key}
                className="task-fill-blank"
                aria-label={field.prompt ? `Blank: ${field.prompt}` : 'Blank'}
                placeholder={field.prompt ?? ''}
                maxLength={200}
                value={field.value ?? ''}
                size={Math.max(8, (field.value ?? field.prompt ?? '').length + 2)}
                onChange={(event) => answer(field.key, event.target.value)}
              />
            ))}
        </p>
      </div>
    )
  }
  return (
    <>
      {fields.filter((field) => !field.locked).map((field) => (
        <label key={field.key} className="info-field">
          {field.label}
          <textarea rows={2} maxLength={2000} placeholder={field.prompt ?? 'Your answer'} value={field.value ?? ''} onChange={(event) => answer(field.key, event.target.value)} />
        </label>
      ))}
    </>
  )
}

export function InfoCardSection({ card, cardRule, video, mediaChoices, addMedia, cardTasks, onSaveCard, onRemoveCard, onSaveVideo, onRemoveVideo, onGoToReactions, onCardCreated }: {
  card: CardInput | null
  cardRule?: InteractionRule      // the card's own reaction, once the student changed it
  video: { assetId: string; label: string } | null
  mediaChoices: MediaChoice[]
  addMedia: AddMedia
  cardTasks: CardTask[]           // the info cards the teacher's mission brief asks for
  onSaveCard?: (input: CardInput) => string | null
  onRemoveCard?: () => void
  onSaveVideo?: (assetId: string) => string | null
  onRemoveVideo?: () => void
  onGoToReactions: () => void
  // a brand-new fact card was saved: the panel moves on to Reactions
  onCardCreated?: () => void
}) {
  const [view, setView] = useState<View>('list')
  const [problem, setProblem] = useState<string | null>(null)

  // fact card draft
  const [title, setTitle] = useState(card?.title ?? '')
  const [body, setBody] = useState(ownText(card))
  const [picture, setPicture] = useState<CardMedia | null>(card?.media?.kind === 'image' ? card.media : null)
  const [choosingPicture, setChoosingPicture] = useState(false)
  // the teacher's fact card tasks, on every card, with the answers so far. An older card that was
  // started from one picked task keeps only that task.
  const oldTaskId = card?.taskId && card.taskId !== ALL_TASKS ? card.taskId : null
  const startingFields = () => (oldTaskId ? card?.fields ?? [] : fieldsForTasks(cardTasks, card?.fields))
  const [fields, setFields] = useState<CardField[]>(startingFields)
  const left = fields.filter((field) => !field.locked && !(field.value ?? '').trim()).length
  // video draft
  const [videoId, setVideoId] = useState(video?.assetId ?? '')
  // where visitors see the card: as a pop-up only, or also as a sign inside the room
  const [inRoom, setInRoom] = useState(card?.inRoom === true)

  const choiceFor = (assetId: string) => mediaChoices.find((choice) => choice.assetId === assetId)

  const open = (next: View) => {
    setProblem(null)
    setChoosingPicture(false)
    if (next === 'fact') {
      setTitle(card?.title ?? '')
      setBody(ownText(card))
      setPicture(card?.media?.kind === 'image' ? card.media : null)
      setFields(startingFields())
      setInRoom(card?.inRoom === true)
    }
    if (next === 'video') setVideoId(video?.assetId ?? '')
    setView(next)
  }

  const doneFact = () => {
    const hasTasks = fields.length > 0
    const input: CardInput = {
      title,
      // the visible text is built from the answers, so it shows in Play like any card
      body: oldTaskId ? cardBody(kindOf(fields), fields) : hasTasks ? factCardBody(body, fields) : body,
      ...(!hasTasks ? {} : oldTaskId ? { fields, taskId: oldTaskId } : { fields: [...fields, { key: OWN_TEXT, label: '', value: body }], taskId: ALL_TASKS }),
      ...(inRoom ? { inRoom: true } : {}),
      ...(picture ? { media: picture } : {}),
      // the form has no timer, so a timer set elsewhere is kept as it was
      ...(card?.autoCloseMs !== undefined ? { autoCloseMs: card.autoCloseMs } : {}),
    }
    const error = checkCardInput(input) ?? (onSaveCard ? onSaveCard(input) : 'Saving fact cards is not connected in this editor yet')
    if (error) return setProblem(error)
    open('list')
    if (!card) onCardCreated?.()
  }

  const doneVideo = () => {
    if (!videoId) return setProblem('Pick a video')
    const error = onSaveVideo ? onSaveVideo(videoId) : 'Saving videos is not connected in this editor yet'
    if (error) return setProblem(error)
    open('list')
  }

  if (view !== 'list') {
    return (
      <div className="object-panel-tab-body info-form" key={view}>
        <button className="info-back" onClick={() => open('list')}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          Back
        </button>
        <div className="info-form-title">{view === 'fact' ? 'Fact card' : 'Video'}</div>

        {view === 'fact' && (
          <>
            <label className="info-field">
              Title
              <input value={title} maxLength={MAX_CARD_TITLE_LENGTH} onChange={(event) => setTitle(event.target.value)} />
            </label>
            {fields.length > 0 && (
              <>
                {groupByTask(fields).map((group) => (
                  <TaskFields
                    key={group.taskId}
                    kind={oldTaskId ? kindOf(fields) : group.kind}
                    fields={group.fields}
                    onChange={(next) => setFields((all) => all.map((field) => next.find((item) => item.key === field.key) ?? field))}
                  />
                ))}
                <div className="info-task-note">{left === 0 ? 'All filled in.' : `${left} still to fill in. You can save and come back.`}</div>
              </>
            )}
            {!oldTaskId && (
              <label className="info-field">
                {fields.length > 0 ? 'Anything else visitors should learn? (optional)' : 'What should visitors learn?'}
                <textarea rows={fields.length > 0 ? 3 : 4} maxLength={fields.length > 0 ? 2000 : undefined} value={body} placeholder="Write a fun fact about this exhibit" onChange={(event) => setBody(event.target.value)} />
              </label>
            )}
            <div className="info-field">
              Picture (optional)
              {picture ? (
                <>
                  <MediaView media={{ ...picture, caption: undefined }} />
                  <div className="info-picture-actions">
                    <button className="info-link" onClick={() => setChoosingPicture((value) => !value)}>Change picture</button>
                    <button className="info-link danger" onClick={() => setPicture(null)}>Remove picture</button>
                  </div>
                </>
              ) : (
                <button className="info-choose" onClick={() => setChoosingPicture((value) => !value)}>+ Choose a picture</button>
              )}
              {choosingPicture && (
                <MediaPicker
                  kind="image"
                  choices={mediaChoices}
                  selectedId={picture?.assetId ?? ''}
                  addMedia={addMedia}
                  onPick={(choice) => { setPicture({ kind: 'image', assetId: choice.assetId, caption: picture?.caption }); setChoosingPicture(false) }}
                  onRemoved={(assetId) => { if (picture?.assetId === assetId) setPicture(null) }}
                />
              )}
              {picture && choiceFor(picture.assetId)?.status === 'pending' && <div className="info-note">This picture shows once an admin approves the link.</div>}
            </div>
            {picture && (
              <label className="info-field">
                Caption
                <input
                  value={picture.caption ?? ''}
                  maxLength={MAX_CARD_CAPTION_LENGTH}
                  placeholder="What is in this picture?"
                  onChange={(event) => setPicture({ ...picture, caption: event.target.value, alt: undefined })}
                />
              </label>
            )}
          </>
        )}

        {view === 'video' && (
          <>
            <div className="info-heading">Pick a video</div>
            <MediaPicker kind="video" choices={mediaChoices} selectedId={videoId} addMedia={addMedia} onPick={(choice) => { setVideoId(choice.assetId); setProblem(null) }} onRemoved={(assetId) => { if (videoId === assetId) setVideoId('') }} />
            <div className="info-note">From your school's video library. Visitors open it in a pop-up and can play, pause and close it.</div>
          </>
        )}

        {view === 'fact' && (
          <ShowAs
            value={inRoom}
            onChange={setInRoom}
            off="Pop-up when clicked"
            on="Also a sign in the room"
            note={inRoom ? 'A sign with the title, picture and text floats above the exhibit. Clicking still opens the full card.' : undefined}
          />
        )}
        {problem && <div className="info-problem" role="alert">{problem}</div>}
        <button className="info-done" onClick={view === 'fact' ? doneFact : doneVideo}>Done</button>
        {view === 'fact' && card && onRemoveCard && <button className="info-link danger" onClick={() => { onRemoveCard(); open('list') }}>Remove fact card</button>}
        {view === 'video' && video && onRemoveVideo && <button className="info-link danger" onClick={() => { onRemoveVideo(); open('list') }}>Remove video</button>}
      </div>
    )
  }

  return (
    <div className="object-panel-tab-body">
      {card && (
        <div>
          <div className="object-panel-heading">On this exhibit</div>
          <button className="info-item" onClick={() => open('fact')}>
            <CardIcon />
            <span className="info-item-text">
              <span className="info-item-kind">Fact card{card.taskId ? (isComplete(card.fields ?? []) ? ' · tasks done' : ' · tasks not finished') : ''}</span>
              <span className="info-item-name">{card.title}</span>
            </span>
            <span className="info-item-edit">Edit</span>
          </button>
          <ShowsWhenLine onGo={onGoToReactions} when={cardRule?.triggers.map(triggerLabel).join(' or ')} />
          {!cardRule && <AutoNote />}
        </div>
      )}
      {video && (
        <div>
          {!card && <div className="object-panel-heading">On this exhibit</div>}
          <button className="info-item" onClick={() => open('video')}>
            <VideoIcon />
            <span className="info-item-text">
              <span className="info-item-kind">Video</span>
              <span className="info-item-name">{video.label}</span>
            </span>
            <span className="info-item-edit">Edit</span>
          </button>
          {/* a fact card takes the click; without one, the video opens on click */}
          {card
            ? <button className="info-rule-line" onClick={onGoToReactions}><span>Plays with a reaction: <b className="info-rule-when">play its video</b></span><span className="info-rule-action">Add</span></button>
            : <><ShowsWhenLine onGo={onGoToReactions} /><AutoNote /></>}
        </div>
      )}
      <div>
        <div className="object-panel-heading">Add to this exhibit</div>
        <div className="info-add-grid">
          <button className="info-add" onClick={() => open('fact')}><CardIcon stroke="#C98414" />Fact card</button>
          <button className="info-add" onClick={() => open('video')}><VideoIcon stroke="#C98414" />Video</button>
          <button className="info-add wide" onClick={onGoToReactions}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#C98414" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 10v4h4l5 4V6L8 10z" />
              <path d="M17 9a4 4 0 010 6" />
            </svg>
            <span>
              <span className="info-add-title">Sound</span>
              <span className="info-add-note">Added in Step 3 →</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  )
}
