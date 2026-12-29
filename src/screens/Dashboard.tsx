import type { Routine } from '../lib/types'
import type { MovementPattern } from '../lib/types'
import { StatHero, Spine } from '../components/ui'
import {
  bigThreeE1RM, weeklySetVolume, cycleTonnage, attendanceThisMonth, currentStreakWeeks, fmtTonnage, fmtKg,
  lifetimeKg, tonnageComparison,
} from '../lib/metrics'
import { PATTERN_LABEL } from '../lib/media'
import { getCheckins, getSessions, getMyRecords } from '../lib/store'
import { memberCurrentWeek, planWeek } from '../lib/week'
import { epley1RM, liftLabel } from '../lib/records'
import { useId, useState } from 'react'
import { Medallero } from '../components/Medallero'
import { StreakHeatmap } from '../components/StreakHeatmap'
import { Reveal, useInView } from '../components/Reveal'
import { CountUp } from '../components/NumberTicker'
import { Flame, TrendingUp, Dumbbell, Activity, LineChart, ArrowUp, Award, Trophy, PenLine, ChevronDown } from 'lucide-react'
import { DoneLog } from '../components/did/DoneBits'
import { LiftList } from '../components/lift/LiftStory'
import { useFriccion } from '../lib/useFriccion'
import { Records } from './Records'
import { TuAnio } from '../components/fiestas/TuAnio'

export type PanelView = 'progreso' | 'hecho' | 'records'
export function Dashboard({ routine, view = 'progreso', onView }: {
  routine: Routine; view?: PanelView; onView?: (v: PanelView) => void
}) {
  // Escalera de cuota, nivel 3+: los gráficos se desenfocan hasta que la cuota esté al día
  const velo = useFriccion().soloEstaSemana
  return (
    <div className="px-4 pt-[calc(var(--safe-top)+1rem)] pb-24">
      <div className="stagger">
        <div className="kicker">{view === 'records' ? 'Salón de la fama' : view === 'hecho' ? 'Lo que hiciste' : 'Tu progreso'}</div>
        <h1 className="heading text-2xl text-white mb-4">Panel</h1>
        <Segmented value={view} onChange={(v) => onView?.(v)}
          options={[['progreso', 'Progreso', <TrendingUp key="p" size={15} />], ['hecho', 'Hecho', <PenLine key="h" size={15} />], ['records', 'Récords', <Trophy key="r" size={15} />]]} />
      </div>
      <div key={view} className="swap-in mt-5">
        {view === 'records' ? <Records embedded /> : view === 'hecho' ? <Hecho routine={routine} /> : velo ? (
          <div className="friccion-velo friccion-velo-arriba">
            <div className="friccion-velo-fondo" aria-hidden><Progreso routine={routine} /></div>
            <div className="friccion-velo-texto">
              <p className="text-white font-bold text-[1rem]">Tu progreso te espera</p>
              <p className="text-white/65 text-[0.8rem] leading-relaxed">Los gráficos vuelven a verse cuando tu cuota esté al día. Tus récords siguen en Récords.</p>
            </div>
          </div>
        ) : <Progreso routine={routine} />}
      </div>
    </div>
  )
}

/** Lo que hiciste: cada ejercicio con su historia, y abajo lo que cambiaste del plan. */
function Hecho({ routine }: { routine: Routine }) {
  return (
    <>
      <Reveal>
        <SectionTitle icon={<LineChart size={14} />}>Tus ejercicios</SectionTitle>
        <LiftList />
      </Reveal>
      <div className="mt-7">
        <SectionTitle icon={<PenLine size={14} />}>Lo que ajustaste del plan</SectionTitle>
        <DoneLog routine={routine} />
      </div>
    </>
  )
}

/** iOS-style segmented control: one thumb that springs between options. */
function Segmented<T extends string>({ value, onChange, options }: {
  value: T; onChange: (v: T) => void; options: Array<[T, string, React.ReactNode]>
}) {
  const i = Math.max(0, options.findIndex(([v]) => v === value))
  return (
    <div className="seg" role="tablist">
      <span aria-hidden className="seg-thumb"
        style={{ width: `calc((100% - 8px) / ${options.length})`, translate: `${i * 100}% 0` }} />
      {options.map(([v, label, icon]) => (
        <button key={v} role="tab" aria-selected={v === value}
          onClick={() => { if (v !== value) { onChange(v); try { navigator.vibrate?.(6) } catch { /* no-op */ } } }}
          className={`inline-flex items-center justify-center gap-1.5 text-xs font-black uppercase tracking-wide
            ${v === value ? 'text-gold' : 'text-white/55'}`}>
          {icon}{label}
        </button>
      ))}
    </div>
  )
}

