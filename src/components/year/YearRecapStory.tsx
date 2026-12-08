import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X, Share2, Download, AtSign, Check, Clapperboard, RotateCcw, Sparkles, Mountain, Zap, Sprout, TrendingUp, Infinity as InfinityIcon, RotateCw } from 'lucide-react'
import emblemUrl from '../../assets/logo/emblem_gold_t.png'
import type { YearRecap } from '../../lib/yearRecap'
import { yearGrid, MONTHS, WEEKDAY_SHORT } from '../../lib/yearRecap'
import type { ShareData } from '../../lib/share/types'
import { renderPng, makeCanvas } from '../../lib/share/cards'
import { canShareFiles, fileName, recordVideo, saveFile, shareFile, videoMime } from '../../lib/share/export'
import { CountUp } from '../NumberTicker'
import { ExerciseFigure } from '../AnimatedExercise'
import { HANDLE } from '../ShareCard'

type Slide = 'intro' | 'dias' | 'tiempo' | 'kilos' | 'ritmo' | 'racha' | 'records' | 'insignia' | 'perfil' | 'final'

// where the gold aura sits on each slide — it drifts, so the story feels like one take
const AURA: Record<Slide, [number, number]> = {
  intro: [70, 24], dias: [30, 30], tiempo: [76, 40], kilos: [24, 62], ritmo: [70, 70],
  racha: [50, 36], records: [78, 30], insignia: [36, 46], perfil: [60, 40], final: [50, 22],
}
const DUR: Partial<Record<Slide, number>> = { intro: 4.5, dias: 7, perfil: 7.5 }

const fmtDate = (d: string) => {
  const [, m, day] = d.split('-').map(Number)
  return `${day} de ${MONTHS[m - 1]}`
}
const es = (n: number) => n.toLocaleString('es-AR')
const first = (n: string) => n.trim().split(/\s+/)[0] ?? ''
const d = (s: number): CSSProperties => ({ ['--d' as string]: `${s}s` })

export function YearRecapStory({ data, onClose, start = 0 }: { data: YearRecap; onClose: () => void; start?: number }) {
  const slides = useMemo(() => {
    const s: Slide[] = ['intro', 'dias']
    if (data.hours != null && data.hours > 0) s.push('tiempo')
    if (data.kg > 0) s.push('kilos')
    if (data.weekday) s.push('ritmo')
    if (data.streak && data.streak.weeks >= 2) s.push('racha')
    if (data.records.count > 0) s.push('records')
    if (data.signature) s.push('insignia')
    s.push('perfil', 'final')
    return s
  }, [data])
  const [i, setI] = useState(start)
  const [paused, setPaused] = useState(false)
  const cur = slides[i]
  const next = () => setI((n) => Math.min(slides.length - 1, n + 1))
  const back = () => setI((n) => Math.max(0, n - 1))
  const press = useRef<{ t: number; timer: number } | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') next()
      if (e.key === 'ArrowLeft') back()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose])

  // hold to pause, tap to move — like every story app, so nobody needs to be taught
  const onDown = () => {
    const timer = window.setTimeout(() => setPaused(true), 180)
    press.current = { t: performance.now(), timer }
  }
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current; press.current = null
    if (!p) return
    window.clearTimeout(p.timer)
    const held = performance.now() - p.t > 180
    setPaused(false)
    if (held || cur === 'final') return
    const r = e.currentTarget.getBoundingClientRect()
    if ((e.clientX - r.left) / r.width < 0.3) back(); else next()
  }

  const share: ShareData = useMemo(() => ({ kind: 'year', name: data.name, year: data }), [data])
  const [ax, ay] = AURA[cur]

  return createPortal(
    <div data-theme="dark" role="dialog" aria-modal="true" aria-label={`Tu ${data.year} en FORCE`}
      className={`yr ${paused ? 'yr-paused' : ''}`} style={{ ['--ax' as string]: `${ax}%`, ['--ay' as string]: `${ay}%` }}>
      <div className="yr-aura" aria-hidden />
      <div className="yr-grain" aria-hidden />
      <div className="yr-ruler" aria-hidden />

      <div className="relative z-10 shrink-0 px-4 pt-[calc(var(--safe-top)+0.6rem)]">
        <div className="yr-bars">
          {slides.map((s, k) => (
            <span key={s} className={`yr-bar ${k < i ? 'is-done' : k === i ? 'is-now' : ''}`}>
              <i key={k === i ? `now-${i}` : 'x'} style={{ ['--dur' as string]: `${DUR[s] ?? 6}s` }}
                onAnimationEnd={() => { if (k === i && s !== 'final') next() }} />
            </span>
          ))}
        </div>
        <div className="mt-1.5 flex items-center justify-between">
          <span className="flex items-center gap-2 pl-0.5">
            <img src={emblemUrl} alt="" className="h-3.5 w-auto opacity-90" />
            <span className="text-[0.6rem] font-black uppercase tracking-[0.32em] text-white/55">Resumen {data.year}</span>
          </span>
          <button onClick={onClose} aria-label="Cerrar" className="press -mr-2 grid h-11 w-11 place-items-center text-white/80">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-white/10"><X size={18} /></span>
          </button>
        </div>
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto px-7"
        onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={() => { if (press.current) window.clearTimeout(press.current.timer); press.current = null; setPaused(false) }}>
        <div key={cur} className="my-auto w-full py-4">
          {cur === 'intro' && <Intro data={data} />}
          {cur === 'dias' && <Dias data={data} />}
          {cur === 'tiempo' && <Tiempo data={data} />}
          {cur === 'kilos' && <Kilos data={data} />}
          {cur === 'ritmo' && <Ritmo data={data} />}
          {cur === 'racha' && <Racha data={data} />}
          {cur === 'records' && <Records data={data} />}
          {cur === 'insignia' && <Insignia data={data} />}
          {cur === 'perfil' && <Perfil data={data} />}
          {cur === 'final' && <Final data={data} share={share} onReplay={() => setI(0)} onClose={onClose} />}
        </div>
      </div>

      {cur !== 'final' && (
        <div className="relative z-10 shrink-0 pb-[calc(max(env(safe-area-inset-bottom),0.5rem)+0.6rem)] text-center">
          <span className="yr-hint text-[0.6rem] font-bold uppercase tracking-[0.3em] text-gold/70">
            {i === 0 ? 'Tocá para empezar' : paused ? 'En pausa' : 'Tocá para seguir'}
          </span>
        </div>
      )}
    </div>,
    document.body,
  )
}

