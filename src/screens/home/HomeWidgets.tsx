import { useState } from 'react'
import { Adviento } from '../../components/fiestas/Adviento'
import { ArrowRight, ChevronDown, Dumbbell, PartyPopper, Quote } from 'lucide-react'
import { ExerciseFigure } from '../../components/AnimatedExercise'
import { StreakFlame } from '../../components/StreakFlame'
import { RollNumber, BlurWords } from '../../components/RollNumber'
import { formatARS } from '../../lib/pagos'
import { recargoCorto, type CuotaResumen } from '../../lib/cuotaResumen'
import type { WeatherBundle } from '../../lib/weather'
import type { NextFeriado } from '../../lib/feriados'
import { Attention, BwNudge, CuotaRing, GoChip, GreetingSky, HeaderActions, RingsLegend, SkyGlyph, StatusRings, TurnoIsland, Words, falta, shortDay, useTapFx, useTapTour, type RingSpec } from './parts'
import { saludo, type HomeData } from './useHome'
import type { HomeNav } from './nav'
import { fiestas, seasonNow } from '../../lib/fiestas'
import { GiftBow } from '../../components/fiestas/Adornos'
import { useFeriado } from '../../lib/useFeriado'
import { Telon } from '../../components/telon/Telon'
import { horaCorta, libresTotal, regresiva, regresivaTexto, tituloDe } from '../../lib/feriadoTurnos'
import { PullNudge } from '../../components/pull/PullNudge'

// Inicio — "Widget stack". A greeting that reads the sky (time of day, rain), the
// member's name as the hero, one useful line about the week, and the watch-face
// rings shrunk to a complication (week · cuota · next turno; tap to read them).
// Below: a Live-Activity island for the turno, then glass widgets by importance.

const MONTH = (d: Date) => d.toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '')

/** One useful sentence under the name: the most relevant thing about today or this week. */
export function lineaDelDia(h: HomeData, week: number): string | null {
  if (h.birthday) return 'Hoy es tu día. La sala te festeja.'
  if (h.trainedToday) return 'Hoy ya entrenaste. Ahora, a recuperar.'
  const fx = fiestas()
  if (fx) {
    if (fx.day === 8) return 'Feriado y día de armar el arbolito.'
    if (fx.phase === 'nochebuena') return 'Nochebuena: entrená temprano y llegá liviano a la mesa.'
    if (fx.phase === 'navidad') return 'Hoy toca descansar con los tuyos.'
    if (fx.day === 31) return 'Último día del año. Gracias por entrenarlo con nosotros.'
    if (fx.phase === 'reyes' && seasonNow().getDate() === 6) return 'Día de Reyes: hoy se desarma el arbolito.'
  }
  if (h.fer?.daysLeft === 0) return `Hoy es feriado: ${h.fer.name}.`
  if (h.fer?.daysLeft === 1) return `Mañana es feriado (${h.fer.name}).`
  if (h.style === 'weekly' && h.totalWeeks > 1 && week >= h.totalWeeks) return 'Última semana del ciclo. A cerrarlo bien.'
  if (h.totalDays > 1) {
    const falta = h.totalDays - h.daysTrainedThisWeek
    if (falta <= 0) return 'Semana completa. Bien hecho.'
    if (falta === h.totalDays) return `Arranca la semana: ${h.totalDays} entrenamientos por delante.`
    return falta === 1 ? 'Te falta 1 entrenamiento esta semana.' : `Te faltan ${falta} entrenamientos esta semana.`
  }
  return null
}

