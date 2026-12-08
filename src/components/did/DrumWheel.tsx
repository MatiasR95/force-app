import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// A vertical drum (the iOS-picker feel) for one number: flick to scroll, it snaps
// to a value, items curve away on a cylinder. Tap the centred value to type an
// exact number; tap a neighbour to roll to it. A light tick (Android) on every
// value it passes. Item heights are in rem so it scales with "Texto grande".

const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString('es-AR')

export function DrumWheel({ values, value, onChange, label, planValue, decimal = false }: {
  values: number[]; value: number; onChange: (v: number) => void
  label: string
  /** the coach's number — gets a small chalk dot so you always find your way back */
  planValue?: number | null
  decimal?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const items = useRef<Array<HTMLDivElement | null>>([])
  const idx = Math.max(0, values.findIndex((v) => Math.abs(v - value) < 1e-6))
  const live = useRef(idx)       // index under the lens right now (while scrolling)
  const settle = useRef<number>(0)
  const raf = useRef<number>(0)
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState('')

  const itemH = () => (ref.current?.querySelector<HTMLElement>('.drum-item')?.offsetHeight || 46)

  // curve every visible item by its distance from the lens
  const paint = () => {
    const el = ref.current
    if (!el) return
    const h = itemH()
    const pos = el.scrollTop / h
    const lo = Math.max(0, Math.floor(pos) - 4), hi = Math.min(values.length - 1, Math.ceil(pos) + 4)
    for (let i = lo; i <= hi; i++) {
      const it = items.current[i]
      if (!it) continue
      const d = i - pos
      const a = Math.max(-1, Math.min(1, d / 3))
      it.style.transform = `rotateX(${-a * 62}deg) scale(${1 - Math.abs(a) * 0.12})`
      it.style.opacity = String(1 - Math.abs(a) * 0.72)
    }
  }

  // land on the current value (first paint, and whenever the list is rebuilt —
  // e.g. the kg step changed and the values around it moved)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.scrollTop = idx * itemH()
    live.current = idx
    paint()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values])

  // an outside change (a "volver al plan" reset) rolls the drum to it
  useEffect(() => {
    const el = ref.current
    if (!el || live.current === idx) return
    live.current = idx
    el.scrollTo({ top: idx * itemH(), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx])

  const onScroll = () => {
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(paint)
    const el = ref.current!
    const i = Math.max(0, Math.min(values.length - 1, Math.round(el.scrollTop / itemH())))
    if (i !== live.current) {
      live.current = i
      try { navigator.vibrate?.(3) } catch { /* no-op */ }
    }
    // commit once the wheel comes to rest (scrollend isn't on older iOS)
    window.clearTimeout(settle.current)
    settle.current = window.setTimeout(() => {
      const v = values[live.current]
      if (v != null && Math.abs(v - value) > 1e-6) onChange(v)
    }, 90)
  }
  useEffect(() => () => { window.clearTimeout(settle.current); cancelAnimationFrame(raf.current) }, [])

  const tap = (i: number) => {
    if (i === live.current) { setDraft(fmt(values[i])); setTyping(true); return }
    ref.current?.scrollTo({ top: i * itemH(), behavior: 'smooth' })
  }
  const commitTyped = () => {
    setTyping(false)
    const v = Number(draft.replace(/\s/g, '').replace(',', '.'))
    if (Number.isFinite(v) && v >= 0 && v < 1000) onChange(decimal ? Math.round(v * 100) / 100 : Math.round(v))
  }

  return (
    <div className="relative min-w-0">
      <div className="relative">
        <div ref={ref} className="drum" onScroll={onScroll} role="listbox" aria-label={label}
          aria-activedescendant={undefined}>
          <div className="drum-pad" />
          {values.map((v, i) => (
            <div key={`${v}-${i}`} ref={(el) => { items.current[i] = el }}
              role="option" aria-selected={i === idx}
              className="drum-item" data-on={i === idx ? '' : undefined}
              data-plan={planValue != null && Math.abs(v - planValue) < 1e-6 ? '' : undefined}
              onClick={() => tap(i)}>
              <span className="drum-num">{fmt(v)}</span>
            </div>
          ))}
          <div className="drum-pad" />
        </div>
        {typing && (
          <input autoFocus className="drum-input" inputMode={decimal ? 'decimal' : 'numeric'}
            aria-label={`${label}: escribí el número`}
            value={draft} onChange={(e) => setDraft(e.target.value)}
            onBlur={commitTyped} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
        )}
      </div>
    </div>
  )
}

/** The kg list around `value`: ±60 steps of `step`, never below 0, always holding
 *  `value` and the plan's number exactly (even off the step grid). */
export function kgValues(value: number, step: number, plan?: number | null): number[] {
  const out = new Set<number>()
  for (let k = -60; k <= 60; k++) {
    const v = Math.round((value + k * step) * 100) / 100
    if (v >= 0) out.add(v)
  }
  if (plan != null && plan >= 0) out.add(plan)
  return [...out].sort((a, b) => a - b)
}

export const intValues = (lo: number, hi: number): number[] => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
