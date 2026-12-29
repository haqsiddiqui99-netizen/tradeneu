/**
 * Lets the trader park the round AI button anywhere on screen.
 *
 * The spot is kept as the distance from the right and bottom edges and clamped
 * by CSS (`--fab-r` / `--fab-b` in homeBoard.css), so it stays reachable when
 * the window shrinks.
 */

const LS_SPOT = 'suplexity-dash-ai-spot'
const EDGE = 8
const DRAG_THRESHOLD = 6
const KEY_STEP = 24

type Spot = { r: number; b: number }

function readSpot(): Spot | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(LS_SPOT) ?? 'null')
    if (!v || typeof v !== 'object') return null
    const { r, b } = v as Partial<Spot>
    return typeof r === 'number' && typeof b === 'number' && Number.isFinite(r) && Number.isFinite(b) ? { r, b } : null
  } catch {
    return null
  }
}

export function makeAiFabDraggable(btn: HTMLButtonElement, onOpen: () => void): void {
  const paint = (spot: Spot) => {
    btn.style.setProperty('--fab-r', `${spot.r}px`)
    btn.style.setProperty('--fab-b', `${spot.b}px`)
    btn.classList.toggle('sx-ai-fab--left', spot.r > window.innerWidth / 2)
  }
  /** Where the button really is, after CSS has clamped it. */
  const current = (): Spot => {
    const cs = getComputedStyle(btn)
    return { r: parseFloat(cs.right) || EDGE, b: parseFloat(cs.bottom) || EDGE }
  }
  const save = () => {
    const spot = current()
    paint(spot)
    try {
      localStorage.setItem(LS_SPOT, JSON.stringify(spot))
    } catch {
      /* private mode: the spot just isn't remembered */
    }
  }

  const saved = readSpot()
  if (saved) paint(saved)

  let handledAt = 0

  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary) return
    const from = current()
    const { clientX, clientY, pointerId } = e
    let moved = false
    const move = (m: PointerEvent) => {
      if (m.pointerId !== pointerId) return
      const dx = m.clientX - clientX
      const dy = m.clientY - clientY
      if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
      moved = true
      btn.classList.add('sx-ai-fab--dragging')
      paint({ r: from.r - dx, b: from.b - dy })
    }
    const stop = (u: PointerEvent) => {
      if (u.pointerId !== pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      btn.classList.remove('sx-ai-fab--dragging')
      handledAt = Date.now()
      if (moved) save()
      else if (u.type === 'pointerup') onOpen()
    }
    try {
      btn.setPointerCapture(pointerId)
    } catch {
      /* the window listeners still follow the pointer */
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  })

  // Opening happens on pointerup, because browsers can drop the click for the
  // first tap after a touch drag. Clicks without a pointer (Enter, Space, screen
  // readers) still come through here.
  btn.addEventListener('click', () => {
    if (Date.now() - handledAt > 700) onOpen()
  })

  btn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') handledAt = 0
    const d: [number, number] | undefined = (
      { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>
    )[e.key]
    if (!d) return
    e.preventDefault()
    const p = current()
    paint({ r: Math.max(EDGE, p.r + d[0] * KEY_STEP), b: Math.max(EDGE, p.b + d[1] * KEY_STEP) })
    save()
  })
}