// ---- slides -----------------------------------------------------------------

function Kicker({ children, delay = 0.05 }: { children: ReactNode; delay?: number }) {
  return <div className="yr-in text-[0.66rem] font-black uppercase tracking-[0.3em] text-gold" style={d(delay)}>{children}</div>
}

function Intro({ data }: { data: YearRecap }) {
  return (
    <div>
      <Kicker>FORCE · Resumen anual</Kicker>
      {/* foil goes on each digit: background-clip text on the parent can't paint
          children that animate on their own layer */}
      <h1 className="mt-3 whitespace-nowrap text-[clamp(5rem,30vw,8rem)] font-black leading-[0.86] tracking-[-0.04em]" aria-label={String(data.year)}>
        {[...String(data.year)].map((ch, k) => (
          <span key={k} className="yr-digit" aria-hidden><span className="yr-foil-sweep" style={d(0.15 + k * 0.09)}>{ch}</span></span>
        ))}
      </h1>
      <div className="yr-in mt-5 h-px w-24 bg-gradient-to-r from-gold to-transparent" style={d(0.7)} />
      <p className="yr-in mt-5 text-[1.45rem] font-extrabold leading-tight" style={d(0.8)}>
        {first(data.name) ? `${first(data.name)}, este` : 'Este'} fue tu año en fuerza.
      </p>
      <p className="yr-in mt-2 text-sm text-white/55" style={d(1)}>Lo armamos con cada entrenamiento que registraste.</p>
    </div>
  )
}

