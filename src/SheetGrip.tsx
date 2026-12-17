import { useLayoutEffect, useRef, useState } from 'react'

const sizes = ['map', 'split', 'large'] as const
const names = ['More map', 'Split view', 'More planner']
export function SheetGrip() {
  const [size, setSize] = useState(1)
  const drag = useRef<{ pointer: number; y: number; panel: HTMLElement } | undefined>(undefined)
  const moved = useRef(false)
  const grip = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const button = grip.current!
    // Only this handle owns the swipe. Native fling suppression can otherwise
    // swallow the next tap on an itinerary action after a quick resize.
    function ownTouch(event: TouchEvent) {
      if (event.cancelable) event.preventDefault()
    }
    button.addEventListener('touchstart', ownTouch, { passive: false })
    return () => button.removeEventListener('touchstart', ownTouch)
  }, [])
  function finish(y?: number) {
    const state = drag.current
    if (!state) return
    drag.current = undefined
    state.panel.style.removeProperty('transform')
    if (y === undefined) return
    const dy = y - state.y
    if (Math.abs(dy) > 28) {
      setSize(
        Math.max(
          0,
          Math.min(2, size - Math.sign(dy) * (Math.abs(dy) > window.innerHeight * 0.28 ? 2 : 1)),
        ),
      )
    }
  }
  return (
    <button
      type="button"
      ref={grip}
      className="sheet-grip"
      data-size={sizes[size]}
      aria-label={'Resize planner · ' + names[size]}
      title="Drag or tap to resize"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        const panel = e.currentTarget.parentElement!
        drag.current = { pointer: e.pointerId, y: e.clientY, panel }
        moved.current = false
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const state = drag.current
        if (!state || state.pointer !== e.pointerId) return
        const dy = e.clientY - state.y
        if (Math.abs(dy) > 5) moved.current = true
        // Give immediate feedback, but only resize the WebGL buffer on release.
        state.panel.style.transform = 'translateY(' + Math.max(-25, Math.min(25, dy * 0.4)) + 'px)'
      }}
      onPointerUp={(e) => {
        if (drag.current?.pointer !== e.pointerId) return
        if (e.pointerType === 'touch' && !moved.current && Math.abs(e.clientY - drag.current.y) <= 5) {
          moved.current = true
          setSize((size + 1) % 3)
        }
        finish(e.clientY)
      }}
      onLostPointerCapture={() => finish()}
      onPointerCancel={() => finish()}
      onClick={(e) => {
        if (!e.detail || !moved.current) setSize((size + 1) % 3)
      }}
      onKeyDown={(e) => {
        const level = (
          {
            Home: 0,
            End: 2,
            ArrowUp: Math.min(2, size + 1),
            ArrowDown: Math.max(0, size - 1),
          } as Record<string, number>
        )[e.key]
        if (level === undefined) return
        e.preventDefault()
        e.stopPropagation()
        setSize(level)
      }}
    />
  )
}