function rings(h: HomeData, nav: HomeNav): RingSpec[] {
  const c = h.cuota
  const out: RingSpec[] = [{
    key: 'semana', color: 'rgb(var(--gold-rgb))', label: 'Entrenamientos de la semana',
    v: h.totalDays ? h.daysTrainedThisWeek / h.totalDays : 0, value: `${h.daysTrainedThisWeek} de ${h.totalDays}`,
  }]
  if (c) out.push({
    key: 'cuota', color: 'rgb(var(--gold-pale-rgb))', label: `Cuota de ${c.mes}`,
    v: c.tono === 'ok' ? 1 : c.tono === 'neutro' ? 0 : c.tono === 'vencida' ? 1 : Math.min(1, (c.hoy - 1) / Math.max(1, c.limite - 1)),
    value: c.tono === 'ok' ? 'Pagada' : c.tono === 'neutro' ? `La paga ${c.titular}` : c.tono === 'hoy' ? 'Vence hoy' : c.tono === 'vencida' ? `${c.numero} d de atraso` : `${c.titular}`,
    sub: c.tono === 'calma' || c.tono === 'pronto' ? `· vence el ${c.limite}` : undefined,
    onClick: c.puedePagar ? nav.onPagar : nav.onGoCuenta,
  })
  if (h.prox) {
    const p = h.prox
    out.push({
      key: 'turno', color: 'rgb(var(--fg-rgb) / 0.85)', label: p.recupero ? 'Recupero' : 'Próximo turno',
      v: p.enMin < 1440 ? Math.max(0.03, 1 - Math.max(0, p.enMin) / 1440) : 0,
      value: p.hora, sub: p.enMin < 1440 ? `· ${p.enMin <= 0 ? 'ahora' : `en ${falta(p.enMin)}`}` : undefined,
      onClick: nav.onGoCuenta,
    })
  }
  return out
}

/** The greeting, dressed for the big nights of the season. */
function saludoFiestas(d: Date): string | null {
  const f = fiestas()
  if (!f) return null
  const n = seasonNow(), evening = d.getHours() >= 18
  if (f.phase === 'nochebuena' && evening) return 'Feliz Nochebuena'
  if (f.phase === 'navidad') return 'Feliz Navidad'
  if (f.day === 31 && evening) return 'Feliz fin de año'
  if (f.phase === 'fin' && n.getMonth() === 0) return 'Feliz año nuevo'
  if (f.phase === 'reyes' && n.getDate() === 6) return 'Feliz Día de Reyes'
  return null
}