/** The signature: the whole year as dots, lit in a wave from January on. */
export function YearDots({ data, delay = 0.6, span = 1.8 }: { data: YearRecap; delay?: number; span?: number }) {
  const grid = useMemo(() => yearGrid(data.year), [data.year])
  const on = useMemo(() => new Set(data.days), [data.days])
  const rec = useMemo(() => new Set(data.recordDays), [data.recordDays])
  const cols = Math.max(...grid.map((g) => g.col)) + 1
  const P = 10
  return (
    <svg viewBox={`0 0 ${cols * P} ${7 * P + 14}`} className="w-full" aria-hidden>
      {grid.map((g, k) => {
        const lit = on.has(g.date)
        const isRec = rec.has(g.date)
        const cx = g.col * P + P / 2, cy = g.row * P + P / 2
        return lit ? (
          <g key={g.date} className="yr-dot" style={d(delay + (k / grid.length) * span)}>
            {isRec && <circle cx={cx} cy={cy} r={4.6} fill="none" stroke="#EADEB4" strokeOpacity={0.55} strokeWidth={0.8} />}
            <circle cx={cx} cy={cy} r={isRec ? 3.4 : 3} fill={isRec ? '#EADEB4' : '#C6AE78'} />
          </g>
        ) : <circle key={g.date} cx={cx} cy={cy} r={2.3} fill="rgb(244 239 228 / .09)" />
      })}
      {MONTHS.map((m, k) => {
        const g = grid.find((x) => x.month === k)!
        return <text key={m} x={g.col * P + 1} y={7 * P + 11} fontSize={6.5} fontWeight={700} fill="rgb(244 239 228 / .38)">{m[0].toUpperCase()}</text>
      })}
    </svg>
  )
}

function Dias({ data }: { data: YearRecap }) {
  return (
    <div>
      <Kicker>Tu año en puntos</Kicker>
      <div className="yr-in mt-3 flex items-baseline gap-3" style={d(0.15)}>
        <span className="yr-foil text-[5.2rem] font-black leading-none tracking-[-0.04em]"><CountUp to={data.days.length} duration={1600} delay={500} /></span>
        <span className="text-xl font-extrabold leading-tight">{data.days.length === 1 ? 'día' : 'días'}<br />entrenando</span>
      </div>
      <div className="yr-in mt-6" style={d(0.35)}><YearDots data={data} /></div>
      <p className="yr-in mt-5 text-[0.95rem] leading-relaxed text-white/70" style={d(2.4)}>
        Cada punto dorado es un día que elegiste venir.
        {data.recordDays.length > 0 && <> Los que brillan más, <b className="text-gold-pale">récords</b>.</>}
      </p>
      {data.firstDate && <p className="yr-in mt-2 text-sm text-white/45" style={d(2.7)}>Todo arrancó el {fmtDate(data.firstDate)}.</p>}
    </div>
  )
}

function Tiempo({ data }: { data: YearRecap }) {
  const avg = data.sessions ? Math.round(((data.hours ?? 0) * 60) / data.sessions) : 0
  const R = 70, L = 2 * Math.PI * R
  return (
    <div className="text-center">
      <Kicker>Tiempo en sala</Kicker>
      <div className="yr-in relative mx-auto mt-6 h-56 w-56" style={d(0.15)}>
        <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90">
          <circle cx="80" cy="80" r={R} fill="none" stroke="rgb(255 255 255 / .08)" strokeWidth="3" />
          {Array.from({ length: 60 }, (_, k) => {
            const a = (k / 60) * Math.PI * 2
            const r1 = 78, r2 = k % 5 === 0 ? 72 : 75
            return <line key={k} x1={80 + Math.cos(a) * r1} y1={80 + Math.sin(a) * r1} x2={80 + Math.cos(a) * r2} y2={80 + Math.sin(a) * r2} stroke="rgb(198 174 120 / .35)" strokeWidth={k % 5 === 0 ? 1.2 : 0.6} />
          })}
          <circle cx="80" cy="80" r={R} fill="none" stroke="#C6AE78" strokeWidth="3" strokeLinecap="round" className="yr-draw" style={{ ['--len' as string]: `${L}`, ...d(0.4) }} />
        </svg>
        <div className="absolute inset-0 grid place-items-center">
          <div>
            <div className="yr-foil text-[4.2rem] font-black leading-none tracking-[-0.03em]"><CountUp to={data.hours ?? 0} duration={1500} delay={450} /></div>
            <div className="mt-1 text-[0.62rem] font-black uppercase tracking-[0.3em] text-white/55">horas</div>
          </div>
        </div>
      </div>
      {data.matches != null && data.matches >= 1 && (
        <p className="yr-in mt-6 text-[1.3rem] font-extrabold leading-snug" style={d(1.4)}>
          Como ver <span className="text-gold">{es(data.matches)}</span> {data.matches === 1 ? 'partido' : 'partidos'} de fútbol enteros.
        </p>
      )}
      <p className="yr-in mt-2 text-sm text-white/50" style={d(1.7)}>Unos {avg} minutos por entrenamiento, sin apuro.</p>
    </div>
  )
}

