import { useId, useMemo, useRef, useState } from 'react'
import { ArrowUp, ChevronRight, ChevronDown, LineChart, TrendingUp } from 'lucide-react'
import {
  allLifts, bestSeries, gainOn, liftHist, strengthUnit, top, trend, unitOf,
  type Best, type Gain, type LiftDay, type LiftHist, type LiftSet, type Metric, type Point, type Unit,
} from '../../lib/liftLog'
import { localDate, relDay } from '../../lib/store'
import { BottomSheet } from '../ui'
import { useInView } from '../Reveal'
import { AnimatedExercise } from '../AnimatedExercise'
import { classifyPattern } from '../../lib/normalize'

// "Tu historia": one lift across every cycle. A line the thumb can walk along, the best
// series at each rep range, and every day it was trained. Data: lib/liftLog.

const n = (v: number) => (Math.round(v * 100) / 100).toLocaleString('es-AR')
const n1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString('es-AR')
const kgWord = (u: Unit) => (u === 'lado' ? 'kg/lado' : 'kg')
const date = (iso: string, year = false) => new Date(`${iso}T12:00:00`)
  .toLocaleDateString('es-AR', { day: 'numeric', month: 'short', ...(year ? { year: '2-digit' } : {}) }).replace(/\./g, '')
const thisYear = (iso: string) => iso.slice(0, 4) === localDate().slice(0, 4)

/** "30 kg/lado × 5" · "12 reps" */
const setText = ([kg, reps]: LiftSet, side: boolean): string =>
  kg != null ? `${n(kg)} ${side ? 'kg/lado' : 'kg'}${reps != null ? ` × ${reps}` : ''}` : `${reps ?? 0} ${reps === 1 ? 'rep' : 'reps'}`

/** The same, set large: the numbers lead and the unit steps back. */
function TopText({ set: [kg, reps], side }: { set: LiftSet; side: boolean }) {
  if (kg == null) return <>{reps ?? 0} <small>{reps === 1 ? 'rep' : 'reps'}</small></>
  return <>{n(kg)} <small>{side ? 'kg/lado' : 'kg'}</small>{reps != null && <> × {reps}</>}</>
}

/** A whole day in one line: "4 series · 30 kg/lado × 5", or each series when they differ. */
function dayText(e: LiftDay): string {
  const same = e.s.every((s) => s[0] === e.s[0][0] && s[1] === e.s[0][1])
  if (same) return `${e.s.length} ${e.s.length === 1 ? 'serie' : 'series'} · ${setText(e.s[0], !!e.side)}`
  const kg = e.s.some((s) => s[0] != null)
  // one weight all day: say it once, "28,75 kg/lado × 5, 5, 4"
  if (e.s.every((s) => s[0] === e.s[0][0])) return kg ? `${n(e.s[0][0]!)} ${e.side ? 'kg/lado' : 'kg'} × ${e.s.map((s) => s[1] ?? '—').join(', ')}` : `${e.s.map((s) => s[1] ?? '—').join(', ')} reps`
  return `${e.s.map(([k, r]) => (kg ? `${k != null ? n(k) : '—'}×${r ?? '—'}` : `${r ?? '—'}`)).join(' · ')} ${kg ? (e.side ? 'kg/lado' : 'kg') : 'reps'}`
}

const METRIC: Record<Metric, string> = { fuerza: 'Fuerza estimada', kg: 'Peso', reps: 'Repeticiones' }

