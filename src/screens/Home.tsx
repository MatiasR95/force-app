import { Fragment, useEffect, useMemo, useState } from 'react'
import type { Routine } from '../lib/types'
import emblem from '../assets/logo/emblem_gold_t.png'
import { ArgentinaFlag } from '../components/ArgentinaFlag'
import { EventThemeBanner } from '../components/EventThemeBanner'
import { NewsBanner } from '../components/NewsBanner'
import { FoilTilt } from '../components/FoilTilt'
import { StreakFlame } from '../components/StreakFlame'
import { getRivalPending, clearRivalPending } from '../lib/rivalWatch'
import { Profile } from '../components/Profile'
import { getWeather, type WeatherBundle } from '../lib/weather'
import { nextFeriado } from '../lib/feriados'
import { coachTip } from '../lib/coachTips'
import { currentStreakWeeks, weekStartOf, daysTrainedInWeek } from '../lib/metrics'
import {
  getClientName, getCheckins, getMaxStreak, localDate,
  isBirthdayToday, bodyweightAgeDays, getBodyweight, getSessions, getBirthday, getToken,
} from '../lib/store'
import { fetchBirthdays, cachedBirthdays, type BirthdayEntry } from '../lib/api'
import { PagoCard, PagoLinea } from '../components/PagoCard'
import { visibilidadEnInicio } from '../lib/pagos'
import { useCuenta } from '../lib/useCuenta'
import { proximoTurno, cuandoTurno } from '../lib/cuenta'
import { WeatherIcon } from '../components/WeatherIcon'
import { topAlert, type AlertKind } from '../lib/homeAlerts'
import { sameClient } from '../lib/records'
import { WeekRing } from '../components/WeekRing'
import { recapMonth, dismissRecap, RecapStory } from '../components/MonthlyRecap'
import { Dumbbell, Flame, CalendarDays, Quote, UserCog, Cake, Scale, ChevronRight, RefreshCw, X, Disc3, Check, PartyPopper } from 'lucide-react'

const TODAY_LONG = () =>
  new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })

const WD = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const shortDay = (iso: string) => WD[new Date(iso + 'T00:00:00').getDay()]

// time-aware greeting — the app says hello like the coach at the door would
export const saludo = () => {
  const h = new Date().getHours()
  return h < 12 ? 'Buen día' : h < 19 ? 'Buenas tardes' : 'Buenas noches'
}

