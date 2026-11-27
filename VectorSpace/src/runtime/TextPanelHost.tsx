/**
 * @file        TextPanelHost.tsx
 * @brief       Renders the text store's open overlay panels as accessible DOM.
 *
 * @responsibility
 * The only place a TextNode tree becomes React elements. Subscribes to
 * TextSystem.store and renders every open `panel`- or `card`-mode entry as a
 * role="dialog": labelled heading, visible keyboard-reachable close (X)
 * control, focus moved in on open and returned on close, lang set on the
 * container. A panel closes only by its X, by Escape (top panel only, see
 * panelKeys.ts) or by its auto-close timer, which TextSystem.tick() drives
 * from the viewport's frame loop. Clicks elsewhere do not close it. A card
 * also shows its media (MediaView) and caption under the title, and its
 * body scrolls when the text is long. Links open in a new tab
 * with rel="noopener noreferrer". No HTML ever: text renders as React children,
 * so author content cannot become markup. An error panel shows
 * "Content unavailable"; an empty text renders nothing rather than an
 * empty panel.
 *
 * @documentation
 * Larger system guide: https://github.com/gsherman01/Project5_Team17_DoReMi-yaki/wiki/Text-System sections 4, 12 and 14
 * Links point at the project wiki; migration is still in progress.
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { InlineNode, PanelStatus, TextNode, TextSnapshot, TextSystem } from '../../packages/text/src/index'
import { X, ZoomIn } from 'lucide-react'
import MediaView from './MediaView'
import { handlePanelKey } from './panelKeys'
import { isInspectOpen } from './inspectState'

/** What the viewport tells a card about the thing it belongs to (Play only). */
export interface CardView {
  /** The thing's outline in window pixels; null when it has none or is out of sight. */
  boxFor(attachmentId: string): { left: number; right: number; top: number; bottom: number } | null
  /** The card belongs to a thing in the room, whether or not the visitor can see it right now. */
  hasThing(attachmentId: string): boolean
  /** Walks the visitor up to the thing. */
  lookCloser(attachmentId: string): void
  /** A card closed: in Walk, with none left open, back to looking around with the crosshair. */
  resumeLook(): void
}

const CARD_GAP = 22 // between the thing and its card, where the pointer sits
const EDGE = 16
const TOP_CLEAR = 190 // keeps the card under Play's banner and controls, when it fits
const NARROW = 720 // phones: the card stays at the bottom instead (styles.css)

/** Keeps a card beside its thing, on the side with more room, following it as the visitor moves. */
function useBesideThing(dialogRef: RefObject<HTMLDivElement | null>, cardView: RefObject<CardView> | undefined, attachmentId: string, on: boolean) {
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!on || !dialog || !cardView) return
    let frame = 0
    // the side is picked once, so the card does not jump across as the visitor looks around
    let side: 'left' | 'right' | null = null
    const place = () => {
      frame = requestAnimationFrame(place)
      if (window.innerWidth < NARROW) return // phones: the card stays at the bottom (styles.css)
      const box = cardView.current.boxFor(attachmentId)
      const width = dialog.offsetWidth
      const height = dialog.offsetHeight
      if (!box) {
        // out of sight: wait at the screen edge on its side, with no pointer, until the thing comes back.
        // A card whose thing hasn't been seen yet keeps its usual place.
        if (!side) return
        const x = side === 'right' ? window.innerWidth - width - EDGE : EDGE
        const top = Number(dialog.dataset.top ?? TOP_CLEAR)
        dialog.dataset.away = ''
        dialog.style.transform = `translate(${Math.round(x)}px, ${Math.round(top)}px)`
        return
      }
      delete dialog.dataset.away
      side ??= window.innerWidth - box.right >= box.left ? 'right' : 'left'
      const wanted = side === 'right' ? box.right + CARD_GAP : box.left - CARD_GAP - width
      const x = Math.max(EDGE, Math.min(window.innerWidth - width - EDGE, wanted))
      const middle = (box.top + box.bottom) / 2
      const y = Math.max(EDGE, Math.min(window.innerHeight - height - EDGE, Math.max(TOP_CLEAR, middle - height / 2)))
      dialog.dataset.side = side
      dialog.dataset.top = String(Math.round(y))
      dialog.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
      dialog.style.setProperty('--pointer-y', `${Math.round(Math.max(28, Math.min(height - 28, middle - y)))}px`)
    }
    place()
    const clear = () => {
      if (window.innerWidth >= NARROW) return
      delete dialog.dataset.side
      delete dialog.dataset.away
      dialog.style.transform = ''
    }
    window.addEventListener('resize', clear)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', clear)
    }
  }, [dialogRef, cardView, attachmentId, on])
}

// modes this host draws; 'label', 'surface' and 'dialogue' are reserved and draw nothing yet
const RENDERED_MODES: ReadonlySet<PanelStatus['mode']> = new Set(['panel', 'card'])

const renderInline = (nodes: InlineNode[], keyPrefix: string): ReactNode[] =>
  nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{node.value}</Fragment>
      case 'strong':
        return <strong key={key}>{renderInline(node.children, key)}</strong>
      case 'emphasis':
        return <em key={key}>{renderInline(node.children, key)}</em>
      case 'code':
        return <code key={key}>{node.value}</code>
      case 'break':
        return <br key={key} />
      case 'link':
        return (
          <a key={key} href={node.href} target="_blank" rel="noopener noreferrer">
            {renderInline(node.children, key)}
          </a>
        )
    }
  })