/** The readout and its line. Drag along it (or tap) to read any day. */
function StoryLine({ hist, points, metric }: { hist: LiftHist; points: Point[]; metric: Metric }) {
  const [ref, on] = useInView<SVGSVGElement>()
  const [at, setAt] = useState(points.length - 1)
  const [held, setHeld] = useState(false)
  const uid = 'story' + useId().replace(/[^a-zA-Z0-9-]/g, '')
  const i = Math.min(at, points.length - 1)
  const p = points[i]
  const unit = metric === 'reps' ? 'reps' : metric === 'fuerza' ? strengthUnit(hist) : kgWord(unitOf(hist))

  const W = 320, H = 112, px = 10, pt = 14, pb = 10
  const vs = points.map((x) => x.v)
  const lo = Math.min(...vs), hi = Math.max(...vs)
  const pad = (hi - lo) * 0.12 || 1
  const xs = points.map((_, k) => (points.length === 1 ? W / 2 : px + (k / (points.length - 1)) * (W - px * 2)))
  const ys = vs.map((v) => pt + (1 - (v - lo + pad) / (hi - lo + pad * 2)) * (H - pt - pb))
  const line = xs.map((x, k) => `${k ? 'L' : 'M'}${x.toFixed(1)},${ys[k].toFixed(1)}`).join(' ')

  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * W
    const k = xs.reduce((b, v, j) => (Math.abs(v - x) < Math.abs(xs[b] - x) ? j : b), 0)
    if (k !== i) { setAt(k); try { navigator.vibrate?.(5) } catch { /* no-op */ } }
  }
  const step = (d: number) => setAt(Math.min(points.length - 1, Math.max(0, i + d)))
  const diff = Math.round((p.v - points[0].v) * 10) / 10

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2" aria-live="polite">
        <div className="min-w-0">
          <div className="text-[0.62rem] font-bold text-white/50">{relDay(p.day.d).replace(/^./, (c) => c.toUpperCase())}{thisYear(p.day.d) ? '' : ` · ${date(p.day.d, true)}`}</div>
          <div className="story-top text-white"><TopText set={top(p.day)} side={!!p.day.side} /></div>
        </div>
        {metric === 'fuerza' && (
          <div className="story-side shrink-0">
            <div className="text-[0.62rem] font-bold text-white/50">{METRIC.fuerza}</div>
            <div className="text-white font-black tabular-nums">{n1(p.v)} <span className="text-[0.7rem] text-white/55">{unit}</span></div>
          </div>
        )}
      </div>
      {points.length > 1 && (
        <>
          <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="story-line mt-2" data-held={held || undefined}
            role="slider" tabIndex={0} aria-label={`${METRIC[metric]} de ${hist.n}`} aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={i + 1}
            aria-valuetext={`${date(p.day.d)}: ${n1(p.v)} ${unit}`}
            onKeyDown={(e) => { if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1) } else if (e.key === 'ArrowRight') { e.preventDefault(); step(1) } }}
            onMouseDown={(e) => e.preventDefault() /* a thumb is not a keyboard: no focus ring */}
            onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* synthetic event */ } setHeld(true); pick(e) }}
            onPointerMove={(e) => { if (held) pick(e) }}
            onPointerUp={() => setHeld(false)} onPointerCancel={() => setHeld(false)}
            style={{ visibility: on ? undefined : 'hidden' }}>
            <defs>
              <linearGradient id={uid} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" className="text-gold-ink" stopColor="currentColor" stopOpacity="0.26" />
                <stop offset="1" className="text-gold-ink" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>
            <line x1={px} x2={W - px} y1={H - 1} y2={H - 1} className="stroke-white/12" strokeWidth={1} />
            <path d={`${line} L${xs[xs.length - 1].toFixed(1)},${H - 1} L${xs[0].toFixed(1)},${H - 1} Z`} fill={`url(#${uid})`} className={on ? 'spark-area' : undefined} />
            <path d={line} pathLength={1} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={`stroke-gold-ink ${on ? 'spark-draw' : ''}`} />
            {points.length <= 14 && xs.map((x, k) => k !== i && <circle key={k} cx={x} cy={ys[k]} r={2.4} className={`fill-gold-ink ${on ? 'spark-dot' : ''}`} style={{ animationDelay: `${0.4 + k * 0.05}s` }} />)}
            <g className="story-cursor" style={{ transform: `translate(${xs[i]}px, 0)` }}>
              <line y1={ys[i]} y2={H - 1} className="stroke-white/32" strokeWidth={1} strokeDasharray="2 3" />
            </g>
            <g className="story-cursor" style={{ transform: `translate(${xs[i]}px, ${ys[i]}px)` }}>
              <circle r={7.5} className="story-ring" />
              <circle r={4.6} className="fill-gold-ink" />
            </g>
          </svg>
          <div className="story-axis mt-1.5 text-[0.62rem] font-bold text-white/45 tabular-nums">
            <span>{date(points[0].day.d, !thisYear(points[0].day.d))}</span>
            {i > 0 && diff !== 0 && <span className={`story-diff ${diff > 0 ? 'text-gold' : ''}`}>{diff > 0 ? '+' : '−'}{n1(Math.abs(diff))} {unit} desde la primera vez</span>}
            <span>{date(points[points.length - 1].day.d)}</span>
          </div>
        </>
      )}
    </div>
  )
}

