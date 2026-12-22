import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

// FORCE is a portrait app. Installed on Android the manifest already locks it, but
// iPhones ignore that lock (and so does any browser tab), so a phone laid on the bench
// re-flowed every screen sideways. A web app can't stop iOS from rotating; it can
// refuse to be used that way. The app stays mounted underneath, so sets, scroll and
// the rest timer are exactly where they were when the phone comes back upright.
//
// The DEVICE's orientation, never the `(orientation: landscape)` media query: that one
// compares viewport sides, and an open keyboard can make a portrait phone "landscape".

const SIDEWAYS_MAX = 600 // short side in CSS px: phones only, tablets and desktops rotate freely

function isSideways(): boolean {
  if (Math.min(screen.width, screen.height) >= SIDEWAYS_MAX) return false
  if (!window.matchMedia?.('(pointer: coarse)').matches) return false
  const type = screen.orientation?.type
  if (type) return type.startsWith('landscape')
  // iOS before 16.4
  return Math.abs(Number((window as unknown as { orientation?: number }).orientation ?? 0)) === 90
}

export function RotateGuard() {
  const [sideways, setSideways] = useState(isSideways)
  useEffect(() => {
    const sync = () => setSideways(isSideways())
    const so = screen.orientation
    so?.addEventListener?.('change', sync)
    window.addEventListener('orientationchange', sync)
    window.addEventListener('resize', sync)
    return () => {
      so?.removeEventListener?.('change', sync)
      window.removeEventListener('orientationchange', sync)
      window.removeEventListener('resize', sync)
    }
  }, [])

  if (!sideways) return null
  // on <body>: #root is its own stacking context, and the sheets portal out above it
  return createPortal(
    <div className="rot-guard" data-theme="dark" role="alert">
      <svg className="rot-phone" viewBox="0 0 64 64" width="72" height="72" aria-hidden>
        <rect x="18" y="6" width="28" height="52" rx="6" />
        <path d="M28 52h8" />
      </svg>
      <div>
        <p className="heading rot-title">Girá el teléfono</p>
        <p className="rot-sub">FORCE se usa en vertical. Todo sigue donde lo dejaste.</p>
      </div>
    </div>,
    document.body,
  )
}
