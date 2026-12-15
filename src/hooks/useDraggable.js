import { useRef, useState } from 'react'

const STORAGE_KEY = 'chat-widget-position'
const MARGIN = 16 // px always kept between the element and the edge of the screen
const START = { x: 1, y: 1 } // bottom right
const DRAG_THRESHOLD = 5 // px a press can wander and still count as a click
const KEY_STEP = 0.05 // how far one arrow key press moves it, as a share of the screen

const clamp = (n) => Math.min(1, Math.max(0, n))

function savedPosition() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) return { x: clamp(saved.x), y: clamp(saved.y) }
  } catch {
    // Storage blocked or unreadable: start in the corner.
  }
  return START
}

function save(position) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(position))
  } catch {
    // Storage blocked: the position just isn't remembered.
  }
}

// Where an edge at `start` sits in the free space, from 0 (left or top) to 1 (right or bottom).
// When the element fills the screen there is nowhere to move, so it keeps `fallback`.
function fraction(start, size, viewport, fallback) {
  const free = viewport - 2 * MARGIN - size
  return free > 0 ? clamp((start - MARGIN) / free) : fallback
}

/**
 * Lets a fixed element be dragged anywhere on screen, and remembers where.
 *
 * The position is a share of the free space on each axis (0 = left or top, 1 = right
 * or bottom), not pixels. So the element stays fully on screen at any window size, and
 * different elements (the launcher and the open panel) can share one position.
 * `placement` puts it there in CSS alone, with framer-motion's x and y as a percentage
 * of the element's own size, so nothing has to be measured before the first paint.
 *
 * Spread `handleProps` on the part people grab. It moves the closest [data-draggable]
 * ancestor; presses that start on a [data-no-drag] element are left alone.
 */
export function useDraggable() {
  const [position, setPosition] = useState(savedPosition)
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef(null)
  const justDraggedRef = useRef(false)

  function moveTo(next) {
    setPosition(next)
    save(next)
  }

  function endDrag(event) {
    const drag = dragRef.current
    if (!drag || event.pointerId !== drag.pointerId) return
    dragRef.current = null
    if (!drag.moved) return
    save(drag.last)
    setDragging(false)
    // The browser sends a click right after letting go; it shouldn't open or close anything.
    justDraggedRef.current = true
    setTimeout(() => (justDraggedRef.current = false))
  }

  const handleProps = {
    onPointerDown(event) {
      if (event.button !== 0 || event.target.closest('[data-no-drag]')) return
      const element = event.currentTarget.closest('[data-draggable]') ?? event.currentTarget
      const { left, top, width, height } = element.getBoundingClientRect()
      // Keep getting this pointer's moves even when a quick mouse leaves the handle.
      event.currentTarget.setPointerCapture(event.pointerId)
      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        left,
        top,
        width,
        height,
        moved: false,
        last: position,
      }
    },
    onPointerMove(event) {
      const drag = dragRef.current
      if (!drag || event.pointerId !== drag.pointerId) return
      const dx = event.clientX - drag.startX
      const dy = event.clientY - drag.startY
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return
        drag.moved = true
        setDragging(true)
      }
      const { clientWidth, clientHeight } = document.documentElement
      drag.last = {
        x: fraction(drag.left + dx, drag.width, clientWidth, drag.last.x),
        y: fraction(drag.top + dy, drag.height, clientHeight, drag.last.y),
      }
      setPosition(drag.last)
    },
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
  }

  // Arrow keys move it too, for people not using a mouse or touch screen.
  function onKeyDown(event) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    if (!step) return
    event.preventDefault()
    moveTo({ x: clamp(position.x + step[0] * KEY_STEP), y: clamp(position.y + step[1] * KEY_STEP) })
  }

  const { x, y } = position
  return {
    placement: {
      left: `calc(${MARGIN}px + (100% - ${2 * MARGIN}px) * ${x})`,
      top: `calc(${MARGIN}px + (100% - ${2 * MARGIN}px) * ${y})`,
      x: `${-x * 100}%`,
      y: `${-y * 100}%`,
      // Open and close animations grow from, and shrink toward, the side it is docked on.
      originX: x,
      originY: y,
    },
    dragging,
    handleProps,
    onKeyDown,
    wasJustDragged: () => justDraggedRef.current,
    reset: () => moveTo(START),
  }
}