function Progreso({ routine }: { routine: Routine }) {
  const [mas, setMas] = useState(false)
  const [volRef, volOn] = useInView<HTMLDivElement>()
  const checkins = getCheckins()
  const sessions = getSessions()
  const asistencia = attendanceThisMonth(checkins)
  const racha = currentStreakWeeks(checkins)
  // the plan as it stands THIS week, not as it was on week 1
  const week = planWeek(routine, memberCurrentWeek(routine))
  const big = bigThreeE1RM(routine, week)
  const vol = weeklySetVolume(routine, week)
  const tonnage = cycleTonnage(routine)
  const month = new Date().toLocaleDateString('es-AR', { month: 'long' })

  const patterns = (Object.entries(vol) as Array<[MovementPattern, number]>)
    .filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
  const maxVol = Math.max(1, ...patterns.map(([, n]) => n))

  const rpes = sessions.filter((s) => s.rpe != null).slice(-8)

  // self-progress over time: e1RM trend per lift from the member's own records
  const byLift = new Map<string, ReturnType<typeof getMyRecords>>()
  for (const r of getMyRecords()) { const a = byLift.get(r.lift) ?? []; a.push(r); byLift.set(r.lift, a) }
  const evo = [...byLift.entries()].map(([lift, recs]) => {
    const sorted = [...recs].sort((a, b) => (a.ts < b.ts ? -1 : 1))
    const series = sorted.map((r) => epley1RM(r.kg, r.reps))
    return { lift, label: liftLabel(lift), series, delta: Math.round((series[series.length - 1] - series[0]) * 10) / 10, best: Math.max(...series) }
  }).sort((a, b) => b.best - a.best)

  return (
    <div>
      {/* Dec 8 → Jan 6: the member's year, wrapped as a present to open */}
      <TuAnio routine={routine} />

      {/* attendance + streak — the numbers count up as they come into view */}
      <Reveal delay={80}>
        <div className="grid grid-cols-2 gap-3 mb-3">
          <div className="card p-4 flex items-center gap-3">
            <div className="flex-1"><StatHero value={<CountUp to={asistencia} delay={200} />} label={`Días en ${month}`} /></div>
          </div>
          <div className="card p-4 flex items-center justify-center gap-2">
            <Flame className="text-gold" size={22} />
            <div><StatHero value={<CountUp to={racha} delay={320} />} label="Semanas seguidas" /></div>
          </div>
        </div>
      </Reveal>

      {/* training heatmap — a scannable shape of your last 12 weeks */}
      <Reveal delay={140}>
        <div className="card p-4 mb-6">
          <div className="kicker mb-3">Tu constancia</div>
          <StreakHeatmap dates={[...checkins, ...sessions.map((s) => s.date)]} />
        </div>
      </Reveal>

      {/* personal medals (constancia ladders + strength by category) */}
      <Reveal>
        <SectionTitle icon={<Award size={14} />}>Tus medallas</SectionTitle>
        <div className="mb-6"><Medallero /></div>
      </Reveal>

      {/* lifetime odometer: everything you ever moved in FORCE, made tangible */}
      <Reveal delay={110}>
        <Odometer routine={routine} />
      </Reveal>

      {/* self-progress over time */}
      <Reveal>
      <SectionTitle icon={<LineChart size={14} />}>Tu evolución</SectionTitle>
      <div className="space-y-2 mb-6">
        {evo.length === 0 && (
          <Empty>Entrená los básicos y cada récord que hagas va a dibujar tu progreso acá.</Empty>
        )}
        {evo.filter((e) => e.series.length >= 2).map((e) => (
          <div key={e.lift} className="card p-3.5">
            <div className="flex items-center justify-between mb-1">
              <div className="font-bold text-white text-sm">{e.label}</div>
              {e.delta > 0 ? (
                <div className="flex items-center gap-1 text-gold text-sm font-black"><ArrowUp size={14} />+{fmtKg(e.delta)} kg</div>
              ) : (
                <div className="text-white/40 text-xs">{fmtKg(e.best)} kg est.</div>
              )}
            </div>
            <Spark values={e.series} dynamic />
          </div>
        ))}
        {/* one mark each: a line per lift is enough until there is a second to compare */}
        {evo.some((e) => e.series.length < 2) && (
          <div className="card px-4 py-1.5">
            {evo.filter((e) => e.series.length < 2).map((e, i) => (
              <div key={e.lift} className={`flex flex-wrap items-baseline justify-between gap-x-3 py-2.5 ${i ? 'border-t border-white/10' : ''}`}>
                <span className="text-white font-bold text-sm">{e.label}</span>
                <span className="text-white/60 text-[0.78rem] font-semibold whitespace-nowrap">Primera marca: <b className="text-gold">{fmtKg(e.series[0])} kg</b></span>
              </div>
            ))}
          </div>
        )}
      </div>
      </Reveal>

      {/* the technical part stays, one tap away */}
      <button onClick={() => setMas((v) => !v)} aria-expanded={mas}
        className="press card w-full min-h-[3.25rem] px-4 mb-4 flex items-center justify-between text-left">
        <span className="text-white font-extrabold text-[0.95rem]">{mas ? 'Ver menos' : 'Más datos: 1RM, volumen y esfuerzo'}</span>
        <ChevronDown size={18} className="text-gold transition-transform duration-300" style={{ rotate: mas ? '180deg' : '0deg' }} />
      </button>
      {mas && <div className="swap-in">
      {/* Big lifts e1RM */}
      <Reveal>
      <SectionTitle icon={<TrendingUp size={14} />}>Fuerza estimada (1RM)</SectionTitle>
      <div className="space-y-2 mb-6">
        {big.map((b) => (
          <div key={b.slug} className="card p-3.5 flex items-center gap-3">
            <Spine />
            <div className="flex-1 min-w-0">
              <div className="font-bold text-white truncate">{b.name}</div>
              <div className="text-xs text-white/50">Mejor serie: {fmtKg(b.topSetKg)} kg × {b.reps}</div>
            </div>
            <div className="text-right">
              <div className="text-gold text-2xl font-black leading-none tabular-nums">{fmtKg(b.e1rm)}</div>
              <div className="text-[0.55rem] uppercase tracking-micro text-white/40 font-bold">kg est.</div>
            </div>
          </div>
        ))}
        {big.length === 0 && <Empty>Cuando tu rutina tenga cargas en sentadilla, peso muerto o press de banca, vas a ver tu 1RM estimado.</Empty>}
      </div>
      </Reveal>

      {/* volume by pattern */}
      <Reveal>
      <SectionTitle icon={<Dumbbell size={14} />}>Volumen por patrón (series)</SectionTitle>
      <div ref={volRef} className="card p-4 mb-6 space-y-2.5">
        {patterns.map(([p, n], i) => (
          <div key={p} className="flex items-center gap-3">
            <span className="text-xs text-white/60 w-24 shrink-0">{PATTERN_LABEL[p]}</span>
            <div className="flex-1 h-2.5 rounded-bar bg-white/8 overflow-hidden">
              {/* grows from zero, staggered, once the card scrolls into view */}
              <div className={`h-full rounded-bar bg-gold-fill ${volOn ? 'bar-grow' : ''}`}
                style={{ width: `${(n / maxVol) * 100}%`, animationDelay: `${i * 70}ms`, ...(volOn ? {} : { transform: 'scaleX(0)' }) }} />
            </div>
            <span className="text-xs font-bold text-gold w-6 text-right tabular-nums">{n}</span>
          </div>
        ))}
      </div>
      </Reveal>

      {/* effort trend */}
      <Reveal>
      <SectionTitle icon={<Activity size={14} />}>Esfuerzo reciente (RPE)</SectionTitle>
      <div className="card p-4 mb-6">
        {rpes.length >= 2 ? <Spark values={rpes.map((s) => s.rpe!)} /> : (
          <Empty>Registrá el esfuerzo al terminar de entrenar y vas a ver tu tendencia acá.</Empty>
        )}
      </div>
      </Reveal>

      {/* tonnage */}
      <Reveal>
      <div className="card p-4 flex items-center justify-between">
        <div>
          <div className="kicker mb-1">Tonelaje del plan</div>
          <div className="text-white/50 text-xs">Carga total levantada en un ciclo completo</div>
        </div>
        <div className="text-gold text-2xl font-black tabular-nums">{fmtTonnage(tonnage)}</div>
      </div>
      </Reveal>

      <p className="mt-5 text-[0.66rem] text-white/35 leading-relaxed text-center">
        Cómo se calcula: 1RM estimado con la fórmula de Epley (carga × [1 + reps/30]).
        Tonelaje = carga × reps × series. Barra olímpica de 20 kg; "x lado" = peso por lado.
      </p>
      </div>}
    </div>
  )
}

