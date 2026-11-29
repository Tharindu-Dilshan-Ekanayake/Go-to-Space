import { useEffect, useRef, useState } from 'react'

import { runtime } from '../game/runtime'
import { useGame } from '../store/game'
import { GRADIENTS } from './hud/style'

/** Joystick travel radius, in CSS pixels. */
const RADIUS = 56

/**
 * Phones and tablets: a finger is the main pointer. A laptop with a touchscreen reports
 * touch points too, but its main pointer is the mouse: it's treated as a "hybrid" - the
 * controls appear on the first touch and step aside again once the mouse or keyboard is used.
 */
function primaryIsTouch() {
  if (typeof window === 'undefined') return false
  return Boolean(window.matchMedia?.('(pointer: coarse)').matches)
}
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'])

/** The chunky round look of the HUD's buttons, sized in CSS pixels. */
const roundButton = (size, background) => ({
  width: size,
  height: size,
  background,
  border: '4px solid #111',
})

/**
 * On-screen controls for touch devices: a floating joystick that appears wherever the
 * left side of the screen is touched, and a jump button (hold it in the air on a jetpack
 * suit to fly). Everything else is walking onto things: a Cargo Pad, a shuttle bay, the
 * boarding ring.
 *
 * Writes straight into `runtime.input` and moves the knob through refs, so dragging
 * never re-renders React.
 */
export function TouchControls() {
  const [isTouch, setIsTouch] = useState(primaryIsTouch)
  const [hybrid] = useState(() => !primaryIsTouch())
  const baseRef = useRef(null)
  const knobRef = useRef(null)
  const active = useRef({ id: null, x: 0, y: 0 })
  // Under a panel the whole set steps aside (display: none, not unmounted), so no stick or
  // button sits over the popup or catches a tap meant for it.
  // Mid-trip too: nothing to steer.
  const panelOpen = useGame((s) => s.panel !== null || s.trip !== null)

  // A stick or button held as the panel opens lets go (its release would be hidden).
  useEffect(() => {
    if (!panelOpen) return
    active.current.id = null
    runtime.input.joyX = 0
    runtime.input.joyY = 0
    runtime.input.jump = false
  }, [panelOpen])

  // A touchscreen laptop starts with the mouse: the controls show on the first touch, and
  // hide again when the mouse is clicked or a movement key pressed. (Phones and tablets
  // keep them always.)
  useEffect(() => {
    if (!hybrid) return undefined
    const onPointer = (e) => {
      if (e.pointerType === 'touch') setIsTouch(true)
      else if (e.pointerType === 'mouse') setIsTouch(false)
    }
    const onKey = (e) => {
      if (MOVE_KEYS.has(e.code)) setIsTouch(false)
    }
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [hybrid])

  // Hidden (a hybrid laptop going back to the mouse): nothing may stay held.
  useEffect(() => {
    if (isTouch) return
    active.current.id = null
    runtime.input.joyX = 0
    runtime.input.joyY = 0
    runtime.input.jump = false
  }, [isTouch])

  useEffect(
    () => () => {
      runtime.input.joyX = 0
      runtime.input.joyY = 0
      runtime.input.jump = false
    },
    [],
  )

  if (!isTouch) return null

  const show = (x, y) => {
    const base = baseRef.current
    if (!base) return
    base.style.opacity = '1'
    base.style.left = `${x - RADIUS}px`
    base.style.top = `${y - RADIUS}px`
  }

  const onDown = (e) => {
    if (active.current.id !== null) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const rect = e.currentTarget.getBoundingClientRect()
    active.current = { id: e.pointerId, x: e.clientX - rect.left, y: e.clientY - rect.top }
    show(active.current.x, active.current.y)
  }

  const onMove = (e) => {
    const a = active.current
    if (a.id !== e.pointerId) return
    const rect = e.currentTarget.getBoundingClientRect()
    let dx = e.clientX - rect.left - a.x
    let dy = e.clientY - rect.top - a.y
    const len = Math.hypot(dx, dy)
    if (len > RADIUS) {
      dx = (dx / len) * RADIUS
      dy = (dy / len) * RADIUS
    }
    if (knobRef.current) knobRef.current.style.transform = `translate(${dx}px, ${dy}px)`
    // Unit direction times strength, with a small dead zone so a resting thumb
    // doesn't creep.
    const strength = Math.max(0, Math.min(len, RADIUS) / RADIUS - 0.08) / 0.92
    runtime.input.joyX = len > 0 ? (dx / Math.min(len, RADIUS)) * strength : 0
    runtime.input.joyY = len > 0 ? (-dy / Math.min(len, RADIUS)) * strength : 0
  }

  const onUp = (e) => {
    if (active.current.id !== e.pointerId) return
    active.current.id = null
    runtime.input.joyX = 0
    runtime.input.joyY = 0
    if (knobRef.current) knobRef.current.style.transform = 'translate(0px, 0px)'
    if (baseRef.current) baseRef.current.style.opacity = '0.35'
  }

  return (
    <div style={{ display: panelOpen ? 'none' : 'contents' }}>
      <div
        className="absolute bottom-0 left-0 z-10 h-[62%] w-[42%] touch-none"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <div
          ref={baseRef}
          // Resting low in the corner, clear of the menu tiles above it and the package
          // card below it: .touch-joy-rest in index.css.
          className="touch-joy-rest pointer-events-none absolute rounded-full border-4 border-white/70 bg-black/25"
          style={{
            width: RADIUS * 2,
            height: RADIUS * 2,
            opacity: 0.35,
          }}
        >
          <div
            ref={knobRef}
            className="absolute rounded-full border-4 border-black/40 bg-white/90 shadow-lg"
            style={{ width: RADIUS, height: RADIUS, left: RADIUS / 2, top: RADIUS / 2 }}
          />
        </div>
      </div>

      <button
        type="button"
        aria-label="Jump"
        className="touch-jump pp-btn pp-chunky absolute z-20 flex touch-none items-center justify-center rounded-full text-white"
        style={roundButton(70, GRADIENTS.slate)}
        onPointerDown={(e) => {
          e.preventDefault()
          runtime.input.jump = true
        }}
        onPointerUp={() => {
          runtime.input.jump = false
        }}
        onPointerCancel={() => {
          runtime.input.jump = false
        }}
        onPointerLeave={() => {
          runtime.input.jump = false
        }}
      >
        <span className="pp-gloss" style={{ borderRadius: '35px 35px 20px 20px' }} />
        <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" strokeWidth="3.5">
          <path d="M5 15l7-7 7 7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  )
}

export default TouchControls
