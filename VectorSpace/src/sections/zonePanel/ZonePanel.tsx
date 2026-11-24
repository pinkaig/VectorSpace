/**
 * @file        ZonePanel.tsx
 * @project     Spatial Experience Builder
 * @author      Chloe Lau Rey En
 * @brief       Right-side panel for the selected zone, as in the approved prototype: its name,
 *              delete and close; AROUND, the things it wraps; SIZE, Small to Extra big; and
 *              REACTIONS, the way into making something happen when a visitor walks in.
 * @responsibility
 *              Holds no editor logic. EditorPage passes in the zone's details and every action,
 *              and decides what each one does, so each change stays one undo step.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import { useRef, useState } from 'react'
import { ZoneDomeIcon } from './ZoneDomeIcon'
import '../objectPanel/objectPanel.css' // the card, header and close button are shared with the object panel
import './zonePanel.css'

// a thing (or a zone inside this one) the zone wraps, as a chip under AROUND
export type ZonePanelThing = { id: string; name: string; isZone?: boolean }

export type ZonePanelProps = {
  name: string
  around: ZonePanelThing[] // empty for a zone placed on its own (older saves, the audio demo)
  size: { label: string; across: number } | null // null = a zone placed on its own, which has no size steps
  canBigger: boolean // false greys out + (Extra big, or wider than the room)
  canSmaller: boolean // false greys out − (the smallest size that still fits everything)
  locked: boolean // a teacher's zone seen by a student, or one locked with its row's padlock: nothing in it can be changed
  onUnlock?: () => void // present when the lock is the person's own: the note offers to unlock it
  onRename: (name: string) => void
  onBigger: () => void
  onSmaller: () => void
  onRemove: () => void
  onClose: () => void
  onPickThing: (id: string) => void // a chip under AROUND selects that thing
  onPickZone: (id: string) => void // a zone's chip under AROUND selects that zone
  onMakeSomethingHappen: () => void
}

// 1.5 → "1.5", 4 → "4"
const metres = (value: number): string => String(Number(value.toFixed(1)))

export function ZonePanel(props: ZonePanelProps) {
  const { name, around, size, canBigger, canSmaller, locked } = props
  const [draft, setDraft] = useState(name) // the name being typed; saved on Enter or on leaving the box
  const cancelled = useRef(false) // Esc was pressed, so leaving the box must not save

  const saveName = () => {
    if (cancelled.current || !draft.trim()) setDraft(name) // Esc or an empty name keeps the old one
    else if (draft !== name) props.onRename(draft)
    cancelled.current = false
  }

  return (
    <section className="object-panel zone-panel" aria-label={`${name} settings`}>
      <header className="object-panel-header">
        <div className="zone-panel-icon" aria-hidden="true">
          <ZoneDomeIcon size={34} />
        </div>
        <div className="object-panel-title">
          {locked ? (
            <h2 title={name}>{name}</h2>
          ) : (
            <input
              className="zone-panel-name"
              aria-label="Zone name"
              placeholder="Name this zone"
              maxLength={40}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={saveName}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur() // Enter saves
                if (event.key === 'Escape') { cancelled.current = true; event.currentTarget.blur() } // Esc puts the old name back
              }}
            />
          )}
          <span>Zone</span>
        </div>
        {!locked && (
          <button className="zone-panel-delete" aria-label="Delete this zone" title="Delete this zone" onClick={props.onRemove}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />
            </svg>
          </button>
        )}
        <button className="object-panel-close" aria-label="Close" onClick={props.onClose}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1F1B3A" strokeWidth="2.6" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>

      {locked && (
        <div className="object-panel-locked" role="note">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 018 0v4" />
          </svg>
          <div>
            <strong>{props.onUnlock ? 'Locked' : 'Locked by your teacher'}</strong>
            <span>{props.onUnlock ? 'This zone stays as it is until you unlock it. You can still make things happen in it.' : 'This zone stays as your teacher made it. You can still make things happen in it.'}</span>
          </div>
          {props.onUnlock && <button className="object-panel-action zone-panel-unlock" onClick={props.onUnlock}>Unlock</button>}
        </div>
      )}

      <div>
        <div className="zone-panel-label">Around</div>
        {around.length > 0 ? (
          <>
            <div className="zone-panel-chips">
              {around.map((thing) => (
                <button key={thing.id} className="zone-panel-chip" onClick={() => (thing.isZone ? props.onPickZone(thing.id) : props.onPickThing(thing.id))} title={`Select ${thing.name}`}>
                  <span className={thing.isZone ? 'zone-panel-chip-dot zone' : 'zone-panel-chip-dot'} aria-hidden="true" />
                  {thing.name}
                </button>
              ))}
            </div>
            <p className="zone-panel-note">Moves with them.</p>
          </>
        ) : (
          <p className="zone-panel-note">Not around anything. It stays where it was placed.</p>
        )}
      </div>

      {size && (
        <div>
          <div className="zone-panel-label">Size</div>
          <div className="zone-panel-size">
            {!locked && (
              <button className="zone-panel-step" aria-label="Make it smaller" title={canSmaller ? 'Make it smaller' : 'It cannot get smaller and still fit everything'} disabled={!canSmaller} onClick={props.onSmaller}>
                −
              </button>
            )}
            <div className="zone-panel-size-text">
              <strong>{size.label}</strong>
              <span>about {metres(size.across)} m across</span>
            </div>
            {!locked && (
              <button className="zone-panel-step" aria-label="Make it bigger" title={canBigger ? 'Make it bigger' : 'It is as big as a zone can be here'} disabled={!canBigger} onClick={props.onBigger}>
                +
              </button>
            )}
          </div>
        </div>
      )}

      <div>
        <div className="zone-panel-label">Reactions</div>
        <button className="zone-panel-react" onClick={props.onMakeSomethingHappen}>
          Make something happen here <span aria-hidden="true">→</span>
        </button>
        <p className="zone-panel-note">Opens Reactions with “When someone walks into {name}”.</p>
      </div>
    </section>
  )
}