// Lifetime tonnage: a rolling odometer + a size comparison members can quote to
// each other ("ya levanté un colectivo"). Hidden until the first session exists.
function Odometer({ routine }: { routine: Routine }) {
  const sessions = getSessions()
  if (sessions.length === 0) return null
  const { kg, approx } = lifetimeKg(routine, sessions)
  if (kg <= 0) return null
  const t = kg / 1000
  const { passed, next } = tonnageComparison(kg)
  return (
    <div className="hero-card rounded-card p-4 mb-3">
      <div className="kicker mb-1">Levantaste en total</div>
      <div className="flex items-baseline gap-1.5">
        <span className="text-gold text-4xl font-black tabular-nums leading-none">
          {t >= 1 ? <CountUp to={t} decimals={t < 10 ? 1 : 0} delay={150} /> : <CountUp to={kg} delay={150} />}
        </span>
        <span className="text-gold/70 font-black">{t >= 1 ? 'toneladas' : 'kg'}</span>
        {approx && <span className="text-white/35 text-[0.6rem] font-bold ml-1">aprox.</span>}
      </div>
      {passed && <div className="text-white/75 text-sm mt-1.5">Más que <b className="text-white">{passed}</b></div>}
      {next && (
        <div className="text-white/40 text-[0.68rem] mt-0.5">
          Camino a {next.text} ({next.t} t)
        </div>
      )}
    </div>
  )
}