export function HomeWidgets({ h, nav }: { h: HomeData; nav: HomeNav }) {
  const season = fiestas()
  const s = saludoFiestas(h.ahora) ?? saludo(h.ahora)
  const [ringsOpen, setRingsOpen] = useState(false)
  const tour = useTapTour()
  useTapFx()
  const rs = rings(h, nav)
  // a birthday greets first; any other day the session does, so Entrenar is on screen
  // without scrolling (the Christmas calendar is a short row above the news)
  const festejo = h.birthday
  const inscripcion = !!useFeriado({ tick: 5000 }).estado?.evento
  const linea = lineaDelDia(h, nav.week)
  const nm = h.first ?? 'FORCE'
  const title = h.bigOne ?? h.day?.label.replace('DÍA', 'Día') ?? ''
  const hasWeather = !!h.weather && h.weather.days.length > 0
  return (
    <div className={`px-4 pt-[calc(var(--safe-top)+0.75rem)] pb-24 stagger ${tour ? 'go-tour' : ''}`}>
      <header className="cq">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0" aria-hidden>
            <GreetingSky hour={h.ahora.getHours()} code={h.weather?.now.code} size={30} className="text-gold shrink-0 sky-rise" />
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
              <span className="text-white/85 font-black uppercase tracking-micro hdr-hi">{h.first ? s : 'Bienvenido'}</span>
              <span className="text-white/45 text-[min(0.72rem,4.2cqi)] font-bold uppercase tracking-micro whitespace-nowrap">{MONTH(h.ahora)}</span>
            </div>
          </div>
          <HeaderActions h={h} onProfile={nav.onProfile} className="shrink-0" />
        </div>
        <div className="hdr-grid mt-3">
          <div className="hdr-name cq min-w-0">
            <h1 className="heading name-fit" style={{ ['--nc' as string]: Math.max(3, nm.length) }}
              aria-label={h.first ? `${s}, ${h.first}` : 'Bienvenido a FORCE'}>
              <Words text={nm} start={1} className="name-leaf" />
            </h1>
          </div>
          {linea && <p className="hdr-line text-white/70 text-[0.92rem] font-medium leading-snug"><BlurWords text={linea} delay={620} /></p>}
          <div className={`hdr-rings flex flex-col items-center gap-1 ${ringsOpen ? 'rings-open' : ''}`}>
            <StatusRings rings={rs} size={92} open={ringsOpen} onClick={() => setRingsOpen((o) => !o)} bauble={!!season} />
            <span className="rings-hint inline-flex items-center gap-0.5 text-gold/85 text-[0.62rem] font-black uppercase tracking-micro" aria-hidden>tu día <ChevronDown size={11} strokeWidth={3} className="rings-caret" /></span>
          </div>
        </div>
        <RingsLegend rings={rs} open={ringsOpen} />
        {h.prox && <TurnoIsland prox={h.prox} ahora={h.ahora} onClick={nav.onGoCuenta} className="mt-4" />}
      </header>

      <div className={season ? 'mt-3.5' : 'mt-5'}>
        <Adviento />
        <Telon cuota={h.cuota} periodo={h.cuenta.pago?.periodo} cumple={h.birthday} onPagar={nav.onPagar} held={nav.covered} quieto={nav.quieto} />
        {festejo && <Attention h={h} onGoRecords={nav.onGoRecords} />}
      </div>

      {h.day && (
        <button onClick={nav.onTrain} className={`widget widget-hero cq tap press w-full text-left mb-3 block ${season ? 'hero-snug px-5 py-4' : 'p-5'}`}>
          {/* Christmas: today's session, wrapped like a present */}
          {season && <GiftBow />}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="wk">Hoy te toca</span>
            <span className="inline-flex items-center rounded-full border border-gold/40 px-2.5 py-0.5 text-gold text-[0.68rem] font-black uppercase tracking-wide whitespace-nowrap rise" style={{ ['--d' as string]: '520ms' }}>
              {h.day.label.replace('DÍA', 'Día')}{h.style === 'weekly' ? ` · Sem ${nav.week}` : ''}
            </span>
          </div>
          <div className="heading lift-fit text-white mt-3 line-clamp-3" style={{ ['--tw' as string]: longestWord(title) }}>
            <Words text={title} start={5} />
          </div>
          {/* how the coach wants it this week ("Tempo 3″"), part of the lift's name */}
          {h.bigSpec && <div className="heading text-gold text-[1.05rem] leading-tight mt-1 rise" style={{ ['--d' as string]: '620ms' }}>{h.bigSpec}</div>}
          <div className="hero-row mt-3">
            <div className="hero-stats relative z-[1] flex gap-6 pb-1">
              <Stat n={h.work.length} label="ejercicios" delay={650} />
              {h.series > 0 && <Stat n={h.series} label="series" delay={760} />}
            </div>
            {h.bigEx && (
              <div className="lift-stage lift-stage-lit relative">
                <ExerciseFigure name={h.bigEx.name} pattern={h.bigEx.pattern} className="relative h-full w-full" />
              </div>
            )}
          </div>
          <span className="btn-glow relative mt-4 flex items-center justify-center gap-2 rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-[0.95rem] min-h-[3.25rem]">
            <span className="sheen" aria-hidden />
            <Dumbbell size={18} /> Entrenar <ArrowRight size={17} />
          </span>
        </button>
      )}

      {h.day && h.pullNudge && (
        <PullNudge n={h.pullNudge} today={h.day} week={nav.week} turnos={h.pullTurnos} onSumar={nav.onSumar} onHide={h.hideNudge} />
      )}

      {!festejo && <div className="stagger"><Attention h={h} onGoRecords={nav.onGoRecords} /></div>}

      {inscripcion && <InscripcionWidget onOpen={nav.onFeriado} />}

      <div className="home-grid mb-3">
        {h.cuota && <CuotaWidget c={h.cuota} quiet={h.birthday} nav={nav} />}
        {hasWeather && <WeatherWidget w={h.weather!} />}
        <RachaWidget h={h} nav={nav} />
        {!inscripcion && h.fer && <FeriadoWidget f={h.fer} />}
      </div>

      <div className="widget p-4 mb-3">
        <div className="flex items-center gap-1.5 mb-2"><Quote size={14} className="text-gold shrink-0" /><span className="wk wk-wrap" style={{ ['--kd' as string]: '600ms' }}>{h.tip.title}</span></div>
        <p className="text-white/85 text-[0.92rem] font-medium leading-relaxed"><BlurWords text={h.tip.tip} delay={700} step={22} /></p>
      </div>

      <BwNudge h={h} onProfile={nav.onProfile} />
    </div>
  )
}