function Kilos({ data }: { data: YearRecap }) {
  const tons = data.kg / 1000
  const n = Math.max(3, Math.min(9, Math.round(Math.log2(tons + 1) * 1.4)))
  return (
    <div>
      <Kicker>Kilos movidos</Kicker>
      <div className="yr-in mt-3" style={d(0.15)}>
        <div className="yr-foil text-[clamp(3.2rem,16vw,4.6rem)] font-black leading-none tracking-[-0.035em]">
          <CountUp to={data.kg} duration={1800} delay={400} />
        </div>
        <div className="mt-1 text-[0.66rem] font-black uppercase tracking-[0.3em] text-white/55">kilos en todo el año</div>
      </div>
      {/* a bar loading up, plate after plate */}
      <svg viewBox="0 0 300 120" className="mt-7 w-full" aria-hidden>
        <rect x="6" y="57" width="288" height="6" rx="3" fill="rgb(244 239 228 / .22)" />
        {Array.from({ length: n }, (_, k) => {
          const h = 104 - k * 7, w = 11
          return (
            <g key={k}>
              <rect className="yr-plate" style={d(0.5 + k * 0.14)} x={160 + k * (w + 3)} y={60 - h / 2} width={w} height={h} rx="2.5" fill={k % 2 ? '#8A6A38' : '#C6AE78'} />
              <rect className="yr-plate" style={d(0.5 + k * 0.14)} x={140 - (k + 1) * (w + 3)} y={60 - h / 2} width={w} height={h} rx="2.5" fill={k % 2 ? '#8A6A38' : '#C6AE78'} />
            </g>
          )
        })}
        <rect x="143" y="54" width="14" height="12" rx="2" fill="rgb(244 239 228 / .35)" />
      </svg>
      {data.comparison && (
        <p className="yr-in mt-6 text-[1.35rem] font-extrabold leading-snug" style={d(0.6 + n * 0.14)}>
          Más que <span className="text-gold">{data.comparison}</span>.
        </p>
      )}
      <p className="yr-in mt-2 text-sm text-white/50" style={d(0.8 + n * 0.14)}>Uno por uno, serie por serie.</p>
    </div>
  )
}

function Ritmo({ data }: { data: YearRecap }) {
  const w = data.weekday!, m = data.bestMonth
  const maxW = Math.max(...w.counts, 1), maxM = Math.max(...(m?.counts ?? [1]), 1)
  return (
    <div>
      <Kicker>Tu ritmo</Kicker>
      <h2 className="yr-in mt-3 text-[2.2rem] font-black leading-[1.02] tracking-[-0.02em]" style={d(0.15)}>
        Sos de <span className="yr-foil">{w.plural}</span>.
      </h2>
      <p className="yr-in mt-2 text-sm text-white/55" style={d(0.3)}>El {Math.round(w.share * 100)}% de tus días de entreno cayeron ese día.</p>
      <div className="mt-6 flex h-36 items-end gap-2.5">
        {w.counts.map((c, k) => (
          <div key={k} className="flex flex-1 flex-col items-center gap-2">
            <div className="flex h-28 w-full items-end">
              <svg viewBox="0 0 10 100" preserveAspectRatio="none" className="h-full w-full">
                <rect className="yr-grow" style={d(0.45 + k * 0.08)} x="0" y={100 - Math.max(4, (c / maxW) * 100)} width="10" height={Math.max(4, (c / maxW) * 100)} rx="2"
                  fill={k === w.idx ? '#C6AE78' : 'rgb(244 239 228 / .16)'} />
              </svg>
            </div>
            <span className={`text-[0.7rem] font-black ${k === w.idx ? 'text-gold' : 'text-white/40'}`}>{WEEKDAY_SHORT[k]}</span>
          </div>
        ))}
      </div>
      {m && (
        <div className="yr-in mt-7 border-t border-white/10 pt-4" style={d(1.2)}>
          <div className="flex h-10 items-end gap-1">
            {m.counts.map((c, k) => (
              <svg key={k} viewBox="0 0 10 40" preserveAspectRatio="none" className="h-full flex-1">
                <rect className="yr-grow" style={d(1.3 + k * 0.04)} x="0" y={40 - Math.max(2, (c / maxM) * 40)} width="10" height={Math.max(2, (c / maxM) * 40)} rx="1.5"
                  fill={k === m.idx ? '#EADEB4' : 'rgb(198 174 120 / .3)'} />
              </svg>
            ))}
          </div>
          <p className="mt-3 text-[0.95rem] text-white/75"><b className="capitalize text-white">{m.label}</b> fue tu mejor mes: {m.count} {m.count === 1 ? 'día' : 'días'} entrenando.</p>
        </div>
      )}
    </div>
  )
}