const renderBlock = (node: TextNode, index: number): ReactNode => {
  const key = `block-${index}`
  switch (node.type) {
    case 'paragraph':
      return <p key={key}>{renderInline(node.children, key)}</p>
    case 'heading': {
      // the panel title is the dialog's h2, so content headings start at h3
      const Tag = `h${node.level + 2}` as 'h3' | 'h4' | 'h5'
      return <Tag key={key}>{renderInline(node.children, key)}</Tag>
    }
    case 'list': {
      const items = node.items.map((item, itemIndex) => (
        <li key={`${key}-${itemIndex}`}>{renderInline(item, `${key}-${itemIndex}`)}</li>
      ))
      return node.ordered ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>
    }
  }
}

/** Draws a parsed text as React elements; shared with the editor's card preview so both look the same. */
export function TextNodes({ nodes }: { nodes: TextNode[] }) {
  return <>{nodes.map(renderBlock)}</>
}

function PanelDialog({ panel, nodes, modal, cardView, onClose }: {
  panel: PanelStatus
  nodes: TextNode[] | undefined
  modal: boolean
  cardView?: RefObject<CardView>
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // move focus in on open, hand it back to wherever it was on close
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.focus()
    return () => previous?.focus()
  }, [])
  const headingId = `${panel.id}-title`
  const isCard = panel.mode === 'card'
  useBesideThing(dialogRef, cardView, panel.attachmentId, isCard && !modal)
  // asked once: whether this card has a thing to walk up to (it may be behind the visitor)
  const [hasThing] = useState(() => isCard && !!cardView?.current.hasThing(panel.attachmentId))
  return (
    <div
      ref={dialogRef}
      className={['text-panel', isCard && 'text-card', modal && 'modal'].filter(Boolean).join(' ')}
      role="dialog"
      aria-modal={modal || undefined}
      aria-labelledby={panel.title ? headingId : undefined}
      aria-label={panel.title ? undefined : isCard ? 'Information card' : 'Information panel'}
      lang={panel.lang}
      tabIndex={-1}
    >
      <header className="text-panel-header">
        {panel.title && <h2 id={headingId}>{panel.title}</h2>}
        <button type="button" className="text-panel-close" onClick={onClose} aria-label="Close">{isCard ? <X size={18} strokeWidth={2.6} aria-hidden="true" /> : '×'}</button>
      </header>
      {isCard && panel.media && <MediaView media={panel.media} autoplay={!!panel.media.play} />}
      <div className="text-panel-body">
        {panel.state === 'error' ? <p className="text-panel-error">Content unavailable</p> : nodes?.map(renderBlock)}
      </div>
      {hasThing && (
        <button type="button" className="text-card-closer" onClick={() => cardView?.current.lookCloser(panel.attachmentId)}>
          <ZoomIn size={18} strokeWidth={2.4} aria-hidden="true" />Look closer
        </button>
      )}
    </div>
  )
}

export default function TextPanelHost({ text, cardView }: { text: TextSystem; cardView?: RefObject<CardView> }) {
  const [snapshot, setSnapshot] = useState<TextSnapshot>(() => text.store.getSnapshot())
  useEffect(() => text.store.subscribe(setSnapshot), [text])

  const overlayPanels = snapshot.panels.filter((panel) => {
    if (!RENDERED_MODES.has(panel.mode)) return false
    // an empty text renders nothing rather than an empty panel; a card with media still shows
    if (panel.state !== 'error' && !panel.title && !panel.media && (text.getNodes(panel.id)?.length ?? 0) === 0) return false
    return true
  })

  const hasOverlay = overlayPanels.length > 0
  // Walk with a mouse locks the pointer for looking around; a card that opens hands the
  // mouse back, so the visitor can read it, scroll it and press its X
  useEffect(() => {
    if (!hasOverlay) return
    const release = () => {
      // closed already (its X takes the mouse back for Walk, CardView.resumeLook): keep that lock
      if (text.store.getSnapshot().panels.length === 0) return
      if (document.pointerLockElement) document.exitPointerLock()
    }
    release()
    // the click that opens a card can also be the one that asked for the lock, which the
    // browser grants a moment later; release it then too, for as long as a card is open
    document.addEventListener('pointerlockchange', release)
    return () => document.removeEventListener('pointerlockchange', release)
  }, [hasOverlay, text])
  useEffect(() => {
    if (!hasOverlay) return
    // capture phase, so this runs before RuntimeView's Escape ("leave Play") and the
    // editor's Escape ("clear selection"); a handled Escape stops there
    const onKeyDown = (event: KeyboardEvent) => {
      if (isInspectOpen()) return // Look closer is on top: its Esc goes back from it, not this card
      if (!handlePanelKey(event, text)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      cardView?.current.resumeLook()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [hasOverlay, text, cardView])

  if (!hasOverlay) return null
  return (
    <div className="text-panel-layer">
      {snapshot.modalOpen && <div className="text-panel-backdrop" />}
      {overlayPanels.map((panel) => (
        <PanelDialog
          key={panel.id}
          panel={panel}
          nodes={text.getNodes(panel.id)}
          cardView={cardView}
          modal={snapshot.modalOpen && panel.id === snapshot.topPanelId}
          onClose={() => {
            text.close({ panelId: panel.id })
            // Walk: closing the card goes straight back to the crosshair (no click on the view needed)
            cardView?.current.resumeLook()
          }}
        />
      ))}
    </div>
  )
}