const longestWord = (t: string) => Math.max(4, ...t.split(/\s+/).map((x) => x.length))

function Stat({ n, label, delay }: { n: number; label: string; delay: number }) {
  return (
    <div className="stat">
      <div className="text-white text-[1.9rem] font-black leading-none"><RollNumber value={n} delay={delay} /></div>
      <div className="stat-l text-white/55 text-[0.7rem] font-extrabold uppercase tracking-micro mt-1.5">{label}</div>
    </div>
  )
}

function CuotaWidget({ c, quiet, nav }: { c: CuotaResumen; quiet: boolean; nav: HomeNav }) {
  const urgente = !quiet && (c.tono === 'hoy' || c.tono === 'vencida')
  const recargo = c.tono !== 'calma' ? recargoCorto(c) : null
  const big = c.tono === 'ok' || c.tono === 'neutro' ? c.titular : c.tono === 'hoy' ? 'Hoy' : c.numero === 1 ? 'día' : 'días'
  const small = c.tono === 'vencida' ? 'de atraso' : c.tono === 'hoy' ? 'último día' : c.tono === 'neutro' ? 'la paga' : c.tono === 'ok' ? c.sub.split(' · ')[0] : `vence el ${c.limite}`
  return (
    <button onClick={c.puedePagar ? nav.onPagar : nav.onGoCuenta}
      className={`widget cq hw tap press ${urgente ? 'widget-warn attn-once' : ''}`}
      aria-label={`Cuota de ${c.mes}: ${c.titular}, ${c.sub}${c.monto ? `, ${c.monto}` : ''}`}>
      <div className="hw-head w-full">
        <span className="wk">Cuota</span>
        <GoChip to="cuenta" i={1} />
      </div>
      <div className="hw-body w-full">
        <div className="split-main">
          <CuotaRing c={c} size="3.25rem" />
          <div className="min-w-0">
            <div className={`font-black text-[1.15rem] leading-tight break-words ${c.tono === 'ok' ? 'text-gold' : 'text-white'}`}>{big}</div>
            <div className="text-white/60 text-[0.72rem] font-semibold leading-snug mt-0.5">{small}</div>
          </div>
        </div>
        <div className="hw-foot">
          {c.montoN != null && <div className="text-white text-[1.3rem] font-black leading-none"><RollNumber value={formatARS(c.montoN)} delay={520} step={45} /></div>}
          {c.tono === 'neutro' && <div className="text-white/75 text-[0.78rem] font-bold">{c.sub}</div>}
          {recargo && <div className={`text-[0.72rem] font-bold leading-snug mt-1.5 [text-wrap:balance] ${urgente ? 'text-gold' : 'text-white/55'}`}>{recargo}</div>}
          {c.tono === 'calma' && <div className="text-white/50 text-[0.72rem] font-semibold mt-1.5">Sin apuro, sin recargo</div>}
          {c.tono === 'ok' && <div className="text-white/50 text-[0.72rem] font-semibold mt-1.5">Al día · gracias</div>}
        </div>
      </div>
    </button>
  )
}

