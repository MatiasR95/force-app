import { useEffect, useMemo, useRef, useState } from 'react'
import type { Routine, ExerciseRow } from '../lib/types'
import { DayView } from '../components/DayView'
import { RollNumber } from '../components/RollNumber'
import { ExerciseSheet } from './ExerciseSheet'
import { Words } from './home/parts'
import { fetchHistory } from '../lib/api'
import { planWeek, parseStartDate, liftOfWeek } from '../lib/week'
import { planStartRaw } from '../lib/planStart'
import { getToken, getSessions, getCycleBaseline, getStartWeek, localDate } from '../lib/store'
import { weekFocus, weekRange, fmtRange, fmtDay, fiestasIn, headlineRow } from '../lib/cycle'
import { liftTitle } from '../components/TechniqueChips'
import { fiestas } from '../lib/fiestas'
import { Capsule, WeekStrip, WeekCard, DayBar, type WeekChip } from './plan/Explore'
import { ChevronLeft, ChevronRight, History, Target, CalendarRange, CornerUpLeft, Eye, Lock } from 'lucide-react'
import { useFriccion } from '../lib/useFriccion'
import { expandPulled } from '../lib/pull'
import { PulledReadback } from '../components/pull/PulledReadback'

// PLAN · "Pronóstico del ciclo". The whole routine, any week, any day:
//   1. where you are: Semana 3 de 8 + a capsule of weeks (tap one to go there)
//   2. the week strip: every week names its focus (Volumen, Intensidad, Descarga…)
//   3. "Foco de la semana": the selected week's work on three axes (series, reps,
//      kg per rep of the Big One) against the week before — progress isn't only kilos
//   4. a sticky bar of days, then the selected day in full; swipe or use the pager
//      to walk the plan, and a "Volver a hoy" chip whenever you're not on today.
// Daily-style plans (no per-week columns) keep only the days.

