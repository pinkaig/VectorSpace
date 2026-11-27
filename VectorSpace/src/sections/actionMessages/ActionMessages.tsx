/**
 * @file        ActionMessages.tsx
 * @project     Spatial Experience Builder
 * @author      Chloe Lau Rey En
 * @brief       The short dark messages docked just above the editor's bottom-right bar ("Moved Pedestal",
 *              "Undid: Made Zone 2"), as in the prototype. Several stack up, newest nearest the bar,
 *              and each eases out on its own.
 * @responsibility
 *              useActionMessages holds the list and the timers; ActionMessages only draws it. The
 *              editor renders it inside the bar's own container, so it always sits right above the bar.
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import { useCallback, useEffect, useRef, useState } from 'react'
import './actionMessages.css'

const SHOW_MS = 2500 // how long each message stays before it eases out
const LEAVE_MS = 300 // the ease-out itself
const MOST = 3 // a 4th message pushes the oldest out early

// change: an ordinary edit (dark); saved: something kept (green); undo: Undo or Redo (purple); warn: it didn't go as asked (amber)
export type ActionTone = 'change' | 'saved' | 'undo' | 'warn'

interface ActionMessage {
  id: number
  text: string
  tone: ActionTone
  leaving: boolean
}

export function useActionMessages() {
  const [messages, setMessages] = useState<ActionMessage[]>([])
  const nextId = useRef(0)
  const timers = useRef(new Set<number>())

  const later = useCallback((run: () => void, ms: number) => {
    const timer = window.setTimeout(() => { timers.current.delete(timer); run() }, ms)
    timers.current.add(timer)
  }, [])
  // starts a message's ease-out, then takes it away
  const leave = useCallback((id: number) => {
    setMessages((list) => list.map((item) => (item.id === id ? { ...item, leaving: true } : item)))
    later(() => setMessages((list) => list.filter((item) => item.id !== id)), LEAVE_MS)
  }, [later])

  const push = useCallback((text: string, tone: ActionTone = 'change') => {
    nextId.current += 1
    const id = nextId.current
    setMessages((list) => {
      const showing = list.filter((item) => !item.leaving)
      if (showing.length >= MOST) later(() => leave(showing[0].id), 0) // too many: the oldest goes now
      return [...list, { id, text, tone, leaving: false }]
    })
    later(() => leave(id), SHOW_MS)
  }, [later, leave])

  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), []) // nothing fires after the editor closes

  return { messages, push }
}

export function ActionMessages({ messages }: { messages: readonly ActionMessage[] }) {
  // always on the page, even empty: screen readers only announce a live region that was already there when
  // its text arrived. It takes no clicks (pointer-events: none in the CSS), so an empty one is harmless.
  return (
    <div className="action-messages" role="status" aria-live="polite">
      {messages.map((message) => (
        <div key={message.id} className={`action-message tone-${message.tone}${message.leaving ? ' leaving' : ''}`}>{message.text}</div>
      ))}
    </div>
  )
}
