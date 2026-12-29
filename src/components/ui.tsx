import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

// FORCE visual vocabulary as small primitives (see brand §4).

export function Spine({ className = '' }: { className?: string }) {
  return <div className={`spine self-stretch ${className}`} />
}

export function Kicker({ children }: { children: ReactNode }) {
  return <div className="kicker">{children}</div>
}

export function Card({ children, className = '', spine = false }: {
  children: ReactNode; className?: string; spine?: boolean
}) {
  return (
    <div className={`card flex ${className}`}>
      {spine && <Spine className="mr-3" />}
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  )
}

export function StatHero({ value, label, suffix }: { value: ReactNode; label: string; suffix?: string }) {
  return (
    <div className="text-center">
      <div className="flex items-end justify-center gap-1">
        <span className="text-gold/40 text-2xl font-black leading-none">[</span>
        <span className="text-gold text-4xl font-black leading-none tabular-nums">{value}</span>
        {suffix && <span className="text-gold/70 text-sm font-bold mb-1">{suffix}</span>}
        <span className="text-gold/40 text-2xl font-black leading-none">]</span>
      </div>
      <div className="mt-1.5 text-[0.62rem] font-bold uppercase tracking-micro text-white/50">{label}</div>
    </div>
  )
}

// Session map (Entrenar): one notch per exercise/block instead of a single bar —
// the member sees the SHAPE of the session (how many stops, where they are).
// Each segment fills with its own progress; the current one breathes gold.
export function SegmentRail({ segments, current, struck }: {
  segments: number[]; current: number
  /** steps the member left undone on purpose — drawn as a chalk-struck notch */
  struck?: boolean[]
}) {
  return (
    <div className="flex items-center gap-1" role="progressbar"
      aria-valuenow={Math.min(current + 1, segments.length)} aria-valuemax={segments.length}>
      {segments.map((f, i) => {
        const pct = Math.max(0, Math.min(100, f * 100))
        return (
          <div key={i}
            className={`flex-1 h-1 rounded-full overflow-hidden bg-white/10 ${struck?.[i] ? 'seg-skip' : i === current && pct < 100 ? 'seg-live' : ''}`}>
            <span className="block h-full rounded-full bg-gold-fill"
              style={{ width: `${pct}%`, transition: 'width .4s cubic-bezier(.22,1,.36,1)' }} />
          </div>
        )
      })}
    </div>
  )
}

// The filter pill. The visible capsule stays 30px — a row of 44px pills reads as
// a row of buttons and drowns the board it filters — but the BUTTON is 44px tall,
// so the thumb target meets the floor. Visual weight and hit area, decoupled.
export function Pill({ active, children, onClick }: {
  active?: boolean; children: ReactNode; onClick?: () => void
}) {
  return (
    <button
      onClick={onClick} aria-pressed={active}
      className="min-h-[44px] shrink-0 grid place-items-center active:scale-95 transition"
    >
      <span
        className={`px-3 py-1.5 rounded-full text-xs font-bold uppercase tracking-wide whitespace-nowrap
          ${active ? 'bg-gold text-ink' : 'bg-white/5 text-white/60 border border-white/10'}`}
      >
        {children}
      </span>
    </button>
  )
}

/** Matches .sheet-panel--out (motion.css). */
const SHEET_OUT_MS = 230

