import { useState } from 'react'
import { ArrowRight, ChevronDown, Dumbbell, PartyPopper, Quote } from 'lucide-react'
import { ExerciseFigure } from '../../components/AnimatedExercise'
import { StreakFlame } from '../../components/StreakFlame'
import { CountUp } from '../../components/NumberTicker'
import { formatARS } from '../../lib/pagos'
import { recargoCorto, type CuotaResumen } from '../../lib/cuotaResumen'
import type { WeatherBundle } from '../../lib/weather'
import { Attention, BwNudge, CuotaRing, GoChip, GreetingSky, HeaderActions, RingsLegend, SkyGlyph, StatusRings, TurnoIsland, Words, falta, shortDay, useTapFx, useTapTour, type RingSpec } from './parts'
import { saludo, type HomeData } from './useHome'
import type { HomeNav } from './nav'

// Inicio — "Widget stack". A greeting that reads the sky (time of day, rain), the
// member's name as the hero, one useful line about the week, and the watch-face
// rings shrunk to a complication (week · cuota · next turno; tap to read them).
// Below: a Live-Activity island for the turno, then glass widgets by importance.

const MONTH = (d: Date) => d.toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '')

/** One useful sentence under the name: the most relevant thing about today or this week. */
export function lineaDelDia(h: HomeData, week: number): string | null {
  if (h.birthday) return 'Hoy es tu día. La sala te festeja.'
  if (h.trainedToday) return 'Hoy ya entrenaste. Ahora, a recuperar.'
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

export function HomeWidgets({ h, nav }: { h: HomeData; nav: HomeNav }) {
  const s = saludo(h.ahora)
  const [ringsOpen, setRingsOpen] = useState(false)
  const tour = useTapTour()
  useTapFx()
  const rs = rings(h, nav)
  const linea = lineaDelDia(h, nav.week)
  const nm = h.first ?? 'FORCE'
  const title = h.bigOne ?? h.day?.label.replace('DÍA', 'Día') ?? ''
  const nameSize = nm.length <= 5 ? 'text-[3.6rem]' : nm.length <= 7 ? 'text-[2.9rem]' : 'text-[2.3rem]'
  return (
    <div className={`px-4 pt-[calc(var(--safe-top)+0.75rem)] pb-24 stagger ${tour ? 'go-tour' : ''}`}>
      <header>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0" aria-hidden>
            <GreetingSky hour={h.ahora.getHours()} code={h.weather?.now.code} size={30} className="text-gold shrink-0 sky-rise" />
            <span className="text-white/80 text-[0.72rem] font-black uppercase tracking-micro whitespace-nowrap">{h.first ? s : 'Bienvenido'}</span>
            <span className="text-white/25">·</span>
            <span className="text-white/45 text-[0.68rem] font-bold uppercase tracking-micro whitespace-nowrap">{MONTH(h.ahora)}</span>
          </div>
          <HeaderActions h={h} onProfile={nav.onProfile} />
        </div>
        <div className="flex items-center gap-3 mt-3">
          <div className="min-w-0 flex-1">
            <h1 className={`heading ${nameSize} leading-[0.9] break-words`} aria-label={h.first ? `${s}, ${h.first}` : 'Bienvenido a FORCE'}>
              <Words text={nm} start={1} className="name-leaf" />
            </h1>
            {linea && <p className="text-white/65 text-[0.85rem] leading-snug mt-2.5 rise" style={{ ['--d' as string]: '650ms' }}>{linea}</p>}
          </div>
          <div className={`flex flex-col items-center gap-1 shrink-0 ${ringsOpen ? 'rings-open' : ''}`}>
            <StatusRings rings={rs} size={92} open={ringsOpen} onClick={() => setRingsOpen((o) => !o)} />
            <span className="rings-hint inline-flex items-center gap-0.5 text-gold/80 text-[0.58rem] font-black uppercase tracking-micro" aria-hidden>tu día <ChevronDown size={11} strokeWidth={3} className="rings-caret" /></span>
          </div>
        </div>
        <RingsLegend rings={rs} open={ringsOpen} />
        {h.prox && <TurnoIsland prox={h.prox} ahora={h.ahora} onClick={nav.onGoCuenta} className="mt-4" />}
      </header>

      <div className="mt-5"><Attention h={h} onGoRecords={nav.onGoRecords} /></div>

      {h.day && (
        <button onClick={nav.onTrain} className="widget widget-hero tap press w-full text-left p-5 mb-3 block">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="kicker">Hoy te toca</span>
            <span className="inline-flex items-center rounded-full border border-gold/35 px-2 py-0.5 text-gold text-[0.62rem] font-black uppercase tracking-wide whitespace-nowrap">
              {h.day.label.replace('DÍA', 'Día')}{h.style === 'weekly' ? ` · Sem ${nav.week}` : ''}
            </span>
          </div>
          <div className={`heading ${titleSize(title)} text-white leading-[0.95] mt-3 line-clamp-3`}>{title}</div>
          <div className="relative flex items-end min-h-[100px] -mt-2">
            <div className="relative z-[1] flex gap-5 pb-1">
              <Stat n={h.work.length} label="ejercicios" />
              {h.series > 0 && <Stat n={h.series} label="series" />}
            </div>
            {h.bigEx && (
              <div className="lift-stage absolute right-[-8px] bottom-[-6px] h-[132px] w-[124px]">
                <ExerciseFigure name={h.bigEx.name} pattern={h.bigEx.pattern} className="relative h-full w-full" />
              </div>
            )}
          </div>
          <span className="btn-glow mt-4 flex items-center justify-center gap-2 rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-sm min-h-[50px]">
            <Dumbbell size={17} /> Entrenar <ArrowRight size={16} />
          </span>
        </button>
      )}

      <div className="grid grid-cols-2 gap-3 mb-3">
        {h.cuota ? <CuotaWidget c={h.cuota} quiet={h.birthday} nav={nav} /> : <RachaWidget h={h} nav={nav} tall />}
        {h.weather && h.weather.days.length > 0 ? <WeatherWidget w={h.weather} /> : <FeriadoWidget h={h} tall />}
      </div>

      <div className="grid grid-cols-2 gap-3 mb-3">
        {h.cuota && <RachaWidget h={h} nav={nav} />}
        {h.weather && h.weather.days.length > 0 && <FeriadoWidget h={h} />}
      </div>

      <div className="widget p-4 mb-3">
        <div className="kicker flex items-center gap-1.5 mb-2"><Quote size={13} className="text-gold" /> {h.tip.title}</div>
        <p className="text-white/85 text-sm leading-relaxed">{h.tip.tip}</p>
      </div>

      <BwNudge h={h} onProfile={nav.onProfile} />
    </div>
  )
}

/** Lift names run from "Press" to "Sentadillas Low Bar": size by the longest word so none breaks mid-word. */
function titleSize(t: string) {
  const w = Math.max(...t.split(/\s+/).map((x) => x.length))
  return w <= 9 ? 'text-[2.15rem]' : w <= 12 ? 'text-[1.8rem]' : 'text-[1.45rem]'
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div>
      <div className="text-white text-[1.7rem] font-black leading-none tabular-nums"><CountUp to={n} duration={700} delay={400} /></div>
      <div className="text-white/45 text-[0.62rem] font-bold uppercase tracking-micro mt-1">{label}</div>
    </div>
  )
}