function Bests({ best }: { best: Best[] }) {
  return (
    <div className="story-bests">
      {best.map((b, k) => (
        <div key={k} className="story-best" style={{ ['--i' as string]: k }}>
          <div className="font-black text-white tabular-nums leading-none whitespace-nowrap">{n(b.kg)} <span className="text-[0.8rem] text-gold">× {b.reps}</span></div>
          <div className="mt-1.5 text-[0.62rem] font-bold text-white/45">{date(b.d, !thisYear(b.d))}</div>
        </div>
      ))}
    </div>
  )
}

/** The whole story of one lift. `days` = how many days are listed before "Ver todas". */
export function LiftStory({ hist, days = 4 }: { hist: LiftHist; days?: number }) {
  const [all, setAll] = useState(false)
  const { metric, points } = useMemo(() => trend(hist), [hist])
  const best = useMemo(() => bestSeries(hist), [hist])
  const list = [...hist.l].reverse()
  const shown = all ? list : list.slice(0, days)
  return (
    <div className="story">
      {points.length > 0 && <StoryLine hist={hist} points={points} metric={metric} />}
      {hist.l.length === 1 && <p className="mt-2 text-xs text-white/55 leading-snug">Es la primera vez que queda anotado. Desde la próxima vas a ver acá cómo venís.</p>}
      {best.length > 1 && (
        <>
          <h3 className="mt-5 mb-2 text-[0.68rem] font-bold text-white/60">Tus mejores series, en {unitOf(hist) === 'lado' ? 'kg por lado' : 'kg'}</h3>
          <Bests best={best.slice(0, 6)} />
        </>
      )}
      <h3 className="mt-5 mb-1 text-[0.68rem] font-bold text-white/60">Cada vez que lo hiciste</h3>
      <ol className="divide-y divide-white/8">
        {shown.map((e) => (
          <li key={e.d} className="py-2.5 flex items-baseline gap-3">
            <span className="w-[3.6rem] shrink-0 text-[0.68rem] font-bold text-white/50">{date(e.d, !thisYear(e.d))}</span>
            <span className="flex-1 min-w-0 text-sm font-bold text-white/85 tabular-nums">
              {dayText(e)}
              {e.how && <span className="block text-[0.68rem] text-gold/90">{e.how}</span>}
            </span>
          </li>
        ))}
      </ol>
      {list.length > shown.length && (
        <button onClick={() => setAll(true)} className="press w-full min-h-[44px] text-xs font-bold text-white/65 flex items-center justify-center gap-1.5">
          Ver las {list.length} <ChevronDown size={14} className="text-gold" />
        </button>
      )}
    </div>
  )
}

/** The same story as its own sheet: from "la vez pasada" while training, from Panel. */
export function LiftSheet({ name, open, onClose }: { name: string; open: boolean; onClose: () => void }) {
  const hist = open ? liftHist(name) : null
  return (
    <BottomSheet open={open && !!hist} onClose={onClose} label={`Tu historia en ${name}`}>
      {hist && (
        <div className="px-5 pb-8 pt-1">
          <div className="kicker">Tu historia</div>
          <h2 className="heading text-xl text-white mt-1.5 mb-4 pr-8">{hist.n}</h2>
          <LiftStory hist={hist} days={6} />
        </div>
      )}
    </BottomSheet>
  )
}

/** In the exercise sheet: the story in its own card, only once there is one. */
export function StoryCard({ name }: { name: string }) {
  const hist = liftHist(name)
  if (!hist) return null
  return (
    <section className="mt-4 rounded-card bg-white/[0.04] border border-white/10 p-3.5">
      <div className="kicker mb-3">Tu historia</div>
      <LiftStory hist={hist} />
    </section>
  )
}