export function BottomSheet({ open, onClose, label = 'Panel', children }: {
  open: boolean; onClose: () => void; label?: string; children: ReactNode
}) {
  const [dragY, setDragY] = useState(0)
  const start = useRef<{ y: number; t: number } | null>(null)
  const dragging = useRef(false)
  const panel = useRef<HTMLDivElement>(null)
  // It leaves the way it came: every way of dismissing it (✕, the backdrop, Escape, the
  // swipe) plays the exit and only then tells the owner; an owner that closes it itself
  // (saving) gets the same exit, with the last content held until it's gone.
  const [leaving, setLeaving] = useState(false)
  const wasOpen = useRef(open)
  const held = useRef(children)
  if (open) held.current = children
  const timer = useRef<number | undefined>(undefined)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const dismiss = useRef(() => {
    if (timer.current != null) return
    if (calm()) { closeRef.current(); return }
    setLeaving(true)
    timer.current = window.setTimeout(() => { timer.current = undefined; wasOpen.current = false; closeRef.current(); setLeaving(false); setDragY(0) }, SHEET_OUT_MS)
  }).current
  useLayoutEffect(() => {
    if (wasOpen.current === open) return
    wasOpen.current = open
    window.clearTimeout(timer.current); timer.current = undefined
    if (open || calm()) { setLeaving(false); setDragY(0); return }
    setLeaving(true)
    timer.current = window.setTimeout(() => { timer.current = undefined; setLeaving(false); setDragY(0) }, SHEET_OUT_MS)
  }, [open])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  // Keyboard + screen-reader parity with the swipe-down gesture: Escape closes,
  // focus moves into the sheet on open and returns to whatever opened it on close,
  // and Tab is kept inside while it's up (it's a modal — the app behind is inert).
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    const el = panel.current
    el?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); dismiss(); return }
      if (e.key !== 'Tab' || !el) return
      const f = [...el.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      )].filter((n) => !n.hasAttribute('disabled'))
      if (!f.length) return
      const first = f[0], last = f[f.length - 1]
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      else if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); last.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); opener?.focus?.() }
  }, [open, dismiss])
  // Freeze every scroller behind the sheet (the app shell AND full-screen
  // overlays like Entrenar): otherwise a swipe on the sheet scrolls the
  // BACKGROUND and long content (e.g. the medal story) can't reach its button.
  useEffect(() => {
    if (!open) return
    const els = [...document.querySelectorAll<HTMLElement>('.app-scroll, [data-sheet-lock]')]
    const prev = els.map((el) => el.style.overflow)
    els.forEach((el) => { el.style.overflow = 'hidden' })
    return () => els.forEach((el, i) => { el.style.overflow = prev[i] })
  }, [open])
  if (!open && !leaving) return null
  const onStart = (e: React.TouchEvent) => { start.current = { y: e.touches[0].clientY, t: performance.now() }; dragging.current = true }
  const onMove = (e: React.TouchEvent) => {
    if (start.current == null) return
    setDragY(Math.max(0, e.touches[0].clientY - start.current.y))
  }
  const onEnd = () => {
    const s = start.current
    dragging.current = false; start.current = null
    // pulled down far enough, or flicked: a short fast swipe closes it too
    const speed = s ? dragY / Math.max(1, performance.now() - s.t) : 0
    if (dragY > 90 || (dragY > 24 && speed > 0.45)) dismiss(); else setDragY(0)
  }

  // Portal to <body>: the app shell's screen-transition wrappers use CSS `transform`,
  // which turns any ancestor into the containing block for `position: fixed`. Rendered
  // inline, the sheet was clipped to that box (ending at the nav) instead of the real
  // viewport, so its action button fell under the nav / home indicator. At body level
  // it fills the true screen and covers the nav while open.
  return createPortal(
    <div className="fixed inset-x-0 top-0 z-[70] flex items-end max-w-[448px] mx-auto" role="dialog" aria-modal="true"
      aria-label={label} style={{ pointerEvents: leaving ? 'none' : undefined, height: 'var(--app-vh, 100vh)', paddingTop: 'calc(var(--safe-top) + 0.75rem)' }}>
      <div className={`sheet-back absolute inset-0 bg-black/70 backdrop-blur-sm ${leaving ? 'sheet-back--out' : ''}`}
        onClick={dismiss} style={{ touchAction: 'none', ...(dragY && !leaving ? { opacity: Math.max(0.35, 1 - dragY / 480) } : {}) }} />
      {/* A tall sheet must never reach the very top of the screen: its grab handle and
          ✕ ended up under the status-bar clock (unreachable on installed Android, where
          the top inset reports 0 — see `--safe-top` in index.css). The panel is capped
          BELOW the inset plus a 12px strip of backdrop, so the close affordance always
          sits in free space — and the visible gap reads as a sheet, not a new screen. */}
      <div ref={panel} tabIndex={-1} className={`sheet-panel ${leaving ? 'sheet-panel--out' : ''} sheet-scroll relative w-full overflow-y-auto overscroll-contain rounded-t-[22px] border-t border-white/10 outline-none
        bg-surface-2 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]`}
        style={{ maxHeight: 'calc(var(--app-vh, 100vh) - var(--safe-top) - 0.75rem)', translate: dragY ? `0 ${dragY}px` : undefined, transition: dragging.current ? 'none' : undefined }}>
        <div className="sticky top-0 z-10 flex items-center justify-center pt-3 pb-2 bg-surface-2/95 backdrop-blur"
          onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd}>
          <div className="h-1.5 w-12 rounded-full bg-white/25" />
          {/* 44px target, 32px disc: the visual weight stays light, the thumb gets
              the full WCAG hit area */}
          <button onClick={dismiss} aria-label="Cerrar"
            className="absolute right-1 top-0 h-11 w-11 grid place-items-center text-white/60 active:scale-90">
            <span className="h-8 w-8 grid place-items-center rounded-full bg-white/8"><X size={18} /></span>
          </button>
        </div>
        {open ? children : held.current}
      </div>
    </div>,
    document.body,
  )
}