function CuotaWidget({ c, quiet, nav }: { c: CuotaResumen; quiet: boolean; nav: HomeNav }) {
  const urgente = !quiet && (c.tono === 'hoy' || c.tono === 'vencida')
  const recargo = c.tono !== 'calma' ? recargoCorto(c) : null
  return (
    <button onClick={c.puedePagar ? nav.onPagar : nav.onGoCuenta}
      className={`widget tap press text-left p-4 flex flex-col min-h-[184px] ${urgente ? 'widget-warn attn-once' : ''}`}
      aria-label={`Cuota de ${c.mes}: ${c.titular}, ${c.sub}${c.monto ? `, ${c.monto}` : ''}`}>
      <div className="w-full flex items-center justify-between -mr-1.5 -mt-1">
        <div className="kicker">Cuota</div>
        <GoChip to="cuenta" i={1} />
      </div>
      <div className="flex items-center gap-2.5 mt-2">
        <CuotaRing c={c} size={60} />
        <div className="min-w-0">
          <div className={`font-black text-[1.05rem] leading-tight ${c.tono === 'ok' ? 'text-gold' : 'text-white'}`}>
            {c.tono === 'ok' || c.tono === 'neutro' ? c.titular : c.tono === 'hoy' ? 'Hoy' : c.numero === 1 ? 'día' : 'días'}
          </div>
          <div className="text-white/50 text-[0.68rem] leading-snug mt-0.5">
            {c.tono === 'vencida' ? 'de atraso' : c.tono === 'hoy' ? 'último día' : c.tono === 'neutro' ? 'la paga' : c.tono === 'ok' ? c.sub.split(' · ')[0] : `vence el ${c.limite}`}
          </div>
        </div>
      </div>
      <div className="mt-auto pt-3">
        {c.montoN != null && <div className="text-white text-lg font-black tabular-nums leading-none">{formatARS(c.montoN)}</div>}
        {c.tono === 'neutro' && <div className="text-white/70 text-xs font-bold">{c.sub}</div>}
        {recargo && <div className={`text-[0.68rem] font-bold mt-1 ${urgente ? 'text-gold' : 'text-white/45'}`}>{recargo}</div>}
        {c.tono === 'calma' && <div className="text-white/40 text-[0.68rem] mt-1">Sin apuro, sin recargo</div>}
        {c.tono === 'ok' && <div className="text-white/40 text-[0.68rem] mt-1">Al día · gracias</div>}
      </div>
    </button>
  )
}

