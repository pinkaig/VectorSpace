/**
 * @file        FollowUpSelect.tsx
 * @project     VectorSpace
 * @author      Chloe Lau Rey En
 * @brief       The dropdown used for a reaction's follow-ups ("Which card?", "Which sound?"), styled
 *              to match the panel instead of the browser's own list. Opens below the box, or above
 *              when there's no room, scrolls when long, and works with the keyboard (arrows, Enter,
 *              Esc, Tab) and screen readers (combobox + listbox).
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import './FollowUpSelect.css'

export interface FollowUpOption {
  value: string
  label: string
}

interface FollowUpSelectProps {
  label: string // read out by screen readers, e.g. "Card"
  value: string
  options: readonly FollowUpOption[]
  tone: 'when' | 'then' // purple for WHEN follow-ups, amber for THEN
  onChange: (value: string) => void
}

// where the open list sits on screen (fixed, so the panel can't clip it)
type ListPlace = { left: number; width: number; top?: number; bottom?: number; maxHeight: number }

const LIST_MAX = 220 // tallest the list gets before it scrolls
const GAP = 4 // space between the box and the list

export function FollowUpSelect({ label, value, options, tone, onChange }: FollowUpSelectProps) {
  const [place, setPlace] = useState<ListPlace | null>(null) // null = closed
  const [active, setActive] = useState(0) // the row the arrow keys are on
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()
  const open = place !== null
  const chosen = options.find((option) => option.value === value)

  // works out where the list fits: below the box, or above it when the bottom is too close
  const openList = () => {
    const box = buttonRef.current?.getBoundingClientRect()
    if (!box) return
    const below = window.innerHeight - box.bottom - GAP * 2
    const above = box.top - GAP * 2
    const flip = below < LIST_MAX && above > below // more room above, so open upwards
    setPlace({
      left: box.left,
      width: box.width,
      ...(flip ? { bottom: window.innerHeight - box.top + GAP } : { top: box.bottom + GAP }),
      maxHeight: Math.min(LIST_MAX, flip ? above : below), // never taller than the room it has
    })
    setActive(Math.max(0, options.findIndex((option) => option.value === value)))
  }
  const close = () => setPlace(null)
  const choose = (index: number) => {
    const option = options[index]
    if (option) onChange(option.value)
    close()
    buttonRef.current?.focus() // keyboard users stay on the box
  }

  // a click anywhere else, a scroll or a resize closes it, so it never floats in the wrong place
  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!buttonRef.current?.contains(target) && !listRef.current?.contains(target)) close()
    }
    const onMove = (event: Event) => { if (!listRef.current?.contains(event.target as Node)) close() } // scrolling the list itself is fine
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  // keeps the highlighted row in view while arrowing through a long list
  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  const onKeyDown = (event: KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) { event.preventDefault(); openList() }
      return
    }
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((index) => Math.min(options.length - 1, index + 1)) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((index) => Math.max(0, index - 1)) }
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(active) }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() } // closes only the list, not the picker
    else if (event.key === 'Tab') close()
  }

  return (
    <div className={`followup-select ${tone}`}>
      <button
        ref={buttonRef}
        type="button"
        role="combobox"
        className="followup-select-button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined} // which row the arrows are on
        onClick={() => (open ? close() : openList())}
        onKeyDown={onKeyDown}
      >
        <span className="followup-select-value">{chosen?.label ?? 'Pick one'}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {place && createPortal(
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={label}
          className="followup-select-list"
          style={{ left: place.left, width: place.width, top: place.top, bottom: place.bottom, maxHeight: place.maxHeight }}
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={option.value === value}
              className={index === active ? 'followup-select-option active' : 'followup-select-option'}
              onPointerEnter={() => setActive(index)}
              onPointerDown={(event) => { event.preventDefault(); choose(index) }} // preventDefault keeps focus on the box
            >
              <span>{option.label}</span>
              {option.value === value && <Check size={14} aria-hidden="true" />}
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </div>
  )
}

// a follow-up that steps to the next choice on each click instead of opening a list (cards, as in V3.05)
export function FollowUpCycle({ tone, label, value, options, onChange }: {
  tone: 'when' | 'then'
  label: string
  value: string
  options: readonly { value: string; label: string }[]
  onChange: (value: string) => void
}) {
  const index = options.findIndex((option) => option.value === value)
  const next = options[(index + 1) % options.length] // after the last it wraps back to the first
  return (
    <div className={`followup-select ${tone}`}>
      <button type="button" className="followup-select-button"
        aria-label={`${label}: ${options[index]?.label ?? 'none'}. Click for the next one`} // screen readers hear what a click does
        disabled={options.length < 2} // nothing else to cycle to
        onClick={() => { if (next && next.value !== value) onChange(next.value) }}>
        <span className="followup-select-value">{options[index]?.label ?? 'Pick one'}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
    </div>
  )
}