function Racha({ data }: { data: YearRecap }) {
  const s = data.streak!
  return (
    <div className="text-center">
      <Kicker>Constancia</Kicker>
      <div className="yr-in relative mx-auto mt-5 grid h-40 w-40 place-items-center" style={d(0.1)}>
        <div className="absolute inset-0 rounded-full" style={{ background: 'radial-gradient(circle, rgb(198 174 120 / .22), transparent 68%)' }} />
        <svg viewBox="0 0 24 24" className="h-28 w-28" aria-hidden>
          <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"
            fill="none" stroke="#EADEB4" strokeWidth="0.9" strokeLinecap="round" strokeLinejoin="round" className="yr-draw" style={{ ['--len' as string]: '70', ...d(0.3) }} />
        </svg>
      </div>
      <div className="yr-in mt-2 yr-foil text-[5rem] font-black leading-none tracking-[-0.04em]" style={d(0.6)}><CountUp to={s.weeks} duration={1200} delay={700} /></div>
      <p className="yr-in mt-1 text-xl font-extrabold" style={d(0.8)}>semanas seguidas, sin aflojar</p>
      <p className="yr-in mt-3 text-sm text-white/55" style={d(1.1)}>Tu racha más larga arrancó el {fmtDate(s.from)}.</p>
    </div>
  )
}

function Records({ data }: { data: YearRecap }) {
  const { count, progress, heaviest } = data.records
  const pts = progress?.points ?? []
  const lo = Math.min(...pts), hi = Math.max(...pts)
  const path = pts.map((v, k) => `${k === 0 ? 'M' : 'L'} ${10 + (k / Math.max(1, pts.length - 1)) * 280} ${100 - ((v - lo) / Math.max(1, hi - lo)) * 80}`).join(' ')
  return (
    <div>
      <Kicker>Récords</Kicker>
      <div className="yr-in mt-3 flex items-baseline gap-3" style={d(0.15)}>
        <span className="yr-foil text-[5rem] font-black leading-none tracking-[-0.04em]"><CountUp to={count} duration={900} delay={400} /></span>
        <span className="text-xl font-extrabold leading-tight">{count === 1 ? 'récord' : 'récords'}<br />personales</span>
      </div>
      {progress ? (
        <>
          <svg viewBox="0 0 300 115" className="mt-6 w-full overflow-visible" aria-hidden>
            {[20, 60, 100].map((y) => <line key={y} x1="0" x2="300" y1={y} y2={y} stroke="rgb(244 239 228 / .07)" />)}
            <path d={path} fill="none" stroke="#C6AE78" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="yr-draw" style={{ ['--len' as string]: '600', ...d(0.5) }} />
            {pts.map((v, k) => (
              <circle key={k} className="yr-dot" style={d(0.6 + (k / Math.max(1, pts.length - 1)) * 1.4)}
                cx={10 + (k / Math.max(1, pts.length - 1)) * 280} cy={100 - ((v - lo) / Math.max(1, hi - lo)) * 80}
                r={k === pts.length - 1 ? 5 : 3.2} fill={k === pts.length - 1 ? '#EADEB4' : '#050504'} stroke="#C6AE78" strokeWidth="1.6" />
            ))}
          </svg>
          <p className="yr-in mt-5 text-[1.3rem] font-extrabold leading-snug" style={d(2)}>
            {progress.lift}: de {es(progress.from)} a <span className="text-gold">{es(progress.to)} kg</span>.
          </p>
          <p className="yr-in mt-1 text-sm text-white/55" style={d(2.2)}>+{es(Math.round((progress.to - progress.from) * 10) / 10)} kg en el año. Despacio, pero sin volver atrás.</p>
        </>
      ) : heaviest && (
        <p className="yr-in mt-6 text-[1.25rem] font-extrabold leading-snug" style={d(0.5)}>
          Tu marca más pesada: {heaviest.lift}, <span className="text-gold">{es(heaviest.kg)} kg × {heaviest.reps}</span>.
        </p>
      )}
    </div>
  )
}

