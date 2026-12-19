import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowRight, Flame, Gift } from 'lucide-react'
import type { RoutineDay } from '../lib/types'
import emblem from '../assets/logo/emblem_gold_t.png'
import { nextQuote } from '../lib/quotes'
import { getClientName, getCheckins, getSessions, localDate } from '../lib/store'
import { currentStreakWeeks, daysTrainedInWeek, weekStartOf } from '../lib/metrics'
import { currentEventTheme } from '../lib/eventTheme'
import { fiestas, openedDoors, seasonNow, snowing, type Fiestas } from '../lib/fiestas'
import { ExerciseFigure } from '../components/AnimatedExercise'
import { BowSvg, FairyLights, GiftBow, OrnamentCap } from '../components/fiestas/Adornos'
import { Dust, type DustHandle } from '../components/intro/Dust'
import { Words } from './home/parts'
import '../styles/intro.css'
import { expandPulled } from '../lib/pull'

// THE OPENING · "Luz de plataforma".
// The moment before a lift: the room is dark, a light switches on over the
// platform (it flickers once, like a real lamp warming up), chalk dust hangs in
// the beam, and the emblem sits on an instrument dial whose gold arc is the
// member's week. Everything else arrives in one short, ordered breath — FORCE,
// the greeting (the name decodes into place), a line, today's lift with its
// little lifter already moving — and the button that opens the app THROUGH it.
//
// Playful, never in the way: tap the emblem and it does a rep (dust blows off it);
// keep tapping and it answers back. One tap on Metele and you're in.
//
// Christmas edition (Dec 8 → Jan 6, lib/fiestas.ts): the light is a string of tree
// lights coming on one by one, the dial is a garnet glass bauble hanging from a
// thread (tap it and it twirls), snow falls instead of chalk (gold fizz between
// Christmas and New Year), the Hoy card comes wrapped, and the button has a ribbon
// that comes undone when you press it.

function dayPartGreeting(h: number): string {
  if (h < 6) return 'Buenas noches'
  if (h < 13) return 'Buenos días'
  if (h < 20) return 'Buenas tardes'
  return 'Buenas noches'
}