function WeatherWidget({ w }: { w: WeatherBundle }) {
  const days = w.days.slice(1, 4)
  const lo = Math.min(...w.days.map((d) => d.min)), hi = Math.max(...w.days.map((d) => d.max))
  const span = Math.max(1, hi - lo)
  return (
    <div className="widget cq hw" aria-label={`La Plata: ${w.now.tempC} grados, ${w.now.label}`}>
      <div className="hw-head">
        <span className="wk">La Plata</span>
        <SkyGlyph code={w.now.code} size={32} className="text-gold shrink-0 -my-1.5 -mr-1" />
      </div>
      <div className="hw-body">
        <div className="min-w-0">
          <div className="text-white text-[2.6rem] font-black leading-none"><RollNumber value={`${w.now.tempC}°`} delay={420} /></div>
          <div className="text-white/65 text-[0.75rem] font-bold mt-1.5 leading-snug">{w.now.label}</div>
          <div className="text-white/45 text-[0.72rem] font-bold tabular-nums">Máx {w.days[0].max}° · Mín {w.days[0].min}°</div>
        </div>
        <div className="hw-foot hw-foot-fill space-y-1.5">
          {days.map((d, i) => (
            <div key={d.date} className="fc-row text-[0.75rem]">
              <span className="text-white/60 font-bold capitalize">{shortDay(d.date)}</span>
              <span className="relative h-[5px] rounded-full bg-white/10">
                <span className="range-bar absolute inset-y-0 rounded-full bg-gold/85"
                  style={{ left: `${((d.min - lo) / span) * 100}%`, right: `${100 - ((d.max - lo) / span) * 100}%`, animationDelay: `${520 + i * 90}ms` }} />
              </span>
              <span className="text-white font-extrabold tabular-nums text-right">{d.max}°</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function RachaWidget({ h, nav }: { h: HomeData; nav: HomeNav }) {
  const n = h.weeks.length
  // fill the lit pills left → right, quickly, after the number lands
  let lit = 0
  const foot = h.streak === 0
    ? (h.weeks[n - 1] ? 'Esta semana ya suma' : 'Entrená esta semana y arranca')
    : h.streak >= h.best ? 'Tu mejor racha' : `Mejor racha: ${h.best}`
  return (
    <button onClick={nav.onGoRecords} className="widget cq hw tap press"
      aria-label={`Racha: ${h.streak} ${h.streak === 1 ? 'semana seguida' : 'semanas seguidas'}. ${foot}.`}>
      <div className="hw-head w-full">
        <span className="wk">Racha</span>
        <GoChip to="panel" i={2} />
      </div>
      <div className="hw-body w-full">
        <div>
          <div className="flex items-center gap-1.5">
            <StreakFlame streak={h.streak} size={30} />
            <span className="text-white text-[2.6rem] font-black leading-none"><RollNumber value={h.streak} delay={460} /></span>
          </div>
          <div className="text-white/65 text-[0.75rem] font-bold mt-1.5">{h.streak === 1 ? 'semana seguida' : 'semanas seguidas'}</div>
        </div>
        <div className="hw-foot hw-foot-fill">
          <div className="weeks" aria-hidden>
            {h.weeks.map((on, i) => (
              <span key={i} className="wk-pill" data-on={on ? '1' : '0'} data-now={i === n - 1 ? '1' : '0'}
                style={on ? { ['--pd' as string]: `${620 + lit++ * 70}ms` } : undefined} />
            ))}
          </div>
          <div className={`text-[0.72rem] font-bold leading-snug mt-2 [text-wrap:balance] ${h.streak > 0 && h.streak >= h.best ? 'text-gold' : 'text-white/50'}`}>{foot}</div>
        </div>
      </div>
    </button>
  )
}

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function FeriadoWidget({ f }: { f: NextFeriado }) {
  const d = new Date(f.date + 'T00:00:00')
  const cuando = f.daysLeft === 0 ? 'Hoy' : f.daysLeft === 1 ? 'Mañana' : `En ${f.daysLeft} días`
  return (
    <div className="widget cq hw" aria-label={`Feriado ${cuando.toLowerCase()}: ${f.name}`}>
      <div className="hw-head">
        <span className="wk">Feriado</span>
        <PartyPopper size={16} className="text-gold/85 shrink-0" />
      </div>
      <div className="hw-body">
        <div className="split-main fer-main">
          <div className="cal-leaf" aria-hidden>
            <div className="cal-leaf-m">{MES[d.getMonth()]}</div>
            <div className="cal-leaf-d"><RollNumber value={d.getDate()} delay={900} /></div>
          </div>
          <div className="min-w-0">
            <div className="text-gold text-[1.15rem] font-black leading-tight">{cuando}</div>
            <div className="text-white/55 text-[0.72rem] font-bold capitalize">{shortDay(f.date)} {d.getDate()}</div>
          </div>
        </div>
        <div className="hw-foot">
          <div className="text-white/85 text-[0.8rem] font-bold leading-snug line-clamp-2">{f.name}</div>
        </div>
      </div>
    </div>
  )
}

/** The holiday sign-up as a live tile: countdown → seats left → your ticket. Full width. */
function InscripcionWidget({ onOpen }: { onOpen: () => void }) {
  const { estado, ahora, fase } = useFeriado({ tick: 1000 })
  const ev = estado?.evento
  if (!ev || !fase) return null
  const mio = estado?.mio
  const hot = fase === 'abierta' && !mio
  const r = ev.apertura != null ? regresiva(ev.apertura - ahora) : null
  let big: React.ReactNode, sub: string
  if (mio) { big = <>Vas a las {horaCorta(mio.hora)}</>; sub = mio.antes ? `Cambió el horario: antes era a las ${horaCorta(mio.antes)}` : `Lugar ${mio.lugar} de ${ev.cupo} · tocá para ver tu turno` }
  else if (fase === 'antes' && r) { big = <span className="tabular-nums">{r.total < 86400 ? regresivaTexto(r) : `${r.d} días`}</span>; sub = 'para que abra la inscripción. Mirá cómo funciona.' }
  else if (fase === 'abierta') { const l = libresTotal(ev, ahora); big = <>{l} {l === 1 ? 'lugar libre' : 'lugares libres'}</>; sub = 'Inscripción abierta, por orden de llegada.' }
  else if (fase === 'completo') { big = 'Cupos completos'; sub = 'Si alguien libera un lugar, aparece acá.' }
  else if (fase === 'cerramos') { big = 'Ese día no abrimos'; sub = 'Disfrutá el feriado.' }
  else if (fase === 'pronto') { big = 'Inscripción pronto'; sub = `${ev.turnos.length} turnos de ${ev.cupo} lugares.` }
  else return null
  return (
    <button onClick={onOpen} className={`widget ${hot || fase === 'antes' ? 'widget-hero' : ''} tap hw text-left w-full mb-3 fw-tile`}
      aria-label={`Turnos de feriado, ${tituloDe(ev)}`}>
      <div className="hw-head">
        <span className="wk wk-wrap flex items-center gap-2 flex-1">
          {hot && <span className="fer-live shrink-0" aria-hidden />}
          <span className="min-w-0">Turnos de feriado · {tituloDe(ev)}</span>
        </span>
        <span className="shrink-0"><GoChip to="abrir" /></span>
      </div>
      <div className="mt-2 text-white text-[1.45rem] font-black leading-tight">{big}</div>
      <div className="text-white/55 text-[0.78rem] font-semibold mt-0.5">{sub}</div>
      {(hot || fase === 'completo') && (
        <div className="fw-seats" aria-hidden>
          {ev.turnos.map((t) => <span key={t.hora} style={{ ['--f' as string]: Math.min(1, t.ocupados / ev.cupo) } as React.CSSProperties} />)}
        </div>
      )}
    </button>
  )
}