function Insignia({ data }: { data: YearRecap }) {
  const s = data.signature!
  return (
    <div className="text-center">
      <Kicker>Tu ejercicio del año</Kicker>
      <div className="yr-in relative mx-auto mt-4 h-56 w-56" style={d(0.15)}>
        <div className="absolute inset-4 rounded-full border border-gold/25" style={{ background: 'radial-gradient(circle at 50% 40%, rgb(198 174 120 / .16), transparent 70%)' }} />
        <ExerciseFigure name={s.name} pattern="other" className="absolute inset-6 text-gold" />
      </div>
      <h2 className="yr-in mt-4 text-[2rem] font-black leading-[1.05] tracking-[-0.02em]" style={d(0.5)}>{s.name}</h2>
      <p className="yr-in mt-2 text-white/65" style={d(0.75)}>Fue tu Big One <b className="text-gold">{s.count} veces</b>.</p>
    </div>
  )
}

const ARCH_ICON = { sprout: Sprout, trending: TrendingUp, mountain: Mountain, infinity: InfinityIcon, rotate: RotateCw, zap: Zap, sparkle: Sparkles } as const

function Perfil({ data }: { data: YearRecap }) {
  const a = data.archetype
  const Ico = ARCH_ICON[a.icon as keyof typeof ARCH_ICON] ?? Sparkles
  return (
    <div className="text-center">
      <Kicker>Tu perfil {data.year}</Kicker>
      <div className="yr-card mx-auto mt-5 w-[min(17rem,78vw)]">
        <div className="yr-card-in">
          <div className="yr-face relative overflow-hidden rounded-[1.4rem] border border-gold/40 px-6 pb-7 pt-8"
            style={{ background: 'linear-gradient(160deg, #1d1a12 0%, #0b0a07 70%)', boxShadow: '0 1.5rem 3rem rgb(0 0 0 / .6), inset 0 0 0 1px rgb(234 222 180 / .08)' }}>
            <div className="mx-auto grid h-20 w-20 place-items-center rounded-full border border-gold/50 bg-gold/10 text-gold-pale"><Ico size={36} strokeWidth={1.6} /></div>
            <div className="mt-5 text-[0.6rem] font-black uppercase tracking-[0.32em] text-gold/80">{first(data.name)} es</div>
            <div className="yr-foil mt-1 text-[2.3rem] font-black leading-none tracking-[-0.02em]">{a.title}</div>
            <div className="mx-auto mt-4 h-px w-14 bg-gold/40" />
            <p className="mt-4 text-[0.92rem] leading-relaxed text-white/75">{a.line}</p>
            <span className="yr-sheen" />
          </div>
          <div className="yr-face yr-back grid place-items-center rounded-[1.4rem] border border-gold/30" style={{ background: 'linear-gradient(160deg, #15130d, #050504)' }}>
            <img src={emblemUrl} alt="" className="w-28 opacity-90" />
          </div>
        </div>
      </div>
      {data.records.count > 0 && <p className="yr-in mt-6 text-sm text-white/50" style={d(1.8)}>{data.sessions} entrenamientos · {data.records.count} {data.records.count === 1 ? 'récord' : 'récords'}</p>}
    </div>
  )
}

// ---- the last slide: the poster, ready to post ---------------------------------

