/**
 * @file        useWheelScrollsSideways.ts
 * @date        2026-11-18
 * @brief       Lets a normal (up/down) mouse wheel scroll a sideways strip.
 *
 * @responsibility
 * Turns vertical wheel movement over the element into horizontal scrolling, so a
 * mouse user can move along the catalogue strip without dragging the scrollbar.
 *
 * @inputs
 * None. Attach the returned ref to the element that has `overflow-x: auto`.
 *
 * @outputs
 * A callback ref.
 *
 * @boundary
 * Only acts when the element can actually scroll sideways in that direction; at
 * either end, or when the content fits, the wheel is left alone. Sideways input from
 * a trackpad or tilt-wheel is also left alone, since the browser already handles it.
 */
import { useCallback, useRef } from 'react'

// deltaMode 1 = lines, 2 = pages (Firefox can report lines); turn both into pixels
const LINE_PX = 40

export function useWheelScrollsSideways<T extends HTMLElement>() {
  const cleanup = useRef<(() => void) | null>(null)

  return useCallback((element: T | null) => {
    cleanup.current?.()
    cleanup.current = null
    if (!element) return

    const onWheel = (event: WheelEvent) => {
      // already sideways (trackpad swipe, shift+wheel): the browser does this itself
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return

      const unit = event.deltaMode === 1 ? LINE_PX : event.deltaMode === 2 ? element.clientWidth : 1
      const delta = event.deltaY * unit
      const maxLeft = element.scrollWidth - element.clientWidth
      const atStart = element.scrollLeft <= 0
      const atEnd = element.scrollLeft >= maxLeft - 1
      if (maxLeft <= 0 || (delta < 0 && atStart) || (delta > 0 && atEnd)) return

      event.preventDefault() // stop the page scrolling as well
      element.scrollLeft += delta
    }

    // React's onWheel is passive, so preventDefault would be ignored: add it by hand
    element.addEventListener('wheel', onWheel, { passive: false })
    cleanup.current = () => element.removeEventListener('wheel', onWheel)
  }, [])
}