/** A line with no axes, for a row: where it came from and where it is. */
function Mini({ vs }: { vs: number[] }) {
  if (vs.length < 2) return null
  const lo = Math.min(...vs), hi = Math.max(...vs)
  const xy = vs.map((v, k) => [3 + (k / (vs.length - 1)) * 50, 20 - ((v - lo) / (hi - lo || 1)) * (hi === lo ? 0 : 16) - (hi === lo ? 8 : 0)] as const)
  const last = xy[xy.length - 1]
  return (
    <svg viewBox="0 0 56 24" className="lift-spark w-14 h-6 shrink-0" aria-hidden>
      <path d={xy.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')} fill="none" className="stroke-gold-ink" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" opacity={0.75} />
      <circle cx={last[0]} cy={last[1]} r={2.6} className="fill-gold-ink" />
    </svg>
  )
}

/** Panel › Hecho: every lift trained, the latest first. */
export function LiftList() {
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const keep = useRef('')
  if (open) keep.current = open
  const lifts = allLifts()
  if (!lifts.length) {
    return (
      <div className="card p-5 text-center">
        <LineChart size={22} className="text-gold mx-auto" />
        <h3 className="heading text-lg text-white mt-2">Acá va tu historia</h3>
        <p className="text-sm text-white/55 mt-1.5 leading-relaxed">
          Cada ejercicio que termines queda anotado con su peso y sus reps, aunque después te cambien la rutina.
        </p>
      </div>
    )
  }
  const shown = all ? lifts : lifts.slice(0, 8)
  return (
    <>
      <ul className="lift-list card divide-y divide-white/8 overflow-hidden">
        {shown.map((h) => {
          const day = h.l[h.l.length - 1]
          return (
            <li key={h.n}>
              <button onClick={() => setOpen(h.n)} className="press-row w-full min-h-[64px] px-3 py-2.5 flex items-center gap-3 text-left">
                <span className="ex-thumb shrink-0"><AnimatedExercise name={h.n} pattern={classifyPattern(h.n)} size="thumb" /></span>
                <span className="flex-1 min-w-0">
                  <span className="block font-bold text-sm text-white leading-tight line-clamp-2">{h.n}</span>
                  <span className="block mt-0.5 text-xs text-white/55 tabular-nums">{setText(top(day), !!day.side)} · {relDay(day.d)}</span>
                </span>
                <Mini vs={trend(h).points.map((p) => p.v)} />
                <ChevronRight size={16} className="shrink-0 text-white/35" />
              </button>
            </li>
          )
        })}
      </ul>
      {lifts.length > shown.length && (
        <button onClick={() => setAll(true)} className="press mt-2 w-full min-h-[44px] text-xs font-bold text-white/65 flex items-center justify-center gap-1.5">
          Ver los {lifts.length} ejercicios <ChevronDown size={14} className="text-gold" />
        </button>
      )}
      <LiftSheet name={keep.current} open={open != null} onClose={() => setOpen(null)} />
    </>
  )
}

/** At the finish: what went up against the last time each lift was trained. Says
 *  nothing on a day that simply held (most of a cycle is holding). */
export function TodayGains({ names }: { names: string[] }) {
  const gains = useMemo(() => [...new Set(names)].map((x) => gainOn(x)).filter((g): g is Gain => !!g), [names])
  if (!gains.length) return null
  const show = gains.slice(0, 3)
  return (
    <section className="mb-4 rounded-card border border-gold/25 bg-gold/[0.06] p-4">
      <div className="flex items-center gap-2 text-sm font-bold text-white">
        <TrendingUp size={16} className="text-gold shrink-0" />
        {gains.length === 1 ? 'Subiste en un ejercicio' : `Subiste en ${gains.length} ejercicios`}
      </div>
      <ul className="adj-list mt-3 space-y-2.5">
        {show.map((g, k) => (
          <li key={g.name} style={{ ['--i' as string]: k }} className="flex items-baseline gap-3 text-sm">
            <span className="flex-1 min-w-0 font-bold text-white/85 leading-tight">{g.name}</span>
            <span className="shrink-0 text-right tabular-nums">
              <span className="block font-black text-gold"><ArrowUp size={12} strokeWidth={3} className="inline -mt-0.5 mr-0.5" />{setText(g.to, g.side)}</span>
              <span className="block text-[0.66rem] text-white/50">antes {setText(g.from, g.side)}</span>
            </span>
          </li>
        ))}
      </ul>
      {gains.length > show.length && <p className="mt-2.5 text-xs text-white/50">Los demás los ves en Panel, en Hecho.</p>}
    </section>
  )
}