function Final({ data, share, onReplay, onClose }: { data: YearRecap; share: ShareData; onReplay: () => void; onClose: () => void }) {
  const [png, setPng] = useState<File | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [video, setVideo] = useState<File | null>(null)
  const [rec, setRec] = useState<number | null>(null) // recording progress 0..1
  const [note, setNote] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const host = useRef<HTMLDivElement>(null)
  const canVideo = useMemo(() => !!videoMime(), [])

  useEffect(() => {
    let alive = true, made: string | null = null
    renderPng(share).then((b) => {
      if (!alive || !b) return
      made = URL.createObjectURL(b)
      setPng(new File([b], fileName(share, 'png'), { type: 'image/png' })); setUrl(made)
    })
    return () => { alive = false; if (made) URL.revokeObjectURL(made) }
  }, [share])
  useEffect(() => { if (!note) return; const t = window.setTimeout(() => setNote(null), 2600); return () => window.clearTimeout(t) }, [note])

  const go = (f: File | null) => {
    if (!f) return
    try { navigator.vibrate?.(8) } catch { /* no-op */ }
    shareFile(f).then((r) => { if (r === 'saved') setNote('Guardado en tu teléfono'); if (r === 'failed') setNote('No se pudo compartir') })
  }
  const makeVideo = async () => {
    if (rec != null || !host.current) return
    const c = makeCanvas()
    c.className = 'block max-h-full max-w-full rounded-[1rem]'
    c.style.boxShadow = '0 1.2rem 3rem rgb(0 0 0 / .6), 0 0 0 1px rgb(198 174 120 / .3)'
    host.current.replaceChildren(c)
    setRec(0)
    try {
      const f = await recordVideo(share, c, 8, (p) => setRec(p))
      if (f) { setVideo(f); setNote('Video listo') } else setNote('Tu teléfono no pudo grabar el video')
    } catch { setNote('Tu teléfono no pudo grabar el video') }
    setRec(null)
  }

  const sharable = png ? canShareFiles(png) : true
  return (
    <div className="flex flex-col items-center text-center">
      <Kicker>Tu {data.year}, listo para compartir</Kicker>
      <div className="yr-in relative mt-4 flex h-[min(46vh,25rem)] w-full items-center justify-center" style={d(0.15)}>
        <div ref={host} className={`h-full ${rec != null ? 'flex items-center justify-center' : 'hidden'}`} />
        {rec == null && (url
          ? <img src={url} alt={`Tu resumen ${data.year}`} className="share-img block max-h-full max-w-full rounded-[1rem]" draggable={false} />
          : <span className="share-skeleton" />)}
        {rec != null && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-gold/40 bg-black/80 px-3 py-1.5 text-[0.7rem] font-bold text-white">
            <span className="mr-1.5 inline-block h-2 w-2 animate-pulse rounded-full bg-red-500 align-middle" />
            Grabando · {Math.max(1, Math.ceil(8 - rec * 8))} s
          </div>
        )}
      </div>

      <div className="mt-5 w-full space-y-2.5" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
        <button disabled={!png} onClick={() => go(png)}
          className="press btn-glow flex w-full items-center justify-center gap-2 rounded-full bg-gold-fill py-3.5 text-sm font-black uppercase tracking-wide text-ink disabled:opacity-60">
          <Share2 size={17} /> {sharable ? 'Compartir imagen' : 'Guardar imagen'}
        </button>
        {canVideo && (
          video ? (
            <button onClick={() => go(video)}
              className="press flex w-full items-center justify-center gap-2 rounded-full border border-gold/50 bg-gold/15 py-3.5 text-sm font-black uppercase tracking-wide text-gold-pale">
              <Share2 size={17} /> Compartir video
            </button>
          ) : (
            <button disabled={rec != null} onClick={makeVideo}
              className="press flex w-full items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.07] py-3.5 text-sm font-black uppercase tracking-wide text-white/85 disabled:opacity-70">
              <Clapperboard size={17} className="text-gold" /> {rec != null ? 'Grabando tu video…' : 'Crear video animado'}
            </button>
          )
        )}
        <button onClick={() => navigator.clipboard?.writeText(HANDLE).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1800) }).catch(() => {})}
          className="press flex w-full items-center gap-2.5 rounded-2xl border border-gold/25 bg-gold/[0.07] px-3.5 py-2.5 text-left">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gold/15 text-gold"><AtSign size={16} /></span>
          <span className="min-w-0 flex-1 truncate text-[0.76rem] text-white/75">Mencioná a <b className="text-white">{HANDLE}</b> en tu historia</span>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[0.62rem] font-black uppercase ${copied ? 'bg-gold text-ink' : 'bg-white/10 text-white/80'}`}>
            {copied ? <span className="inline-flex items-center gap-1"><Check size={12} /> Copiado</span> : 'Copiar'}
          </span>
        </button>
        <div className="flex items-center justify-center gap-1 pt-1">
          <button onClick={onReplay} className="press inline-flex min-h-[44px] items-center gap-1.5 px-3 text-sm font-bold text-white/60"><RotateCcw size={15} /> Ver de nuevo</button>
          {png && sharable && <button onClick={() => setNote(saveFile(png) === 'saved' ? 'Imagen guardada' : 'No se pudo guardar')} className="press inline-flex min-h-[44px] items-center gap-1.5 px-3 text-sm font-bold text-white/60"><Download size={15} /> Guardar</button>}
          <button onClick={onClose} className="press inline-flex min-h-[44px] items-center px-3 text-sm font-bold text-white/60">Cerrar</button>
        </div>
      </div>
      {note && <div role="status" className="share-toast">{note}</div>}
    </div>
  )
}

