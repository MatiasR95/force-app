import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Block, ExerciseRow, RoutineDay } from '../../lib/types'
import { resolveWeek, liftOfWeek } from '../../lib/week'
import { detectImpl } from '../../lib/exerciseMotion'
import { planPlates, isHangingLoad } from '../../lib/plates'
import { SheetSays } from '../../components/SheetSays'
import { LiftName, liftName, setsReps, loadText } from '../../components/TechniqueChips'
import { ExerciseFigure } from '../../components/AnimatedExercise'
import { CountUp } from '../../components/NumberTicker'
import { PlainBlock, CircuitCard, SwapNote } from '../../components/DayView'
import { Check, Quote } from 'lucide-react'

// HOY · "La Pizarra": the session drawn as a route. One gold rail joins the blocks
// top to bottom and fills as the member scrolls; each stop lights up when the rail
// reaches it (ramp bars rise, Big One numbers count up, plates drop on the sleeve).
// A jump bar (one segment per stop, sized by its series) rides under the glass
// title bar, and the Entrenar button docks as a pill once the hero's one scrolls away.

export type StopKind = 'warm' | 'ramp' | 'big' | 'block'
export interface Stop { key: string; kind: StopKind; title: string; weight: number; blocks: Block[] }

const ORDER = ['ramp', 'big', 'accessory', 'hiit', 'finisher', 'core', 'other'] as const

const nice = (t: string) => t.replace(/\s+/g, ' ').trim()

/** The day as an ordered list of stops. Weight = series in that stop (drives the jump bar). */
export function buildStops(day: RoutineDay, week: number): Stop[] {
  const blocks = day.blocks
    .filter((b) => b.exercises.length && b.tag !== 'warmup')
    .sort((a, b) => ORDER.indexOf(a.tag as typeof ORDER[number]) - ORDER.indexOf(b.tag as typeof ORDER[number]))
  const series = (b: Block) => b.exercises.reduce((n, e) => n + (b.tag === 'ramp' ? 1 : resolveWeek(e, week).sets ?? 1), 0)
  const stops: Stop[] = []
  if (warmItems(day.warmup).length) stops.push({ key: 'warm', kind: 'warm', title: 'Entrada en calor', weight: 1.5, blocks: [] })
  // all ramp rows read as one ladder stop; same for a split Big One
  const ramp = blocks.filter((b) => b.tag === 'ramp')
  if (ramp.length) stops.push({ key: 'ramp', kind: 'ramp', title: 'Aproximación', weight: ramp.reduce((n, b) => n + series(b), 0), blocks: ramp })
  const big = blocks.filter((b) => b.tag === 'big')
  if (big.length) stops.push({ key: 'big', kind: 'big', title: 'The Big One', weight: big.reduce((n, b) => n + series(b), 0), blocks: big })
  blocks.filter((b) => b.tag !== 'ramp' && b.tag !== 'big').forEach((b, i) =>
    stops.push({ key: `b${i}`, kind: 'block', title: nice(b.title) || 'Bloque', weight: Math.max(1, series(b)), blocks: [b] }))
  return stops
}