function WeatherWidget({ w }: { w: WeatherBundle }) {
  const days = w.days.slice(1, 4)
  const lo = Math.min(...w.days.map((d) => d.min)), hi = Math.max(...w.days.map((d) => d.max))
  const span = Math.max(1, hi - lo)
  return (
    <div className="widget p-4 flex flex-col min-h-[184px]" aria-label={`La Plata: ${w.now.tempC} grados, ${w.now.label}`}>
      <div className="flex items-start justify-between">
        <div className="kicker">La Plata</div>
        <SkyGlyph code={w.now.code} size={34} className="text-gold -mt-1.5 -mr-1" />
      </div>
      <div className="text-white text-[2.4rem] font-black leading-none mt-1 tabular-nums"><CountUp to={w.now.tempC} duration={900} delay={250} />°</div>
      <div className="text-white/60 text-[0.7rem] font-semibold truncate">{w.now.label} · {w.days[0].max}°/{w.days[0].min}°</div>
      <div className="mt-auto pt-2 space-y-1">
        {days.map((d, i) => (
          <div key={d.date} className="flex items-center gap-2 text-[0.65rem]">
            <span className="w-6 text-white/50 font-bold capitalize">{shortDay(d.date)}</span>
            <span className="relative flex-1 h-[4px] rounded-full bg-white/10">
              <span className="range-bar absolute inset-y-0 rounded-full bg-gold/80"
                style={{ left: `${((d.min - lo) / span) * 100}%`, right: `${100 - ((d.max - lo) / span) * 100}%`, animationDelay: `${400 + i * 90}ms` }} />
            </span>
            <span className="w-6 text-right text-white font-bold tabular-nums">{d.max}°</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function RachaWidget({ h, nav, tall }: { h: HomeData; nav: HomeNav; tall?: boolean }) {
  return (
    <button onClick={nav.onGoRecords} className={`widget tap press text-left p-4 flex flex-col ${tall ? 'min-h-[184px]' : 'min-h-[128px]'}`}>
      <div className="w-full flex items-center justify-between">
        <div className="kicker">Racha</div>
        <span className="-mr-1.5 -mt-1"><GoChip to="panel" i={2} /></span>
      </div>
      <div className="mt-auto flex items-end gap-2">
        <StreakFlame streak={h.streak} size={28} />
        <div className="text-white text-[2.2rem] font-black leading-none tabular-nums"><CountUp to={h.streak} duration={700} delay={300} /></div>
        <div className="text-white/50 text-[0.68rem] font-bold leading-tight pb-0.5">semanas<br />seguidas</div>
      </div>
      <div className="text-white/40 text-[0.68rem] mt-1.5">Mejor racha: <b className="text-white/70">{h.best}</b></div>
    </button>
  )
}

function FeriadoWidget({ h, tall }: { h: HomeData; tall?: boolean }) {
  const f = h.fer
  if (!f) return <div className={`widget ${tall ? 'min-h-[184px]' : 'min-h-[128px]'}`} aria-hidden />
  return (
    <div className={`widget p-4 flex flex-col ${tall ? 'min-h-[184px]' : 'min-h-[128px]'}`}>
      <div className="flex items-center justify-between">
        <div className="kicker">Feriado</div>
        <PartyPopper size={15} className="text-gold/80" />
      </div>
      <div className="mt-auto">
        <div className="text-gold text-[2.2rem] font-black leading-none tabular-nums">
          {f.daysLeft === 0 ? 'Hoy' : <><CountUp to={f.daysLeft} duration={700} delay={350} /><span className="text-white/50 text-sm font-bold ml-1">{f.daysLeft === 1 ? 'día' : 'días'}</span></>}
        </div>
        <div className="text-white/75 text-[0.72rem] font-semibold leading-snug mt-1 line-clamp-2">{f.name}</div>
      </div>
    </div>
  )
}