export function Semana({ routine, currentWk, setWeek, initialDay = 0 }: {
  routine: Routine; week: number; currentWk: number; setWeek: (w: number) => void; initialDay?: number
}) {
  const total = Math.max(1, routine.totalWeeks || 1)
  const cycle = routine.style === 'weekly' && total > 1
  const cur = planWeek(routine, currentWk)
  // Escalera de cuota, nivel 3+: las semanas que vienen se destapan al pagar
  const soloEstaSemana = useFriccion().soloEstaSemana
  const nDays = routine.days.length
  const todayIdx = Math.min(Math.max(0, initialDay), Math.max(0, nDays - 1))
  const fx = !!fiestas()

  const [selW, setSelW] = useState(cur)
  const [selD, setSelD] = useState(todayIdx)
  const [dir, setDir] = useState<0 | 1 | -1>(0)
  const [picked, setPicked] = useState<ExerciseRow | null>(null)
  const [history, setHistory] = useState<Array<{ id: string; title: string }>>([])
  useEffect(() => { fetchHistory(getToken()).then(setHistory).catch(() => {}) }, [])
  const stripRef = useRef<HTMLDivElement>(null)
  const dayTopRef = useRef<HTMLDivElement>(null)

  // only THIS cycle's sessions count (sessions survive a new plan for streaks/history)
  const rawSessions = getSessions().slice(getCycleBaseline())
  const sessions = expandPulled(rawSessions)
  const trained = (w: number, i: number) => {
    const d = routine.days[i]
    return !!d && sessions.some((s) => s.week === w && (s.dayId === d.id || (!!s.dayLabel && s.dayLabel === d.label)))
  }
  const doneIn = (w: number) => routine.days.reduce((n, _, i) => n + (trained(w, i) ? 1 : 0), 0)

  // calendar: the cycle turns on the anchor's weekday (or the sheet's start date)
  const phase = useMemo(() => {
    const a = getStartWeek()
    const start = parseStartDate(routine.meta.startDate)
    if (a?.date) {
      const ad = new Date(a.date + 'T12:00:00')
      if (start && start > ad && start.getTime() - ad.getTime() <= 14 * 86_400_000) return start
      return ad
    }
    return parseStartDate(planStartRaw(routine))
  }, [routine])
  const today = localDate()
  const rangeObj = (w: number) => weekRange(w, cur, today, phase)
  const rangeOf = (w: number) => fmtRange(rangeObj(w))

  const focus = useMemo(() => (cycle ? Array.from({ length: total }, (_, i) => weekFocus(routine, i + 1)) : []), [routine, cycle, total])
  const chips: WeekChip[] = focus.map((f, i) => ({ week: i + 1, range: rangeOf(i + 1), focus: f.kind, tags: fiestasIn(rangeObj(i + 1)), done: doneIn(i + 1) }))

  const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const haptic = () => { try { navigator.vibrate?.(6) } catch { /* no-op */ } }
  // the selected week also drives the "Sem N" in the title bar (App resets it when leaving Plan)
  const go = (w: number, d: number, opts: { scroll?: 'day' | 'strip' } = {}) => {
    const W = Math.min(total, Math.max(1, w)), D = Math.min(nDays - 1, Math.max(0, d))
    if (W === selW && D === selD && !opts.scroll) return
    setDir(W > selW || (W === selW && D > selD) ? 1 : W === selW && D === selD ? 0 : -1)
    setSelW(W); setSelD(D)
    if (cycle) setWeek(W)
    haptic()
    if (opts.scroll) {
      const el = opts.scroll === 'strip' ? stripRef.current : dayTopRef.current
      window.setTimeout(() => el?.scrollIntoView({ block: 'start', behavior: reduce() ? 'auto' : 'smooth' }), 30)
    }
  }
  const step = (k: 1 | -1) => {
    let w = selW, d = selD + k
    if (d >= nDays) { if (!cycle || w >= total) return; w++; d = 0 }
    if (d < 0) { if (!cycle || w <= 1) return; w--; d = nDays - 1 }
    go(w, d)
  }
  const canPrev = selD > 0 || (cycle && selW > 1)
  const canNext = selD < nDays - 1 || (cycle && selW < total)
  const label = (w: number, d: number) => `${cycle && w !== selW ? `S${w} · ` : ''}${routine.days[d]?.label.replace('DÍA', 'Día')}`
  const prevW = selD > 0 ? selW : selW - 1, prevD = selD > 0 ? selD - 1 : nDays - 1
  const nextW = selD < nDays - 1 ? selW : selW + 1, nextD = selD < nDays - 1 ? selD + 1 : 0

  // swipe the day sideways to walk the plan
  const touch = useRef<{ x: number; y: number } | null>(null)
  const onTouchStart = (e: React.TouchEvent) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }
  const onTouchEnd = (e: React.TouchEvent) => {
    const t = touch.current; touch.current = null
    if (!t) return
    const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) step(dx < 0 ? 1 : -1)
  }

  const day = routine.days[selD] ?? routine.days[0]
  const isToday = (!cycle || selW === cur) && selD === todayIdx
  const head = day ? headlineRow(day) : null
  const headName = head ? liftTitle(liftOfWeek(head, selW)) : ''
  const nEx = day ? day.blocks.filter((b) => b.tag !== 'warmup' && b.tag !== 'ramp').reduce((k, b) => k + b.exercises.length, 0) : 0
  const ctx = (() => {
    const done = cycle ? trained(selW, selD) : false
    if (isToday) return { tone: 'now', text: 'Hoy te toca este día' }
    const n = selW - cur
    const with_ = rawSessions.find((x) => x.week === selW && x.pulled?.includes(day.id))
    const carrier = with_ ? routine.days.find((d) => d.id === with_.dayId)?.label.replace('DÍA', 'Día') : null
    if (!cycle || n === 0) return { tone: done ? 'done' : 'same', text: carrier ? `Hecho con el ${carrier}` : done ? 'Ya lo entrenaste esta semana' : 'Esta semana' }
    if (n > 0) return { tone: 'next', text: n === 1 ? 'La semana que viene' : `Dentro de ${n} semanas` }
    return { tone: done ? 'done' : 'past', text: `${n === -1 ? 'La semana pasada' : `Hace ${-n} semanas`}${done ? ' · entrenado' : ''}` }
  })()

  const left = total - cur
  const meta = [
    routine.meta.goal && { icon: <Target size={13} />, text: routine.meta.goal.replace(/\+/g, '+​') },
    routine.meta.sessionsPerWeek && { icon: <CalendarRange size={13} />, text: routine.meta.sessionsPerWeek },
  ].filter(Boolean) as Array<{ icon: React.ReactNode; text: string }>

  return (
    <div className="plan px-4 pt-[calc(var(--safe-top)+1rem)] pb-24 stagger">
      <header>
        <div className="kicker">{routine.title}</div>
        <h1 className="heading text-[2.15rem] text-white leading-[0.95] mt-1.5" aria-label={cycle ? 'Tu ciclo' : 'Tu plan'}>
          <Words text={cycle ? 'Tu ciclo' : 'Tu plan'} />
        </h1>
      </header>

      {cycle ? (
        <section className="pc-hero" aria-label={`Semana ${cur} de ${total}`}>
          <div className="pc-hero-top">
            <div className="pc-big">
              <span className="pc-big-k">Semana</span>
              <span className="pc-big-row">
                <RollNumber value={cur} delay={180} className="pc-big-n" />
                <span className="pc-big-of">de {total}</span>
              </span>
            </div>
            <div className="pc-hero-side">
              <b>{left === 0 ? 'Última semana' : left === 1 ? 'Queda 1 semana' : `Quedan ${left} semanas`}</b>
              <small>{left === 0 ? 'Avisale a tu coach para el próximo ciclo' : `Termina el ${fmtDay(rangeObj(total).end)}`}</small>
            </div>
          </div>
          <Capsule total={total} currentWk={cur} sel={selW} frac={doneIn(cur) / Math.max(1, nDays)}
            onWeek={(w) => go(w, selD, { scroll: 'strip' })} fx={fx} />
          {meta.length > 0 && <div className="pc-meta">{meta.map((m, i) => <span key={i}>{m.icon}{m.text}</span>)}</div>}
        </section>
      ) : (
        <section className="pc-hero">
          <p className="text-white/60 text-[0.9rem] leading-snug">Tu coach arma cada día por separado. Elegí un día para ver la sesión completa.</p>
          {meta.length > 0 && <div className="pc-meta">{meta.map((m, i) => <span key={i}>{m.icon}{m.text}</span>)}</div>}
        </section>
      )}

      {cycle && (
        <section className="pn-explore">
          <div className="pn-sec-h">
            <h2 className="heading text-[1.05rem] text-white">Semana a semana</h2>
            <span className="pn-hint">Tocá cualquier semana</span>
          </div>
          <WeekStrip weeks={chips} sel={selW} currentWk={cur} days={nDays} onPick={(w) => go(w, selD)} fx={fx} stripRef={stripRef} />
          {focus[selW - 1] && (soloEstaSemana && selW > cur
            ? <Velo><WeekCard f={focus[selW - 1]} week={selW} range={rangeOf(selW)} tags={chips[selW - 1]?.tags ?? []} fx={fx} /></Velo>
            : <WeekCard f={focus[selW - 1]} week={selW} range={rangeOf(selW)} tags={chips[selW - 1]?.tags ?? []} fx={fx} />)}
        </section>
      )}

      <section className="pn-dayzone">
        <DayBar routine={routine} week={cycle ? selW : null} sel={selD} today={!cycle || selW === cur ? todayIdx : null}
          done={(i) => (cycle ? trained(selW, i) : false)} onPick={(i) => go(selW, i)}
          onWeekTap={cycle ? () => stripRef.current?.scrollIntoView({ block: 'center', behavior: reduce() ? 'auto' : 'smooth' }) : undefined} />

        <div ref={dayTopRef} className="pn-dayhead">
          <div className="min-w-0">
            <div className="pn-view" data-tone={ctx.tone}>
              {ctx.tone === 'now' ? <span className="live-dot" aria-hidden /> : <Eye size={12} strokeWidth={2.4} />}
              {ctx.text}
            </div>
            <h2 className="heading pn-dtitle">{day?.label.replace('DÍA', 'Día')}{cycle && <span> · Semana {selW}</span>}</h2>
            <p className="pn-dsub">{[headName, cycle ? rangeOf(selW) : '', `${nEx} ${nEx === 1 ? 'ejercicio' : 'ejercicios'}`].filter(Boolean).join(' · ')}</p>
          </div>
          {!isToday && (
            <button className="pn-today tap press" onClick={() => go(cur, todayIdx)}>
              <CornerUpLeft size={14} strokeWidth={2.4} /> Volver a hoy
            </button>
          )}
        </div>

        <div className="pn-day-body" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
          {day && (
            <div key={`${selW}-${selD}`} className={dir > 0 ? 'screen-in-right' : dir < 0 ? 'screen-in-left' : 'swap-in'}>
              {cycle && <PulledReadback routine={routine} day={day} week={selW} sessions={rawSessions} />}
              {soloEstaSemana && cycle && selW > cur
                ? <Velo><DayView day={day} week={planWeek(routine, selW)} onPick={() => {}} /></Velo>
                : <DayView day={day} week={planWeek(routine, selW)} onPick={setPicked} />}
            </div>
          )}
        </div>

        {nDays > 1 && (
          <nav className="pn-pager" aria-label="Recorrer el plan">
            <button className="pn-pg tap press" disabled={!canPrev} onClick={() => step(-1)}>
              <ChevronLeft size={16} strokeWidth={2.4} />
              <span><small>Anterior</small>{canPrev ? label(prevW, prevD) : '—'}</span>
            </button>
            <button className="pn-pg next tap press" disabled={!canNext} onClick={() => step(1)}>
              <span><small>Siguiente</small>{canNext ? label(nextW, nextD) : '—'}</span>
              <ChevronRight size={16} strokeWidth={2.4} />
            </button>
          </nav>
        )}
      </section>

      {history.length > 0 && (
        <section>
          <div className="pn-sec-h">
            <h2 className="heading text-[0.85rem] text-white/80 flex items-center gap-2"><History size={14} className="text-gold" /> Ciclos anteriores</h2>
          </div>
          <ul className="pc-hist">{history.map((h) => <li key={h.id}>{h.title}</li>)}</ul>
        </section>
      )}

      {routine.parsedWarnings.length > 0 && (
        <p className="text-[0.7rem] text-white/35 text-center">Algunas filas se muestran tal cual las escribió el coach.</p>
      )}

      <ExerciseSheet ex={picked} week={planWeek(routine, selW)} onClose={() => setPicked(null)} />
    </div>
  )
}

/** Lo que se destapa al pagar: el contenido desenfocado debajo, el texto arriba. */
function Velo({ children }: { children: React.ReactNode }) {
  return (
    <div className="friccion-velo">
      <div className="friccion-velo-fondo" aria-hidden>{children}</div>
      <div className="friccion-velo-texto">
        <Lock size={18} className="text-white/60" aria-hidden />
        <p className="text-white font-bold text-[1rem]">Tus próximas semanas te esperan</p>
        <p className="text-white/65 text-[0.8rem] leading-relaxed">Se destapan cuando tu cuota esté al día.</p>
      </div>
    </div>
  )
}