/** The season's greeting and kicker, when it has something to say. */
function seasonLines(f: Fiestas, hour: number): { greet: string | null; kicker: string } {
  switch (f.phase) {
    case 'adviento':
      return { greet: null, kicker: f.toNochebuena === 1 ? 'Mañana es Nochebuena' : `Faltan ${f.toNochebuena} días para Nochebuena` }
    case 'nochebuena':
      return { greet: hour >= 18 ? 'Feliz Nochebuena' : null, kicker: 'Hoy es Nochebuena' }
    case 'navidad':
      return { greet: 'Feliz Navidad', kicker: 'Hoy es Navidad' }
    case 'fin':
      if (f.day === 0) return { greet: 'Feliz año nuevo', kicker: `Hola, ${f.year + 1}` }
      return { greet: null, kicker: f.day === 31 ? 'Último día del año' : 'Cerrando el año' }
    case 'reyes':
      return { greet: null, kicker: seasonNow().getDate() === 6 ? 'Día de Reyes' : 'Felices fiestas' }
  }
}

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** The name arrives as a readout settling: random glyphs lock in left to right. */
function useDecode(text: string, delayMs: number, durMs = 560): string {
  const [out, setOut] = useState(() => (reducedMotion() ? text : ''))
  useEffect(() => {
    if (!text || reducedMotion()) { setOut(text); return }
    const GLYPHS = 'FORCE0123456789/+#'
    let raf = 0, lastPaint = 0
    const t0 = performance.now() + delayMs
    const step = (now: number) => {
      const p = (now - t0) / durMs
      if (p >= 1) { setOut(text); return }
      if (p >= 0 && now - lastPaint > 42) {
        lastPaint = now
        const locked = Math.floor(p * text.length)
        setOut(text.split('').map((c, i) => (i < locked || c === ' ' ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join(''))
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [text, delayMs, durMs])
  return out
}

// ---- The dial ----------------------------------------------------------------------
// 60 ticks like a bezel (they light up in a sweep), and inside them the week: one arc
// per day of the plan, gold for each day already trained this week.

function arcPath(cx: number, cy: number, r: number, a0: number, a1: number): string {
  const p = (a: number) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)]
  const [x0, y0] = p(a0), [x1, y1] = p(a1)
  return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)},${y1.toFixed(2)}`
}

function Dial({ total, done, festive }: { total: number; done: number; festive: boolean }) {
  const n = Math.max(0, Math.min(7, total))
  const gap = n > 1 ? 9 : 0
  return (
    <svg viewBox="0 0 200 200" className="intro-dial-svg" aria-hidden>
      <defs>
        <radialGradient id="intro-glass" cx="36%" cy="30%" r="75%">
          <stop offset="0" style={{ stopColor: '#F2B9A6', stopOpacity: 0.32 }} />
          <stop offset=".35" style={{ stopColor: '#A2312F', stopOpacity: 0.42 }} />
          <stop offset="1" style={{ stopColor: '#3A0A10', stopOpacity: 0.9 }} />
        </radialGradient>
      </defs>
      {festive && <circle cx="100" cy="100" r="99" fill="url(#intro-glass)" className="intro-glass" />}
      {Array.from({ length: 60 }, (_, i) => {
        const a = (i * 6 - 90) * (Math.PI / 180)
        const long = i % 5 === 0
        const r0 = long ? 89 : 92, r1 = 97
        return (
          <line key={i} className={`intro-tick${long ? ' long' : ''}`} style={{ ['--i' as string]: i }}
            x1={100 + r0 * Math.cos(a)} y1={100 + r0 * Math.sin(a)} x2={100 + r1 * Math.cos(a)} y2={100 + r1 * Math.sin(a)} />
        )
      })}
      {n > 0 && Array.from({ length: n }, (_, j) => {
        const span = 360 / n
        const a0 = -90 + j * span + gap / 2, a1 = -90 + (j + 1) * span - gap / 2
        const on = j < done
        return (
          <g key={j}>
            <path d={arcPath(100, 100, 82, a0, a1)} className="intro-seg-bed" />
            {on && <path d={arcPath(100, 100, 82, a0, a1)} pathLength={1} className="intro-seg"
              style={{ ['--j' as string]: j }} />}
          </g>
        )
      })}
    </svg>
  )
}

// ---- The screen ---------------------------------------------------------------------

type Phase = 'in' | 'charge' | 'iris' | 'skip'

export function Intro({ day, days = [], week, onStart }: { day?: RoutineDay; days?: RoutineDay[]; week?: number; onStart: () => void }) {
  const [quote] = useState(() => nextQuote())
  const [phase, setPhase] = useState<Phase>('in')
  const [rep, setRep] = useState(0)
  const [quip, setQuip] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const dialRef = useRef<HTMLButtonElement>(null)
  const ctaRef = useRef<HTMLButtonElement>(null)
  const dustRef = useRef<DustHandle>(null)
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const now = useMemo(() => seasonNow(), [])
  const hour = now.getHours()
  const f = useMemo(() => fiestas(), [])
  const event = f ? null : currentEventTheme()
  const season = f ? seasonLines(f, hour) : null
  const festive = !!f
  const dustMode = !f ? 'chalk' : snowing(f) ? 'snow' : 'fizz'

  const first = getClientName()?.split(' ')[0] ?? ''
  const streak = currentStreakWeeks(getCheckins())
  const done = useMemo(
    () => (days.length ? daysTrainedInWeek(days, expandPulled(getSessions()), weekStartOf(localDate())) : 0),
    [days],
  )
  const big = day?.blocks.find((b) => b.tag === 'big')?.exercises[0] ?? day?.blocks[0]?.exercises[0]
  const dayLabel = day?.label.replace('DÍA', 'Día')
  const door = f?.door && !openedDoors(f.year).has(f.door) ? f.door : null

  const greet = season?.greet ?? dayPartGreeting(hour)
  const name = useDecode(first, 880)
  const kicker = season?.kicker ?? event?.title ?? '#TrustTheProcess'
  const accent = event?.accent

  // ---- the emblem does a rep -------------------------------------------------------
  const tapEmblem = () => {
    const root = rootRef.current, dial = dialRef.current
    if (root && dial) {
      const a = root.getBoundingClientRect(), b = dial.getBoundingClientRect()
      dustRef.current?.puff(b.left - a.left + b.width / 2, b.top - a.top + b.height / 2)
    }
    try { navigator.vibrate?.(festive ? [8, 50, 8] : 10) } catch { /* no-op */ }
    const next = rep + 1
    setRep(next)
    const lines = festive
      ? { 4: 'Despacito, que es de vidrio.', 8: 'Ya está brillando. Ahora te toca a vos.' }
      : { 4: 'Guardá esas ganas para la primera serie.', 8: 'Ok, está caliente. Vamos a entrenar.' }
    const say = lines[next as 4 | 8]
    if (say) {
      setQuip(say)
      timers.current.push(window.setTimeout(() => setQuip((q) => (q === say ? null : q)), 2600))
    }
  }

  // ---- the way in ----------------------------------------------------------------
  const go = () => {
    if (phase !== 'in') return
    if (reducedMotion()) { setPhase('skip'); timers.current.push(window.setTimeout(onStart, 220)); return }
    const root = rootRef.current, btn = ctaRef.current
    if (root && btn) {
      const a = root.getBoundingClientRect(), b = btn.getBoundingClientRect()
      root.style.setProperty('--ix', `${b.left - a.left + b.width / 2}px`)
      root.style.setProperty('--iy', `${b.top - a.top + b.height / 2}px`)
    }
    try { navigator.vibrate?.(14) } catch { /* no-op */ }
    setPhase('charge')
    timers.current.push(window.setTimeout(() => setPhase('iris'), festive ? 360 : 280))
    timers.current.push(window.setTimeout(onStart, (festive ? 360 : 280) + 600))
  }
  const skip = () => {
    if (phase !== 'in') return
    setPhase('skip')
    timers.current.push(window.setTimeout(onStart, 300))
  }

  const label = streak > 0 ? 'Metele' : 'Sí, a entrenar'
  const caption = days.length
    ? done >= days.length && done > 0
      ? `Semana ${week ?? ''} completa`
      : `${week ? `Semana ${week} · ` : ''}${done} de ${days.length} ${days.length === 1 ? 'día' : 'días'}`
    : null

  return (
    <div ref={rootRef} data-theme="dark" data-phase={phase} data-festive={festive ? '1' : undefined}
      className="intro-root fixed inset-x-0 top-0 z-[70] max-w-[448px] mx-auto overflow-hidden"
      style={{ height: 'var(--app-vh, 100vh)', ...(accent ? { ['--intro-accent' as string]: accent } : {}) } as CSSProperties}>

      {/* --- the light --- */}
      {festive ? (
        <>
          <div className="intro-warm" aria-hidden />
          <div className="intro-lights"><FairyLights /></div>
        </>
      ) : (
        <div className="intro-beam-wrap" aria-hidden>
          <div className="intro-beam" />
          <div className="intro-lamp" />
        </div>
      )}
      <Dust ref={dustRef} mode={dustMode} className={festive ? '' : 'intro-dust-chalk'} />
      <div className="intro-grain" aria-hidden />

      <div className="intro-col relative h-full overflow-y-auto overscroll-contain flex flex-col items-center px-7 text-center"
        style={{ paddingTop: 'calc(var(--safe-top) + 1.75rem)', paddingBottom: 'calc(var(--safe-bottom) + .4rem)' }}>
        <div className="my-auto w-full flex flex-col items-center">

          {/* --- the emblem on its dial (or hanging, at Christmas) --- */}
          <div className={`intro-hang ${festive ? 'is-festive' : ''}`}>
            {festive && <span className="intro-thread" aria-hidden />}
            <button ref={dialRef} type="button" onClick={tapEmblem} aria-label="FORCE"
              className="intro-dial" data-rep={rep ? rep % 2 : undefined}>
              <span className="intro-dial-body">
                <Dial total={days.length} done={done} festive={festive} />
                <span className="intro-sweep" aria-hidden />
                <span className="intro-emblem-wrap">
                  <img src={emblem} alt="" className="intro-emblem" draggable={false} />
                  <span className="intro-emblem-sheen" style={{ WebkitMaskImage: `url(${emblem})`, maskImage: `url(${emblem})` }} />
                </span>
                {festive && <span className="intro-glint" aria-hidden />}
              </span>
              {rep > 0 && <span className="intro-shock" key={`s${rep}`} aria-hidden />}
              {festive && <OrnamentCap size="1.9rem" className="intro-cap" />}
            </button>
            {!festive && <span className="intro-pool" aria-hidden />}
          </div>

          <div className="intro-caption" aria-live="polite">
            {quip ? (
              <span key={quip} className="intro-quip">{quip}</span>
            ) : caption ? (
              <span className="intro-caption-in">
                <span>{caption}</span>
                {streak > 1 && (
                  <span className="text-gold"><Flame size={12} strokeWidth={2.4} />{streak} sem seguidas</span>
                )}
              </span>
            ) : null}
          </div>

          {/* --- FORCE, letters gathering --- */}
          <div className="intro-word heading text-white" aria-label="FORCE">
            {'FORCE'.split('').map((c, i) => (
              <span key={i} style={{ ['--k' as string]: i - 2 }} aria-hidden>{c}</span>
            ))}
          </div>
          <div className="intro-kicker kicker" style={accent ? { color: accent } : undefined}>{kicker}</div>

          {/* --- greeting: words rise, the name decodes --- */}
          <h1 className="intro-greet" aria-label={first ? `${greet}, ${first}` : greet}>
            <Words text={first ? `${greet},` : greet} start={11} />
            {first && <> <span className="intro-name" aria-hidden>{name || ' '}</span></>}
          </h1>

          <p className="intro-quote">
            <Words text={quote} start={15} />
            <span className="sr-only">{quote}</span>
          </p>

          {/* --- today's lift --- */}
          {big && (
            <div className="intro-card">
              {festive && <GiftBow />}
              <div className="intro-lifter"><ExerciseFigure name={big.name} pattern={big.pattern} className="h-full w-full" /></div>
              <div className="min-w-0 text-left">
                <div className="intro-card-k">Hoy te toca</div>
                <div className="intro-card-t">{big.name}</div>
                {dayLabel && (
                  <div className="intro-card-s">{dayLabel}{week ? ` · Semana ${week}` : ''}</div>
                )}
              </div>
            </div>
          )}

          {door && (
            <div className="intro-door">
              <Gift size={14} strokeWidth={2.2} />
              Hoy se abre la puerta {door} del calendario
            </div>
          )}

          {/* --- the way in --- */}
          <div className="intro-cta-wrap">
            {festive && <BowSvg className="intro-bow" />}
            <button ref={ctaRef} onClick={go} className="intro-cta">
              <span className="intro-cta-fill" aria-hidden />
              <span className="intro-cta-sheen" aria-hidden />
              {festive && <span className="intro-ribbon" aria-hidden><i /><i /></span>}
              <span className="relative">{label}</span>
              <ArrowRight size={18} strokeWidth={2.6} className="intro-cta-arrow relative" />
            </button>
          </div>
        </div>
        <button onClick={skip} className="intro-skip">Saltar</button>
      </div>
    </div>
  )
}