function SectionTitle({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 mb-2.5 px-1">
      <span className="text-gold">{icon}</span>
      <h3 className="heading text-sm text-white/85">{children}</h3>
      <div className="flex-1 h-px bg-white/8" />
    </div>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-white/45 text-sm py-2 text-center">{children}</p>
}

// Sparkline that comes alive when SEEN: the line draws itself left→right, a soft
// gold area fades up beneath it, and the dots/labels pop in staggered.
function Spark({ values, dynamic = false }: { values: number[]; dynamic?: boolean }) {
  const [ref, on] = useInView<SVGSVGElement>()
  // useId can emit ':' (invalid inside url(#…) refs in some engines) — strip it
  const uid = 'spark' + useId().replace(/[^a-zA-Z0-9-]/g, '')
  const W = 280, H = 84, pad = 8, head = 20 // head: room for the number over the highest dot
  const lo = Math.min(...values), hi = Math.max(...values)
  const min = dynamic ? lo - (hi - lo) * 0.15 - 0.01 : 1
  const max = dynamic ? hi + (hi - lo) * 0.15 + 0.01 : 10
  const pts = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (W - pad * 2)
    const y = head + (1 - (v - min) / (max - min)) * (H - head - pad)
    return [x, y] as const
  })
  // every number while they fit; a long history names its start, its best and today
  const best = values.lastIndexOf(hi)
  const named = (i: number) => values.length <= 7 || i === 0 || i === values.length - 1
    || (i === best && Math.min(i, values.length - 1 - i) * (W - pad * 2) / (values.length - 1) > 34)
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
  const area = `${d} L${pts[pts.length - 1][0].toFixed(1)},${H - pad} L${pts[0][0].toFixed(1)},${H - pad} Z`
  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full h-[5.25rem]"
      style={{ visibility: on ? undefined : 'hidden' }}>
      <defs>
        <linearGradient id={uid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="text-gold-ink" stopColor="currentColor" stopOpacity="0.30" />
          <stop offset="1" className="text-gold-ink" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${uid})`} className={on ? 'spark-area' : undefined} />
      <path d={d} pathLength={1} className={`stroke-gold-ink ${on ? 'spark-draw' : ''}`}
        fill="none" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
      {pts.map((p, i) => (
        <g key={i} className={on ? 'spark-dot' : undefined} style={{ animationDelay: `${0.45 + i * 0.09}s` }}>
          <circle cx={p[0]} cy={p[1]} r={3} className="fill-gold-ink" />
          {named(i) && <text x={p[0]} y={p[1] - 8} textAnchor={i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'} dx={i === 0 ? -3 : i === pts.length - 1 ? 3 : 0}
            fontSize="10" fontWeight="700" className={i === pts.length - 1 ? 'fill-gold-ink' : 'fill-white/60'}>{values[i].toLocaleString('es-AR')}</text>}
        </g>
      ))}
    </svg>
  )
}