/** "Flexiones de brazo 8 x 2 + Tríceps Banda 8 x 2" → [{name, dose}] chips. */
export function warmItems(text: string): Array<{ name: string; dose: string }> {
  const parts = (text || '').split(/\s+\+\s+|\n|;/).map(nice).filter(Boolean)
  return parts.map((p) => {
    const m = p.match(/^(.*?)\s*(\d+\s*[x×X]\s*\d+|\d+\s*(?:''|"|″|s|seg)\b)\s*$/)
    return m && m[1] ? { name: m[1], dose: m[2].replace(/\s*[xX×]\s*/, '×') } : { name: p, dose: '' }
  })
}

// ---- scroll: rail fill, reached stops, active stop, docked CTA --------------

export interface RouteState { on: number; active: number; docked: boolean }

export function useRouteScroll(stopCount: number) {
  const rootRef = useRef<HTMLDivElement>(null)
  const routeRef = useRef<HTMLDivElement>(null)
  const fillRef = useRef<HTMLDivElement>(null)
  const ctaRef = useRef<HTMLButtonElement>(null)
  const jumpRef = useRef<HTMLDivElement>(null)
  const [st, setSt] = useState<RouteState>({ on: 0, active: 0, docked: false })

  useEffect(() => {
    const sc = rootRef.current?.closest('.app-scroll') as HTMLElement | null
    const route = routeRef.current
    if (!sc || !route) return
    let raf = 0
    const tick = () => {
      raf = 0
      const fill = fillRef.current
      const sr = sc.getBoundingClientRect(), rr = route.getBoundingClientRect()
      const max = Math.max(1, sc.scrollHeight - sc.clientHeight)
      const p = Math.min(1, sc.scrollTop / max)
      // the rail runs ahead of the eye (72% down the screen), and catches the end as the page runs out
      const len = Math.max(0, rr.height - 24)
      const f = Math.max(0, Math.min(len, sr.top + sr.height * (0.72 + 0.28 * p ** 3) - rr.top))
      if (fill) fill.style.height = `${f}px`
      const tops = [...route.querySelectorAll<HTMLElement>('[data-node]')].map((n) => n.getBoundingClientRect().top - rr.top)
      const on = tops.filter((t) => t + 6 <= f).length
      // "where am I" reads just under the jump bar; it also slides to the end as the page runs out
      const jEl = jumpRef.current
      const jr = jEl?.getBoundingClientRect()
      const jb = jr?.bottom ?? sr.top
      // glass only once it's pinned under the title bar; at rest it sits on the stage
      if (jEl && jr) jEl.dataset.stuck = jr.top <= (parseFloat(getComputedStyle(jEl).top) || 0) + sr.top + 1 ? '1' : '0'
      const base = jb + 40
      const read = base + (sr.bottom - 120 - base) * p ** 4 - rr.top
      let active = 0
      tops.forEach((t, i) => { if (i < stopCount && t <= read) active = i })
      jumpRef.current?.querySelectorAll<HTMLElement>('[data-seg]').forEach((s, i) => {
        const t = tops[i] ?? 0, nx = tops[i + 1] ?? len
        const pr = i < active ? 1 : i === active ? Math.max(0.08, Math.min(1, (read - t) / Math.max(1, nx - t))) : 0
        s.style.setProperty('--p', `${Math.round(pr * 100)}%`)
      })
      const cta = ctaRef.current
      const docked = !!cta && cta.getBoundingClientRect().bottom < sr.top + 40
      setSt((s) => (s.on === on && s.active === active && s.docked === docked ? s : { on, active, docked }))
    }
    const kick = () => { if (!raf) raf = requestAnimationFrame(tick) }
    sc.addEventListener('scroll', kick, { passive: true })
    const ro = new ResizeObserver(kick)
    ro.observe(route)
    kick()
    return () => { sc.removeEventListener('scroll', kick); ro.disconnect(); cancelAnimationFrame(raf) }
  }, [stopCount])

  /** Scroll so stop i sits just under the (stuck) jump bar. */
  const jumpTo = (i: number) => {
    const sc = rootRef.current?.closest('.app-scroll') as HTMLElement | null
    const node = routeRef.current?.querySelectorAll<HTMLElement>('[data-node]')[i]
    const jb = jumpRef.current
    if (!sc || !node || !jb) return
    const offset = (parseFloat(getComputedStyle(jb).top) || 0) + jb.offsetHeight + 14
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    sc.scrollTo({ top: sc.scrollTop + node.getBoundingClientRect().top - sc.getBoundingClientRect().top - offset, behavior: reduce ? 'auto' : 'smooth' })
  }

  return { rootRef, routeRef, fillRef, ctaRef, jumpRef, st, jumpTo }
}

// ---- pieces ------------------------------------------------------------------

export function Node({ on, big, title, aside, children }: { on: boolean; big?: boolean; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <div data-node className={`hoy-node${big ? ' big' : ''}`} data-on={on ? '1' : '0'}>
      <span className="hoy-dot" aria-hidden />
      <div className="hoy-nh"><h3>{title}</h3>{aside != null && <span>{aside}</span>}</div>
      <div className="hoy-body">{children}</div>
    </div>
  )
}

export function JumpBar({ stops, active, onJump, barRef }: {
  stops: Stop[]; active: number; onJump: (i: number) => void; barRef: React.RefObject<HTMLDivElement>
}) {
  return (
    <div ref={barRef} className="hoy-jump sticky z-20 -mx-4 px-4 pt-1 pb-1.5 mb-5" style={{ top: 'calc(var(--safe-top) + 2.75rem)' }}>
      <div className="flex gap-1" role="tablist" aria-label="Bloques de la sesión">
        {stops.map((s, i) => (
          <button key={s.key} data-seg role="tab" aria-selected={i === active} aria-label={`Ir a ${s.title}`}
            className={`hoy-seg${s.kind === 'big' ? ' big' : ''}`} data-s={i < active ? 'past' : i === active ? 'on' : ''}
            style={{ flexGrow: s.weight }} onClick={() => onJump(i)}>
            <i><b /></i>
          </button>
        ))}
      </div>
      <div className="flex items-baseline justify-between -mt-1.5 text-xs">
        <b key={active} className="swap-in text-white font-extrabold truncate">{stops[active]?.title}</b>
        <span className="text-white/45 tabular-nums shrink-0 ml-3">{active + 1} de {stops.length}</span>
      </div>
    </div>
  )
}

export function WarmChips({ text, parts }: { text: string; parts?: Array<{ text: string; from?: string }> }) {
  // a pulled Big One brought its own moves: each chip knows which day it comes from
  const items = parts ? parts.flatMap((p) => warmItems(p.text).map((it) => ({ ...it, from: p.from }))) : warmItems(text).map((it) => ({ ...it, from: undefined as string | undefined }))
  const [done, setDone] = useState<boolean[]>(() => items.map(() => false))
  // one long free-text line (no "+" between moves) reads better as prose
  if (items.length === 1 && items[0].name.length > 48) return <p className="text-white/75 text-sm leading-relaxed">{text}</p>
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((it, i) => (
        <button key={i} className={`hoy-wchip ${it.from ? 'pull-wchip' : ''}`} style={{ ['--i' as string]: i }} aria-pressed={done[i]}
          onClick={() => setDone((d) => d.map((x, j) => (j === i ? !x : x)))}>
          <span className="hoy-ck" aria-hidden><Check size={12} strokeWidth={3} /></span>
          <span>{it.name}{it.dose && <> <b>{it.dose}</b></>}</span>
          {it.from && <span className="pull-tag ml-0.5">{it.from}</span>}
        </button>
      ))}
    </div>
  )
}

const kgOf = (ex: ExerciseRow, week: number) => resolveWeek(ex, week).load.value
const baseLift = (n: string) => n.replace(/\s*TEMPO\s*[\d:\s]*/i, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
const sameLift = (a: string, b: string) => baseLift(a) === baseLift(b)

/** The ramp sets as a staircase climbing into the Big One. Falls back to the plain list
 *  when any step has no kg (bands, notes) — a bar without a number would lie. */
export function RampLadder({ blocks, bigBlocks, week, onPick }: {
  blocks: Block[]; bigBlocks: Block[]; week: number; onPick: (ex: ExerciseRow) => void
}) {
  const rows = blocks.flatMap((b) => b.exercises).map((e) => liftOfWeek(e, week))
  const bigs = bigBlocks.flatMap((b) => b.exercises).map((e) => liftOfWeek(e, week))
  // one ladder per lift (a day can ramp two lifts: "Press Tempo + Sentadilla")
  const lifts = [...new Set(rows.map((r) => liftName(r)))]
  const ok = rows.length > 0 && rows.length <= 6 * lifts.length && rows.every((r) => kgOf(r, week) != null)
  if (!ok) return <>{blocks.map((b, i) => <PlainBlock key={i} block={b} week={week} onPick={onPick} bare />)}</>
  return (
    <div className="space-y-2">
      {lifts.map((lift) => {
        const steps = rows.filter((r) => liftName(r) === lift)
        const top = bigs.find((b) => sameLift(b.name, steps[0].name))
        const topKg = top ? kgOf(top, week) : null
        const kgs = steps.map((s) => kgOf(s, week) as number)
        const max = Math.max(...kgs, topKg ?? 0) || 1
        const unit = resolveWeek(steps[0], week).load.perSide ? '/lado' : ''
        return (
          <div key={lift} className="widget p-3">
            {lifts.length > 1 && <div className="text-white/60 text-xs font-bold mb-2 truncate">{lift}</div>}
            <div className="hoy-ladder">
              {steps.map((s, i) => (
                <button key={s.id} className="hoy-step" style={{ ['--i' as string]: i }} onClick={() => onPick(s)}
                  aria-label={`${setsReps(s, week)} con ${kgs[i]} kg${unit ? ' por lado' : ''}`}>
                  <span className="kg">{kgs[i].toLocaleString('es-AR')}<small>kg</small></span>
                  <span className="hoy-bar" style={{ ['--f' as string]: 0.28 + 0.72 * (kgs[i] / max) }} />
                  <span className="rp"><b>{i + 1}ª</b>{resolveWeek(s, week).repsRaw || s.repsRaw} reps</span>
                </button>
              ))}
              {top && topKg != null && (
                <button className="hoy-step top" style={{ ['--i' as string]: steps.length }} onClick={() => onPick(top)} aria-label="The Big One">
                  <span className="kg">{topKg.toLocaleString('es-AR')}<small>kg</small></span>
                  <span className="hoy-bar" style={{ ['--f' as string]: 0.28 + 0.72 * (topKg / max) }} />
                  <span className="rp"><b>Big</b>One</span>
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

const plateH = (kg: number) => (kg >= 20 ? 2.75 : kg >= 15 ? 2.4 : kg >= 10 ? 2 : kg >= 5 ? 1.5 : kg >= 2.5 ? 1.15 : 0.85)

/** The Big One as a hero: the lift moving, its numbers counting up, the plates per side. */
export function BigOneCard({ ex: row, week, on, tip, onPick, tag, kicker }: {
  ex: ExerciseRow; week: number; on: boolean; tip?: string; onPick: (ex: ExerciseRow) => void
  /** "De Día 4": a lift pulled in from another day */
  tag?: string
  /** replaces "Serie principal" (the superserie's A1 / A2) */
  kicker?: string
}) {
  const ex = liftOfWeek(row, week)
  const r = resolveWeek(row, week)
  const kg = r.load.value
  // a colour, a machine's bricks, a range or a drop set: a load that isn't one number
  // still is the load (the card used to leave "KB Amarilla" out)
  const words = kg == null ? !!(r.load.band || r.load.label || r.load.none) : !!r.load.shown
  const simple = r.complexRaw == null && r.timeSec == null && r.sets != null && (r.reps != null || !!r.plan)
  const repsLabel = r.plan ? r.plan.join('·') : null
  const barbell = kg != null && r.load.perSide && detectImpl(ex.name) === 'barbell' && !isHangingLoad(ex.name)
  // the working bar with the fewest discs (20 + 10, not 15 + 5 + 5 + 5); the ramp-by-ramp
  // loading lives in the exercise sheet's PlateCalc
  const plan = barbell ? planPlates(kg) : null
  const plates = plan?.achievable ? plan.plates : null
  const dec = (n: number) => (Number.isInteger(n) ? 0 : n * 2 === Math.round(n * 2) ? 1 : 2)
  return (
    <button onClick={() => onPick(ex)} className="widget widget-hero press w-full text-left p-4 block">
      <div className="kicker flex items-center gap-2">{kicker ?? 'Serie principal'}{tag && <span className="pull-tag">{tag}</span>}</div>
      <div className="heading text-[1.45rem] leading-tight text-white mt-1"><LiftName ex={ex} /></div>
      <SwapNote ex={ex} />
      <div className="lift-stage relative h-[7.5rem] w-[8.5rem] mx-auto -mt-1">
        <ExerciseFigure name={ex.name} pattern={ex.pattern} className="relative h-full w-full" />
      </div>
      {simple ? (
        <div className={`hoy-stats ${words ? 'hoy-stats--words' : ''}`}>
          <div><div className="v">{on ? <CountUp to={r.sets!} duration={700} /> : r.sets}</div><div className="l">Series</div></div>
          <div><div className="v">{repsLabel ?? (on ? <CountUp to={r.reps!} duration={700} delay={80} /> : r.reps)}</div><div className="l">Reps</div></div>
          {words && <div className="hoy-load"><div className="v">{loadText(row, week)}</div><div className="l">Carga</div></div>}
          {kg != null && !words && (
            <div><div className="v">{on ? <CountUp to={kg} decimals={dec(kg)} duration={900} delay={160} /> : kg.toLocaleString('es-AR')}<small>kg</small></div>
              <div className="l">{r.load.perSide ? 'Por lado' : 'Carga'}</div></div>
          )}
        </div>
      ) : (
        <div className="hoy-stats"><div className="col-span-3 text-white font-extrabold text-lg">{setsReps(row, week)}{kg != null || words ? ` · ${loadText(row, week)}` : ''}</div></div>
      )}
      <SheetSays ex={row} week={week} className="mt-3" />
      {plates && plates.length > 0 && (
        <div className="flex items-center gap-3 mt-3 rounded-2xl bg-black/30 px-3 py-2.5 text-xs text-white/60">
          <span className="hoy-plates flex items-center h-11 shrink-0" aria-hidden>
            <span className="block w-5 h-1 rounded bg-white/35" />
            {plates.map((p, i) => (
              <i key={i} style={{ height: `${plateH(p)}rem`, width: p >= 10 ? '0.55rem' : '0.42rem', transitionDelay: `${250 + i * 130}ms` }} />
            ))}
          </span>
          <span>Cargá <b className="text-white">{plates.map((p) => p.toLocaleString('es-AR')).join(' + ')} kg</b> por lado</span>
        </div>
      )}
      {tip && (
        <div className="flex gap-2.5 mt-3 text-[0.8rem] leading-relaxed text-white/75">
          <Quote size={14} className="text-gold/60 shrink-0 mt-0.5" /><span>{tip}</span>
        </div>
      )}
    </button>
  )
}

export function OtherBlock({ block, week, onPick, onSwap }: { block: Block; week: number; onPick: (ex: ExerciseRow) => void; onSwap?: (ex: ExerciseRow) => void }) {
  return block.circuit
    ? <CircuitCard block={block} week={week} onPick={onPick} bare onSwap={block.timed ? undefined : onSwap} />
    : <PlainBlock block={block} week={week} onPick={onPick} bare onSwap={onSwap} />
}
