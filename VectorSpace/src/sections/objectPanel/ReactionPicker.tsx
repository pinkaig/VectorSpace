/**
 * @file        ReactionPicker.tsx
 * @project     VectorSpace
 * @author      Chloe Lau Rey En
 * @brief       The floating WHEN / THEN picker from the approved prototype: a card beside the
 *              object panel with a search box and one row per option (bold name over a
 *              description). Options not built yet show greyed "Coming soon"; an optional green
 *              SUGGESTED row sits on top. Esc or X closes it and focus returns to the button that
 *              opened it.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import './ReactionPicker.css'

export interface PickerOption {
  id: string
  label: string
  description: string
  // set for options not built yet; the row shows greyed with this tag and can't be picked
  disabledReason?: string
}

// keeps the options whose name or description contains every typed word, in their original order
const filterPickerOptions = (options: readonly PickerOption[], query: string): PickerOption[] => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean) // "close card" matches "someone closes a card"
  if (words.length === 0) return [...options]
  return options.filter((option) => {
    const text = `${option.label} ${option.description}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

interface ReactionPickerProps {
  tone: 'when' | 'then' // purple dots for WHEN, amber for THEN, as in the prototype
  title: string // e.g. "When… what starts it?" (shown in capitals by the CSS)
  placeholder: string // e.g. 'Search, like "click" or "zone"'
  options: readonly PickerOption[]
  suggested?: PickerOption // green SUGGESTED row above the list; hidden while searching
  top: number // px from the top of the window, so the card sits level with the open reaction
  returnFocusTo?: RefObject<HTMLElement | null> // the button that opened it, focused again on close
  onPick: (id: string) => void
  onClose: () => void
}

export function ReactionPicker({ tone, title, placeholder, options, suggested, top, returnFocusTo, onPick, onClose }: ReactionPickerProps) {
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const shown = useMemo(() => filterPickerOptions(options, query), [options, query])

  useEffect(() => {
    searchRef.current?.focus() // typing straight away searches, as in the prototype
    const opener = returnFocusTo?.current // read once here, outside render
    return () => opener?.focus() // keyboard users land back where they were (WCAG 2.4.3)
  }, [returnFocusTo])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() } // Esc closes popups everywhere in the prototype
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const row = (option: PickerOption, extraClass = '') => (
    <button
      key={option.id}
      type="button"
      className={`reaction-picker-row ${extraClass}`}
      aria-disabled={option.disabledReason ? true : undefined} // stays focusable and read out, but does nothing
      onClick={() => { if (!option.disabledReason) onPick(option.id) }}
    >
      <span className={`reaction-picker-dot ${tone}`} aria-hidden="true" />
      <span className="reaction-picker-text">
        <strong>{option.label}</strong>
        <span>{option.description}</span>
      </span>
      {option.disabledReason && <span className="reaction-picker-soon">{option.disabledReason}</span>}
    </button>
  )

  // keep the whole card on screen: level with the reaction, but moved up if it would run off the bottom
  const placedTop = Math.max(12, Math.min(top, window.innerHeight - 360)) // 360px fits the title, search and a few rows
  // drawn into <body> so the sliding panel's overflow or transform can't clip or move it
  return createPortal(
    <div className="reaction-picker-place" style={{ paddingTop: placedTop }}>
      <div className="reaction-picker" role="dialog" aria-label={title} style={{ maxHeight: `calc(100vh - ${placedTop + 12}px)` }}>
        <div className="reaction-picker-head">
          <span className="reaction-picker-title">{title}</span>
          <button type="button" className="reaction-picker-close" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <input
          ref={searchRef}
          className="reaction-picker-search"
          type="search"
          value={query}
          placeholder={placeholder}
          aria-label="Search"
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="reaction-picker-list">
          {suggested && !query && (
            <div className="reaction-picker-suggested">
              <span className="reaction-picker-suggested-tag">Suggested</span>
              {row(suggested, 'suggested')}
            </div>
          )}
          {shown.map((option) => row(option))}
          {shown.length === 0 && <p className="reaction-picker-empty">Nothing matches "{query}"</p>}
        </div>
      </div>
    </div>,
    document.body,
  )
}