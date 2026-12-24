import { useEffect, useRef, useState } from 'react'
import type { Routine } from '../../lib/types'
import type { FiestaTag, FocusKind, WeekFocus } from '../../lib/cycle'
import { FOCUS_SHORT, FIESTA_LABEL } from '../../lib/cycle'
import { RollNumber } from '../../components/RollNumber'
import { ArrowRight, Check, ChevronDown, ChevronUp, Equal, Flag, Layers, Minus, Shuffle, SlidersHorizontal, TrendingDown, TrendingUp, Undo2, Zap } from 'lucide-react'

// PLAN · the explorer. A strip of weeks (each one says what kind of week it is),
// the week's focus in numbers, and a sticky bar of days. Whatever is selected is
// shown in full below, so any day of any week is two taps away.

const ICON: Record<FocusKind, typeof Flag> = {
  base: Flag, carga: TrendingUp, volumen: Layers, intensidad: Zap, exigente: TrendingUp, descarga: TrendingDown,
  liviana: Minus, variacion: Shuffle, retoma: Undo2, repite: Equal, ajuste: SlidersHorizontal,
}
const kgFmt = (v: number, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString('es-AR')
/** Scroll a horizontal scroller so `el` sits in its middle (rect-based: offsetLeft lies under sticky parents). */
function centreIn(sc: HTMLElement, el: HTMLElement, smooth: boolean) {
  const a = sc.getBoundingClientRect(), b = el.getBoundingClientRect()
  const left = sc.scrollLeft + (b.left - a.left) - (a.width - b.width) / 2
  sc.scrollTo({ left: Math.max(0, left), behavior: smooth ? 'smooth' : 'auto' })
}

export interface WeekChip { week: number; range: string; focus: FocusKind; tags: FiestaTag[]; done: number }

/** The cycle as a capsule of weeks: done ones gold, this one filling with its days. */
export function Capsule({ total, currentWk, sel, frac, onWeek, fx }: {
  total: number; currentWk: number; sel: number; frac: number; onWeek: (w: number) => void; fx: boolean
}) {
  return (
    <div className="pc-cap" role="group" aria-label={`Semana ${currentWk} de ${total}`}>
      {Array.from({ length: total }, (_, i) => {
        const w = i + 1
        const s = w < currentWk ? 'past' : w === currentWk ? 'cur' : 'next'
        return (
          <button key={w} className="pc-seg" data-s={s} data-sel={w === sel ? '1' : undefined} onClick={() => onWeek(w)}
            aria-label={`Ver la semana ${w}`}
            style={{ ['--i' as string]: i, ['--p' as string]: s === 'past' ? 1 : s === 'cur' ? Math.max(0.12, frac) : 0 }}>
            <i />
            {fx && s === 'cur' && <span className="pc-seg-star" aria-hidden>★</span>}
          </button>
        )
      })}
    </div>
  )
}

/** Horizontal strip of weeks. The selected one is gold; this week wears a "Hoy" tab. */
export function WeekStrip({ weeks, sel, currentWk, days, onPick, fx, stripRef }: {
  weeks: WeekChip[]; sel: number; currentWk: number; days: number; onPick: (w: number) => void; fx: boolean
  stripRef: React.RefObject<HTMLDivElement>
}) {
  // keep the selected week centred in the strip (horizontal only: never yank the page)
  useEffect(() => {
    const sc = stripRef.current
    const el = sc?.querySelector<HTMLElement>(`[data-w="${sel}"]`)
    if (!sc || !el) return
    centreIn(sc, el, !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  }, [sel, stripRef])
  return (
    <div ref={stripRef} className="pn-strip no-scrollbar" role="tablist" aria-label="Semanas del ciclo">
      {weeks.map((c) => {
        const s = c.week < currentWk ? 'past' : c.week === currentWk ? 'cur' : 'next'
        const Icon = ICON[c.focus]
        const full = s !== 'next' && c.done >= days && days > 0
        return (
          <button key={c.week} data-w={c.week} role="tab" aria-selected={c.week === sel} className="pn-wk tap" data-s={s}
            onClick={() => onPick(c.week)}
            aria-label={`Semana ${c.week}, ${c.range}. ${FOCUS_SHORT[c.focus]}${s === 'cur' ? '. Esta semana' : ''}${full ? '. Completa' : ''}.`}>
            <span className="pn-wk-top">
              <b>S{c.week}</b>
              {fx && c.tags.length > 0 && <i className="pc-orn" data-t={c.tags[0]} aria-hidden />}
              {s === 'cur'
                ? <span className="pn-now">{fx && !c.tags.length ? '★ ' : ''}Hoy</span>
                : full && <Check size={13} strokeWidth={3} className="pn-wk-ok" />}
            </span>
            <small>{c.range}</small>
            <span className="pn-wk-k" data-k={c.focus}><Icon size={11} strokeWidth={2.6} />{FOCUS_SHORT[c.focus]}</span>
          </button>
        )
      })}
    </div>
  )
}

function Stat({ label, sub, value, delta, unit, fmt }: {
  label: string; sub?: string; value: number | null; delta: number | null; unit?: string; fmt: (n: number) => string
}) {
  const d = delta != null && Math.abs(delta) >= 0.05 ? delta : delta != null ? 0 : null
  return (
    <div className="pn-stat">
      <span className="pn-stat-l">{label}</span>
      <span className="pn-stat-v">
        {value != null ? <RollNumber value={fmt(value)} /> : '—'}
        {unit && value != null && <small>{unit}</small>}
      </span>
      {sub && <span className="pn-stat-s">{sub}</span>}
      {d != null && (
        <span key={`${d}`} className="pc-delta" data-d={d > 0 ? 'up' : d < 0 ? 'down' : 'eq'}>
          {d > 0 ? '+' : d < 0 ? '−' : ''}{d === 0 ? 'igual' : fmt(Math.abs(d))}
        </span>
      )}
    </div>
  )
}

/** "Foco de la semana": what kind of week it is, and its work on three axes. */
export function WeekCard({ f, week, range, tags, fx }: {
  f: WeekFocus; week: number; range: string; tags: FiestaTag[]; fx: boolean
}) {
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [week])
  const Icon = ICON[f.kind]
  const hasMain = f.main.reps > 0
  const load = hasMain ? f.main.load : f.now.load
  const loadPrev = hasMain ? f.mainPrev?.load ?? null : f.prev?.load ?? null
  const dl = load != null && loadPrev != null ? load - loadPrev : null
  return (
    <section className="card pn-card" aria-label={`Semana ${week}: ${f.title}. ${f.line}`}>
      <div key={week} className="swap-in">
        <div className="pn-card-h">
          <span className="pn-focus-ic" data-k={f.kind}><Icon size={18} strokeWidth={2.4} /></span>
          <div className="min-w-0">
            <div className="pn-card-k">Semana {week} <span>· {range}</span></div>
            <h3 className="pn-focus">{f.title}</h3>
          </div>
        </div>
        <p className="pn-line">{f.line}</p>
        {week > 1 && <div className="pn-vs">Comparado con la semana {week - 1}</div>}
        <div className="pn-stats">
          <Stat label="Series" value={f.now.series} delta={f.prev ? f.now.series - f.prev.series : null} fmt={(n) => String(Math.round(n))} />
          <Stat label="Repeticiones" value={f.now.reps} delta={f.prev ? f.now.reps - f.prev.reps : null} fmt={(n) => Math.round(n).toLocaleString('es-AR')} />
          <Stat label="Carga" sub={hasMain ? 'Big One · kg/rep' : 'kg por rep'} value={load} unit="kg" delta={dl} fmt={(n) => kgFmt(n)} />
        </div>
        {(fx && tags.length > 0) && (
          <div className="pn-fx">
            <div className="flex flex-wrap gap-1.5">
              {tags.map((t) => <span key={t} className="pc-tag" data-t={t}>{FIESTA_LABEL[t]}{t !== 'reyes' ? ' · feriado' : ''}</span>)}
            </div>
            <p><span className="pc-orn pc-orn-lg" aria-hidden />Si faltás algún día por las fiestas, no perdés el lugar: la app retoma desde el entrenamiento que te toca.</p>
          </div>
        )}
        {f.changes.length > 0 && (
          <>
            <button className="pn-changes-t tap" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
              {open ? 'Ocultar cambios' : `Qué cambia vs S${week - 1} · ${f.changes.length}`}
              <ChevronDown size={15} style={{ rotate: open ? '180deg' : '0deg' }} />
            </button>
            <div className="disclose" data-open={open ? '1' : '0'}>
              <div>
                <ul className="pc-changes">
                  {f.changes.map((c, i) => (
                    <li key={i} data-k={c.kind} style={{ ['--i' as string]: Math.min(i, 8) }}>
                      <span className="pc-ch-name">{c.kind === 'back' ? 'Vuelve' : c.name}</span>
                      <span className="pc-ch-move">
                        <s>{c.from}</s><ArrowRight size={11} strokeWidth={2.6} aria-label="pasa a" /><b>{c.to}</b>
                      </span>
                      {c.detail && <span className="pc-ch-detail">{c.detail}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

/** Sticky bar of days. On a cycle it leads with the week, which scrolls back up to the strip. */
export function DayBar({ routine, week, sel, today, done, onPick, onWeekTap }: {
  routine: Routine; week: number | null; sel: number; today: number | null; done: (i: number) => boolean
  onPick: (i: number) => void; onWeekTap?: () => void
}) {
  const sentinel = useRef<HTMLDivElement>(null)
  const daysRef = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const el = sentinel.current
    const root = el?.closest('.app-scroll') ?? null
    if (!el) return
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0) + 80), { root, threshold: 0 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    const sc = daysRef.current
    const el = sc?.querySelector<HTMLElement>(`[data-d="${sel}"]`)
    if (sc && el) centreIn(sc, el, !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  }, [sel])
  return (
    <>
      <div ref={sentinel} aria-hidden className="h-px" />
      <div className="pn-bar" data-stuck={stuck ? '1' : '0'}>
        {week != null && onWeekTap && (
          <button className="pn-bar-wk tap" onClick={onWeekTap} aria-label={`Semana ${week}. Volver a las semanas`}>
            S{week}<ChevronUp size={13} strokeWidth={2.6} />
          </button>
        )}
        <div ref={daysRef} className="pn-days no-scrollbar" role="tablist" aria-label="Días">
          {routine.days.map((d, i) => (
            <button key={d.id} data-d={i} role="tab" aria-selected={i === sel} className="pn-day tap" onClick={() => onPick(i)}
              aria-label={`${d.label.replace('DÍA', 'Día')}${i === today ? ', te toca hoy' : ''}${done(i) ? ', entrenado' : ''}`}>
              {d.label.replace('DÍA', 'Día')}
              {done(i) ? <Check size={12} strokeWidth={3} className="pn-day-ok" /> : i === today ? <span className="pn-day-now" aria-hidden /> : null}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