export function Home({ routine, week, suggestedDay, onTrain, onGoRecords, onGoCuenta, onPagar, onRefresh }: {
  routine: Routine
  week: number
  suggestedDay: number
  onTrain: (dayIdx: number, week: number) => void
  onGoRecords: () => void
  onGoCuenta?: () => void
  /** Mi cuenta with the pass already turned to "cómo pagar" */
  onPagar?: () => void
  onRefresh?: () => Promise<unknown>
}) {
  const [weather, setWeather] = useState<WeatherBundle | null>(null)
  const [profile, setProfile] = useState(false)
  const [recap, setRecap] = useState(() => recapMonth())
  const [recapOpen, setRecapOpen] = useState(false)
  const [refresh, setRefresh] = useState<'idle' | 'busy' | 'ok'>('idle')
  const [rivals, setRivals] = useState(() => getRivalPending())
  // cuota + turnos: one shared read (also feeds Cuenta and Perfil). In demo, the
  // sample states are switched from the Cuenta tab.
  const cuenta = useCuenta()
  const prox = proximoTurno(cuenta.turnos)
  const name = getClientName()
  const day = routine.days[suggestedDay]
  const bigOne = day?.blocks.find((b) => b.tag === 'big')?.exercises[0]?.name
  const tip = useMemo(() => coachTip(bigOne), [bigOne])
  const fer = nextFeriado(localDate())
  const streak = currentStreakWeeks(getCheckins())
  const best = Math.max(getMaxStreak(), streak)
  const bwAge = bodyweightAgeDays()
  const needBw = getBodyweight() == null || (bwAge != null && bwAge >= 30)
  // Weekly progress ring: how many of THIS plan's days were trained in the current
  // calendar week (Mon–Sun, same week boundary as the streak). We match each plan
  // day to a session by id OR label — so a coach re-saving the sheet (which can
  // regenerate day ids) doesn't drop a day the member really trained, and stale
  // sessions from an old layout can't inflate the count past the real total.
  const daysTrainedThisWeek = daysTrainedInWeek(routine.days, getSessions(), weekStartOf(localDate()))
  const totalDays = routine.days.length

  // Cuánto lugar merece la cuota hoy. "Al día" no aparece acá (está en Perfil) y
  // los primeros días del mes tampoco: ver `visibilidadEnInicio`.
  const pago = cuenta.pago
  // Los datos de transferencia vienen del backend (tab `pagos_config`). Los de demo
  // son inventados a propósito: el repo es público y un CVU ahí se raspa solo.
  const pagoConfig = cuenta.config
  const pagoVis = pago ? visibilidadEnInicio(pago.estado, new Date(), pago.grupo, pago.activo) : 'oculta'

  // UN solo bloque de atención. El resto espera al día siguiente sin perderse:
  // el recap sigue ofrecido hasta que lo descarta, el récord robado queda pendiente
  // y la cuota no se paga sola. Ver `src/lib/homeAlerts.ts`.
  const alerta = topAlert([
    isBirthdayToday() && 'cumple',
    pagoVis === 'tarjeta' && 'cuota',
    rivals.length > 0 && 'rival',
    recap && 'recap',
  ].filter(Boolean) as AlertKind[])

  useEffect(() => { getWeather().then(setWeather) }, [])

  // The gym's cumpleaños board. Paints from the last known list instantly, then
  // refreshes — and the same call upserts the member's own date, so saving it in
  // Perfil is all anyone has to do to appear here.
  const [bdays, setBdays] = useState<BirthdayEntry[]>(() => cachedBirthdays() ?? [])
  useEffect(() => {
    const mmdd = getBirthday()
    const mine = mmdd && name ? { client: name, mmdd } : null
    fetchBirthdays(getToken(), mine).then(setBdays).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const todayMd = localDate().slice(5)
  const otherBdays = bdays.filter((b) => b.mmdd === todayMd && !sameClient(b.client, name ?? ''))

  // Re-read the coach's sheet without throwing the app away. The old handler was
  // `location.reload()` — a cold start that lost scroll, in-flight state and the
  // service-worker warm cache. Now it refetches in place and confirms with a tick.
  const doRefresh = () => {
    if (refresh === 'busy') return
    setRefresh('busy')
    try { navigator.vibrate?.(8) } catch { /* no-op */ }
    Promise.allSettled([
      onRefresh ? onRefresh() : Promise.resolve(),
      getWeather().then(setWeather),
      new Promise((r) => window.setTimeout(r, 650)),
    ]).then(() => {
      setRefresh('ok')
      window.setTimeout(() => setRefresh('idle'), 1400)
    })
  }

  return (
    <div className="px-4 pt-[calc(var(--safe-top)+1rem)] pb-24 stagger">
      {/* hero — tilt-reactive gold foil: the sheen tracks the phone's tilt */}
      <FoilTilt className="hero-card rounded-card p-5 mb-4">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2.5">
            <img src={emblem} alt="FORCE" className="h-11 w-11 object-contain" />
            <ArgentinaFlag h={24} />
          </div>
          {/* 44px touch targets (were 36) — the WCAG floor, and these two sit right
              under the thumb at the top of the most-visited screen */}
          <div className="flex items-center gap-1.5">
            <button onClick={doRefresh} aria-label="Actualizar mi rutina" aria-busy={refresh === 'busy'}
              className={`h-11 w-11 grid place-items-center rounded-full border text-white/70 transition active:scale-90
                ${refresh === 'ok' ? 'bg-gold/20 border-gold/50 text-gold' : 'bg-white/8 border-white/10'}`}>
              {refresh === 'ok'
                ? <Check size={18} className="animate-[pop_.35s_ease]" />
                : <RefreshCw size={18} className={refresh === 'busy' ? 'animate-spin' : ''} />}
            </button>
            <button onClick={() => setProfile(true)} aria-label="Perfil"
              className="h-11 w-11 grid place-items-center rounded-full bg-white/8 border border-white/10 text-white/70 active:scale-90">
              <UserCog size={18} />
            </button>
          </div>
        </div>
        <h1 className="heading text-3xl text-white mt-4 glow-text" aria-label={name ? `${saludo()}, ${name.split(' ')[0]}` : 'Bienvenido a FORCE'}>
          <Words text={name ? `${saludo()},` : 'Bienvenido a'} />{' '}
          <Words text={name ? name.split(' ')[0] : 'FORCE'} start={name ? saludo().split(' ').length : 2} className="text-gold" />
        </h1>
        <div className="text-white/45 text-sm mt-1 first-letter:uppercase rise" style={{ ['--d' as string]: '380ms' }}>{TODAY_LONG()}</div>
        {prox && (
          <button onClick={onGoCuenta}
            className="press rise mt-3 -ml-1 inline-flex items-center gap-2 min-h-[36px] pl-2 pr-2.5 rounded-full bg-white/[0.05] border border-white/10 text-left"
            style={{ ['--d' as string]: '480ms' }}>
            {cuandoTurno(prox).dia === 'hoy' ? <span className="live-dot" aria-hidden /> : <span className="h-2 w-2 rounded-full bg-gold/70" aria-hidden />}
            <span className="text-white/75 text-[0.78rem] font-semibold tabular-nums">
              {prox.recupero ? 'Recuperás ' : 'Tu turno '}<span className="text-white font-bold">{cuandoTurno(prox).dia} {prox.hora}</span>
              {cuandoTurno(prox).resto && <span className="text-white/50"> · {cuandoTurno(prox).resto}</span>}
            </span>
            <ChevronRight size={14} className="text-white/40 shrink-0" />
          </button>
        )}
      </FoilTilt>

      {/* event-aware banner (patrias, Navidad, fin de año, Malvinas) — date-driven */}
      <EventThemeBanner />

      {/* gym announcements (holiday hours / closures) — staff-managed */}
      <NewsBanner />

      {/* estado de cuota — solo lectura de la planilla de pagos (docs/PLAN-PAGOS.md).
          Tarjeta entera solo si ganó el slot de atención; la línea fina de los días
          5 a 9 va abajo, con el recordatorio de peso. */}
      {pago && alerta === 'cuota' && <PagoCard pago={pago} config={pagoConfig} onVer={onPagar} />}

      {/* last month's recap, offered once when the month turns */}
      {alerta === 'recap' && recap && (
        <div className="rounded-card border border-gold/40 bg-gold/[0.10] p-3.5 mb-4 flex items-center gap-3">
          <Disc3 size={22} className="text-gold shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="font-bold text-white text-sm">Tu <span className="capitalize">{recap.label}</span> en FORCE está listo</div>
            <p className="text-white/70 text-xs mt-0.5">{recap.sessions} entrenamiento{recap.sessions === 1 ? '' : 's'} que valen la pena revivir.</p>
          </div>
          <button onClick={() => setRecapOpen(true)}
            className="shrink-0 rounded-full bg-gold-fill text-ink text-xs font-black uppercase px-3.5 py-2 active:scale-95">Verlo</button>
          <button onClick={() => { dismissRecap(recap.ym); setRecap(null) }} aria-label="Cerrar" className="text-white/40 shrink-0"><X size={16} /></button>
        </div>
      )}
      {recapOpen && recap && (
        <RecapStory data={recap} onClose={() => { setRecapOpen(false); setRecap(null) }} />
      )}

      {/* someone in your category took a record → go for the revancha */}
      {alerta === 'rival' && rivals.length > 0 && (
        <div className="rounded-card border border-gold/40 bg-gold/[0.10] p-3.5 mb-4 flex items-start gap-3">
          <Flame size={20} className="text-gold shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="font-bold text-white text-sm">¡Te pasaron un récord!</div>
            <p className="text-white/75 text-xs mt-0.5 leading-snug">{rivals[rivals.length - 1].text} Entrená inteligente y seguí al coach — la revancha se gana con constancia.</p>
            <button onClick={onGoRecords} className="mt-2 text-gold text-xs font-black uppercase tracking-wide">Ver récords →</button>
          </div>
          <button onClick={() => { clearRivalPending(); setRivals([]) }} aria-label="Cerrar" className="text-white/40 shrink-0"><X size={16} /></button>
        </div>
      )}

      {/* birthday board — yours first, then whoever else in the room is turning
          a year older today. Profile has always promised "el tablero de cumpleaños
          del día"; the board is real now (a `cumples` tab keyed by access token). */}
      {alerta === 'cumple' && (
        <div className="rounded-card border border-gold/40 bg-gold/[0.10] p-4 mb-4 flex items-center gap-3">
          <Cake size={22} className="text-gold shrink-0" />
          <p className="text-white/90 text-sm">¡Feliz cumpleaños{name ? `, ${name.split(' ')[0]}` : ''}! Hoy entrenás con todo. La sala te festeja.</p>
        </div>
      )}
      {otherBdays.length > 0 && (
        <div className="card p-4 mb-4 flex items-center gap-3">
          <Cake size={20} className="text-gold shrink-0" />
          <div className="min-w-0">
            <div className="kicker mb-0.5">Hoy cumple{otherBdays.length > 1 ? 'n' : ''} años</div>
            <p className="text-white font-bold text-sm leading-snug">
              {otherBdays.map((b) => b.client.split(' ')[0]).join(', ')}
            </p>
            <p className="text-white/50 text-xs mt-0.5">Si {otherBdays.length > 1 ? 'los cruzás' : 'lo cruzás'} en la sala, saludá.</p>
          </div>
        </div>
      )}

      {/* today's session CTA */}
      {day && (
        <button onClick={() => onTrain(suggestedDay, week)}
          className="beam hero-card rounded-card p-4 mb-4 w-full text-left active:scale-[0.99] block">
          <div className="flex items-center justify-between">
            <div className="kicker flex items-center gap-1.5"><Flame size={13} className="text-gold" /> Hoy te toca</div>
            {/* this week at a glance: días entrenados / total */}
            {totalDays > 1 && (
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[0.55rem] uppercase tracking-micro text-white/45 font-bold">Tu semana</span>
                <WeekRing done={daysTrainedThisWeek} total={totalDays} size={38} />
              </div>
            )}
          </div>
          <div className="flex items-center justify-between mt-1">
            <div className="min-w-0">
              <div className="heading text-2xl text-white">{day.label.replace('DÍA', 'Día')}{routine.style === 'weekly' && <span className="text-gold text-base"> · Sem {week}</span>}</div>
              {bigOne && <div className="text-gold/90 font-bold text-sm mt-0.5 truncate">{bigOne}</div>}
            </div>
            <span className="btn-glow shrink-0 inline-flex items-center gap-1.5 rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-sm px-4 py-2.5 ml-3">
              <Dumbbell size={16} /> Entrenar
            </span>
          </div>
        </button>
      )}

      {/* weather: detailed today + next-days strip */}
      {weather && weather.days.length > 0 && (
        <div className="card p-4 mb-4">
          <div className="kicker flex items-center gap-1.5 mb-3"><CalendarDays size={13} className="text-gold" /> La Plata · pronóstico</div>

          {/* today, in detail */}
          <div className="flex items-center gap-3 pb-3 mb-3 border-b border-white/10">
            <WeatherIcon code={weather.now.code} size={40} className="text-gold shrink-0" />
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5">
                <span className="text-white text-3xl font-black tabular-nums leading-none">{weather.now.tempC}°</span>
                <span className="text-white/85 text-sm font-bold truncate">{weather.now.label}</span>
              </div>
              <div className="text-white/45 text-xs mt-1">
                Sensación {weather.now.feelsC}°
                <span className="text-white/25"> · </span>
                Máx {weather.days[0].max}° / Mín {weather.days[0].min}°
                {weather.days[0].rainProb >= 20 && <><span className="text-white/25"> · </span>Lluvia {weather.days[0].rainProb}%</>}
              </div>
            </div>
            <div className="ml-auto text-right shrink-0">
              <div className="text-[0.55rem] uppercase tracking-micro text-gold/80 font-bold">Ahora</div>
              <div className="text-white/40 text-[0.6rem] capitalize">{shortDay(weather.days[0].date)}</div>
            </div>
          </div>

          {/* next 3 days */}
          <div className="grid grid-cols-3 gap-2">
            {weather.days.slice(1, 4).map((f) => (
              <div key={f.date} className="text-center">
                <div className="text-[0.6rem] uppercase tracking-micro text-white/45 font-bold capitalize">{shortDay(f.date)}</div>
                <WeatherIcon code={f.code} size={24} className="mx-auto my-1.5 text-white/80" />
                <div className="text-white font-black text-sm tabular-nums">{f.max}°</div>
                <div className="text-white/40 text-xs tabular-nums">{f.min}°</div>
              </div>
            ))}
          </div>

          {/* the next feriado rides inside the same "contexto" card — it's the same
              kind of information (what the calendar looks like around your training),
              and as its own card it made Inicio one more equal-weight block to scroll */}
          {fer && (
            <div className="mt-3 pt-3 border-t border-white/10 flex items-center gap-3">
              <span className="h-9 w-9 shrink-0 grid place-items-center rounded-xl bg-gold/[0.1] border border-gold/25 text-gold"><PartyPopper size={17} /></span>
              <div className="flex-1 min-w-0">
                <div className="text-[0.55rem] uppercase tracking-micro text-white/45 font-bold">Próximo feriado</div>
                <div className="text-white font-bold text-sm leading-snug truncate">{fer.name}</div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-gold text-xl font-black leading-none tabular-nums">{fer.daysLeft === 0 ? '¡Hoy!' : fer.daysLeft}</div>
                {fer.daysLeft > 0 && <div className="text-[0.55rem] uppercase tracking-micro text-white/45 font-bold">{fer.daysLeft === 1 ? 'día' : 'días'}</div>}
              </div>
            </div>
          )}
        </div>
      )}

      {/* coach tip tied to today's Big One */}
      <div className="card p-4 mb-4">
        <div className="kicker flex items-center gap-1.5 mb-2"><Quote size={13} className="text-gold" /> {tip.title}</div>
        <p className="text-white/85 text-sm leading-relaxed">{tip.tip}</p>
      </div>

      {/* no weather (offline / API down) but a feriado to announce: keep it as its
          own card so the information doesn't disappear with the forecast */}
      {fer && !(weather && weather.days.length > 0) && (
        <div className="card p-4 mb-4 flex items-center gap-3">
          <span className="h-10 w-10 shrink-0 grid place-items-center rounded-xl bg-gold/[0.1] border border-gold/25 text-gold"><PartyPopper size={18} /></span>
          <div className="flex-1 min-w-0">
            <div className="kicker mb-0.5">Próximo feriado</div>
            <div className="text-white font-bold text-sm leading-snug">{fer.name}</div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-gold text-2xl font-black leading-none tabular-nums">{fer.daysLeft === 0 ? '¡Hoy!' : fer.daysLeft}</div>
            {fer.daysLeft > 0 && <div className="text-[0.6rem] uppercase tracking-micro text-white/45 font-bold">{fer.daysLeft === 1 ? 'día' : 'días'}</div>}
          </div>
        </div>
      )}

      {/* rachas snapshot → Récords */}
      <button onClick={onGoRecords} className="card p-4 mb-4 w-full text-left active:scale-[0.99] flex items-center gap-4">
        <div className="flex items-center gap-2.5">
          <StreakFlame streak={streak} size={26} />
          <div>
            <div className="text-gold text-3xl font-black leading-none tabular-nums">{streak}</div>
            <div className="text-[0.58rem] uppercase tracking-micro text-white/45 font-bold mt-0.5">semanas seguidas</div>
          </div>
        </div>
        <div className="flex-1 text-right text-white/50 text-xs">
          Mejor racha: <b className="text-white/80">{best}</b>
          <div className="flex items-center justify-end gap-1 text-gold/80 font-bold mt-1">Ver récords <ChevronRight size={14} /></div>
        </div>
      </button>

      {pago && pagoVis === 'linea' && <PagoLinea pago={pago} config={pagoConfig} onVer={onPagar} />}

      {/* bodyweight nudge */}
      {needBw && (
        <button onClick={() => setProfile(true)} className="rounded-card border border-gold/25 bg-white/[0.03] p-3.5 mb-2 w-full text-left flex items-center gap-3 active:scale-[0.99]">
          <Scale size={20} className="text-gold/80 shrink-0" />
          <p className="text-white/75 text-sm flex-1">
            {getBodyweight() == null ? 'Cargá tu peso para clasificar tus récords por categoría.' : 'Pasó un mes: actualizá tu peso para mantener tu categoría al día.'}
          </p>
          <ChevronRight size={16} className="text-white/40 shrink-0" />
        </button>
      )}

      <Profile open={profile} onClose={() => setProfile(false)} routine={routine}
        pago={pago} pagoConfig={pagoConfig} onVerCuenta={onPagar} />
    </div>
  )
}

/** The greeting, word by word: each word rises out of its own mask. */
function Words({ text, start = 0, className = '' }: { text: string; start?: number; className?: string }) {
  return (
    <span className={className} aria-hidden>
      {text.split(' ').map((w, i, all) => (
        <Fragment key={i}>
          <span className="word-rise"><span style={{ ['--w' as string]: start + i }}>{w}</span></span>
          {i < all.length - 1 ? ' ' : ''}
        </Fragment>
      ))}
    </span>
  )
}
