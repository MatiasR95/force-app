import { useEffect, useMemo, useState } from 'react'
import type { Routine, ExerciseRow } from '../lib/types'
import { BottomSheet } from '../components/ui'
import { ExerciseSheet } from './ExerciseSheet'
import { Dumbbell, History, TriangleAlert, Repeat, CheckCircle2, Circle, ArrowRight, Flag, Quote, Plus, Undo2, ArrowLeftRight } from 'lucide-react'
import { lastSession, localDate, getSessions, getSession, getPullPlan, setPullPlan, getCycleBaseline } from '../lib/store'
import { weekStartOf } from '../lib/metrics'
import { liftOfWeek, planWeek, resolveWeek } from '../lib/week'
import { nextQuote } from '../lib/quotes'
import { coachTip } from '../lib/coachTips'
import { liftName, liftSpec, liftTitle } from '../components/TechniqueChips'
import { Words } from './home/parts'
import { buildStops, useRouteScroll, Node, JumpBar, WarmChips, RampLadder, BigOneCard, OtherBlock } from './hoy/route'
import { expandPulled, mergeDay, pendingDays, togglePick, replaceWith } from '../lib/pull'
import { usePullRev } from '../lib/usePull'
import { SumarSheet } from '../components/pull/SumarSheet'

// "lun 7 dic" — the kicker is uppercase, so no per-word capitalisation trap ("7 De Diciembre")
const SHORT_DATE = () =>
  new Date().toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/[,.]/g, '')

function relativeDay(date: string | null | undefined): string | null {
  if (!date) return null
  const a = new Date(date + 'T00:00:00').getTime()
  const b = new Date(localDate() + 'T00:00:00').getTime()
  const days = Math.round((b - a) / 86_400_000)
  if (days <= 0) return 'hoy'
  if (days === 1) return 'ayer'
  if (days < 7) return `hace ${days} días`
  if (days < 14) return 'hace 1 semana'
  return `hace ${Math.floor(days / 7)} semanas`
}

/** Size the lift-as-title by its longest word so none breaks mid-word (rem: follows Texto grande). */
function titleSize(t: string) {
  const w = Math.max(...t.split(/\s+/).map((x) => x.length))
  return w <= 8 ? 'text-[2.7rem]' : w <= 11 ? 'text-[2.15rem]' : 'text-[1.7rem]'
}

// HOY = only today, drawn as a route (see hoy/route.tsx). No week stepper, no day
// carousel — that navigation lives in Plan. One session, unmistakable, with a single
// escape hatch (the Día · Sem chip) for the member who swaps their training day.
export function Hoy({ routine, currentWk, suggestedDay, onPickWeek, onTrain, openSumar, onSumarOpened }: {
  routine: Routine
  currentWk: number
  suggestedDay: number
  /** open "Sumar de otro día" on arrival (Inicio's "Elegir otro") */
  openSumar?: boolean
  onSumarOpened?: () => void
  onPickWeek: (week: number) => void
  onTrain: (dayIdx: number, week: number) => void
}) {
  const [dayIdx, setDayIdx] = useState(suggestedDay)
  const [wk, setWk] = useState(currentWk) // the member's current cycle week (they can adjust it)
  const [picker, setPicker] = useState(false)
  const [picked, setPicked] = useState<ExerciseRow | null>(null)
  const [quote] = useState(() => nextQuote())
  const baseDay = routine.days[dayIdx] ?? routine.days[0]
  // Sumar de otro día: today's route with the lifts pulled in from other days
  const pullRev = usePullRev()
  const [sumar, setSumar] = useState(false)
  // ⇄ on one of today's lifts: swap it for a lift of another day
  const [swapFor, setSwapFor] = useState<ExerciseRow | null>(null)
  useEffect(() => { if (openSumar) { setSumar(true); onSumarOpened?.() } }, [openSumar]) // eslint-disable-line react-hooks/exhaustive-deps
  const plan = dayIdx === suggestedDay ? getPullPlan(baseDay.id) : null
  const day = useMemo(() => mergeDay(routine, baseDay, plan), [routine, baseDay, pullRev]) // eslint-disable-line react-hooks/exhaustive-deps
  const canSumar = dayIdx === suggestedDay && (!!plan || pendingDays(routine, getSessions().slice(getCycleBaseline()), baseDay.id).length > 0)
  const setApart = (apart: boolean) => plan && setPullPlan({ ...plan, apart })
  const setDrop = (id: string, on: boolean) => plan && setPullPlan({ ...plan, drop: on ? [...(plan.drop ?? []), id] : (plan.drop ?? []).filter((x) => x !== id) })
  const pulledLabels = (day.pulledFrom ?? []).filter((p) => p.big.length).map((p) => p.label) // a swapped accessory doesn't make it "Día 1 + Día 3"
  const canSwap = dayIdx === suggestedDay
  const onSwap = (row: ExerciseRow) => {
    try { navigator.vibrate?.(8) } catch { /* no-op */ }
    const own = (id: string) => baseDay.blocks.flatMap((b) => b.exercises).find((e) => e.id === id) ?? null
    if (row.inPlaceOf) { setSwapFor(own(row.inPlaceOf.id)); return }
    if (row.fromDay && plan) { setPullPlan(togglePick(plan, row.fromDay.id, [row.id], false)); return }
    setSwapFor(row)
  }
  const undoRelay = (todayId: string) => plan && setPullPlan(replaceWith(plan, todayId, '', null))
  const weekly = routine.style === 'weekly'
  // the member's week as-is: a week this day doesn't list repeats the previous one
  // inside resolveWeek, it is NOT a different week (see planWeek)
  const effWeek = planWeek(routine, wk)
  const isLastWeek = weekly && routine.totalWeeks > 1 && wk >= routine.totalWeeks
  const multiWeek = weekly && routine.totalWeeks > 1
  // adjust + persist the cycle week (re-anchors so it advances one/real-week and the
  // whole app follows — Plan, Inicio, next launch). Day suggestion keeps auto-advancing.
  const pickWeek = (w: number) => {
    const clamped = Math.min(routine.totalWeeks, Math.max(1, w))
    setWk(clamped); onPickWeek(clamped)
  }
  const isToday = dayIdx === suggestedDay
  const dayLabel = [day.label.replace('DÍA', 'Día'), ...pulledLabels].join(' + ')
  const bigBlocks = day.blocks.filter((b) => b.tag === 'big')
  const bigRows = bigBlocks.flatMap((b) => b.exercises)
  const title = bigRows.map((e) => { const x = liftOfWeek(e, effWeek); return [liftName(x), liftSpec(x)].filter(Boolean).join(' ') }).join(' + ') || day.blocks.flatMap((b) => b.exercises)[0]?.name || 'Entrenamiento'
  const bigName = bigRows[0]?.name
  const tip = useMemo(() => coachTip(bigName).tip, [bigName])

  // the day's shape — same count as Inicio's Hoy card (work exercises and sets, ramps excluded)
  const work = day.blocks.filter((b) => b.tag !== 'warmup' && b.tag !== 'ramp').flatMap((b) => b.exercises)
  const series = work.reduce((n, e) => n + (e.isWarmupRamp ? 0 : e.sets ?? 0), 0)

  const stops = useMemo(() => buildStops(day, effWeek), [day, effWeek])
  const { rootRef, routeRef, fillRef, ctaRef, jumpRef, st, jumpTo } = useRouteScroll(stops.length)
  const rampKgs = stops.find((s) => s.kind === 'ramp')?.blocks.flatMap((b) => b.exercises)
    .map((e) => resolveWeek(e, effWeek).load.value).filter((k): k is number => k != null) ?? []

  // last-session recap (day · week · when)
  const ls = lastSession()
  const lastDay = ls ? routine.days.find((d) => d.id === ls.dayId) : null
  const lastWhen = relativeDay(ls?.date)

  // which plan days were already trained THIS week (ticks in the day picker)
  const weekKey = weekStartOf(localDate())
  const trainedThisWeek = expandPulled(getSessions()).filter((s) => weekStartOf(s.date) === weekKey)
  const dayDone = (d: { id: string; label: string }) =>
    trainedThisWeek.some((s) => s.dayId === d.id || (!!s.dayLabel && s.dayLabel === d.label))

  const train = () => onTrain(dayIdx, effWeek)
  const here = stops[Math.min(st.active, stops.length - 1)]

  return (
    <div ref={rootRef} className="px-4 pt-[calc(var(--safe-top)+1rem)] pb-6 stagger">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="kicker !tracking-eyebrow whitespace-nowrap">{isToday ? `Hoy · ${SHORT_DATE()}` : 'Estás viendo'}</div>
        {routine.days.length > 1 && (
          isToday ? (
            <button onClick={() => setPicker(true)} aria-label={multiWeek ? 'Cambiar día o semana' : 'Cambiar el día'}
              className="tap press shrink-0 ml-auto inline-flex items-center gap-1.5 min-h-[44px] rounded-full border border-gold/30 bg-gold/[0.08] px-3.5 text-gold text-[0.8rem] font-bold">
              {dayLabel}{weekly && <span className="text-white/35">·</span>}{weekly && `Sem ${effWeek}`} <Repeat size={13} />
            </button>
          ) : (
            <button onClick={() => setDayIdx(suggestedDay)}
              className="tap press shrink-0 ml-auto inline-flex items-center gap-1.5 min-h-[44px] rounded-full border border-gold/30 bg-gold/[0.08] px-3.5 text-gold text-[0.8rem] font-bold">
              <Repeat size={13} /> Volver a hoy
            </button>
          )
        )}
      </header>

      <div>
        <h1 key={`${day.id}-${effWeek}`} className={`heading ${titleSize(title)} text-white leading-[0.95] mt-4`} aria-label={title}>
          <Words text={title} />
        </h1>
        {/* dot-separated facts: each fact carries its own leading dot, and the dot of
            whichever fact starts a line falls outside the clip, so a wrap never leaves
            a dangling "·" at a line's end or start */}
        <div className="overflow-hidden mt-3">
          <div className="dot-list flex flex-wrap items-center gap-y-1 -ml-[1.1rem] text-[0.8rem] text-white/55">
            {!isToday && <span className="text-gold font-bold">{dayLabel}{weekly ? ` · Sem ${effWeek}` : ''}</span>}
            <span><b className="text-white font-extrabold">{work.length}</b> ejercicios</span>
            {series > 0 && <span><b className="text-white font-extrabold">{series}</b> series</span>}
            <span><b className="text-white font-extrabold">{stops.length}</b> bloques</span>
          </div>
        </div>
        {lastWhen && isToday && (
          <div className="flex items-center gap-1.5 mt-2 text-[0.72rem] text-white/45">
            <History size={12} className="text-gold/70 shrink-0" />
            <span className="truncate">
              Última: {ls?.dayLabel?.replace('DÍA', 'Día') ?? lastDay?.label.replace('DÍA', 'Día') ?? '—'}
              {ls?.week ? ` · Sem ${ls.week}` : ''}, {lastWhen}
            </span>
          </div>
        )}
      </div>

      <div>
        {isLastWeek && (
          <div className="rounded-card border border-gold/30 bg-gold/[0.08] p-3 mt-4 flex gap-2.5">
            <TriangleAlert size={16} className="text-gold shrink-0 mt-0.5" />
            <p className="text-white/85 text-sm leading-snug">
              <b>Última semana de tu planificación.</b> Avisale a tu coach para que prepare el próximo ciclo.
            </p>
          </div>
        )}
        {/* already logged this day today → say so before they double-book it */}
        {getSession(localDate(), day.id) && (
          <div className="mt-4 flex items-center justify-center gap-1.5 text-xs text-gold/90 font-bold">
            <CheckCircle2 size={14} /> Ya completaste este día hoy. Si entrenás de nuevo, se registra igual.
          </div>
        )}
        <button ref={ctaRef} onClick={train}
          className="btn-glow press w-full flex items-center justify-center gap-2 rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide min-h-[3.6rem] mt-5 mb-6">
          <Dumbbell size={18} /> Entrenar {dayLabel}
        </button>
      </div>

      <JumpBar stops={stops} active={st.active} onJump={jumpTo} barRef={jumpRef} />

      <div ref={routeRef} className="hoy-route">
        <div className="hoy-rail" aria-hidden><div ref={fillRef} className="hoy-fill" /></div>
        {stops.map((s, i) => {
          const on = i < st.on
          if (s.kind === 'warm') return (
            <Node key={s.key} on={on} title={s.title} aside={day.warmParts ? `+ ${[...new Set(day.warmParts.filter((w) => w.from).map((w) => w.from))].join(' · ')}` : undefined}>
              <WarmChips text={day.warmup} parts={day.warmParts} />
            </Node>
          )
          if (s.kind === 'ramp') {
            const kgs = rampKgs
            // one range only makes sense for one lift ("12,5 → 20" across bench + squat would mislead)
            const oneLift = new Set(s.blocks.flatMap((b) => b.exercises).map((e) => liftName(e))).size === 1
            const aside = kgs.length && oneLift ? `${Math.min(...kgs).toLocaleString('es-AR')} → ${Math.max(...kgs).toLocaleString('es-AR')} kg` : undefined
            return (
              <Node key={s.key} on={on} title={s.title} aside={aside}>
                <RampLadder blocks={s.blocks} bigBlocks={bigBlocks} week={effWeek} onPick={setPicked} />
              </Node>
            )
          }
          if (s.kind === 'big') {
            const sup = day.superset
            const cards = bigRows.map((ex, j) => {
              const pos = sup ? (sup.ids[0] === ex.id ? 'A1' : sup.ids[1] === ex.id ? 'A2' : undefined) : undefined
              const card = <BigOneCard key={ex.id} ex={ex} week={effWeek} on={on} tip={j === 0 ? tip : undefined} onPick={setPicked}
                tag={ex.fromDay ? `De ${ex.fromDay.label}` : undefined} kicker={pos ? (ex.fromDay ? pos : `${pos} · ${baseDay.label.replace('DÍA', 'Día')}`) : undefined} />
              const relay = day.replaced?.find((x) => x.by.id === ex.id)
              return ex.fromDay ? (
                <div key={ex.id} className="pull-slot">
                  {card}
                  {relay && (
                    <div className="relay-strip mt-1.5 flex items-center gap-2 rounded-2xl border border-gold/30 bg-gold/[0.06] pl-3 pr-1 py-1">
                      <ArrowLeftRight size={14} className="text-gold shrink-0" />
                      <span className="flex-1 min-w-0 text-[0.75rem] text-white/70 truncate">
                        En lugar de <s className="text-white/45 decoration-white/35">{liftName(relay.out) || relay.out.name}</s>
                      </span>
                      <button onClick={() => undoRelay(relay.out.id)} className="press shrink-0 min-h-[40px] px-3 rounded-full text-white/60 text-xs font-bold flex items-center gap-1">
                        <Undo2 size={13} /> Volver
                      </button>
                    </div>
                  )}
                </div>
              ) : card
            })
            return (
              <Node key={s.key} on={on} big title={sup ? 'Superserie · 2 Big Ones' : s.title}
                aside={sup || bigRows.length > 1 ? 'alternando' : 'la de hoy'}>
                <div className="space-y-2">{cards}</div>
                {sup && (
                  <div className="mt-2.5 rounded-card border border-gold/30 bg-gold/[0.07] p-3">
                    <div className="flex gap-2.5 text-[0.8rem] leading-snug text-white/85">
                      <Repeat size={15} className="text-gold shrink-0 mt-0.5" />
                      <span>{sup.text} Una serie de cada uno: Entrenar te lleva de uno al otro.</span>
                    </div>
                    <button onClick={() => setApart(true)} className="press mt-1.5 min-h-[44px] text-white/55 text-xs font-bold underline underline-offset-4">
                      Prefiero hacerlos por separado
                    </button>
                  </div>
                )}
                {!sup && day.pairText && (
                  <div className="mt-2.5 flex items-start gap-2 text-[0.78rem] text-white/60 leading-snug">
                    <Repeat size={14} className="text-gold/70 shrink-0 mt-0.5" />
                    <span className="flex-1">{day.pairText}</span>
                    {plan?.apart && <button onClick={() => setApart(false)} className="press shrink-0 min-h-[36px] px-2 text-gold text-xs font-bold">Superserie</button>}
                  </div>
                )}
              </Node>
            )
          }
          const b = s.blocks[0]
          const dups = (day.dups ?? []).filter((d) => !d.dropped && b.exercises.some((e) => e.id === d.exId))
          return (
            <Node key={s.key} on={on} title={s.title} aside={`${b.exercises.length} ${b.exercises.length === 1 ? 'ejercicio' : 'ejercicios'}`}>
              <div className={b.exercises.some((e) => e.fromDay) ? 'pull-slot' : undefined}>
                <OtherBlock block={b} week={effWeek} onPick={setPicked} onSwap={canSwap ? onSwap : undefined} />
              </div>
              {dups.map((d) => {
                const e = b.exercises.find((x) => x.id === d.exId)!
                return (
                  <div key={d.exId} className="pull-dup mt-2 rounded-card border border-gold/30 bg-white/[0.03] p-3">
                    <p className="text-[0.8rem] text-white/85 leading-snug">
                      Ya hacés <b className="text-white">{d.because}</b>: <b className="text-white">{liftName(e) || e.name}</b> es el mismo trabajo. ¿Lo salteamos?
                    </p>
                    <div className="flex gap-2 mt-2.5">
                      <button onClick={() => setDrop(d.exId, true)} className="press min-h-[40px] px-4 rounded-full bg-gold-fill text-ink text-xs font-black">Saltear</button>
                      <button onClick={() => setDrop(d.exId, false)} className="press min-h-[40px] px-4 rounded-full border border-white/15 text-white/80 text-xs font-bold"
                        aria-label={`Dejar ${e.name}`}>Dejarlo</button>
                    </div>
                  </div>
                )
              })}
            </Node>
          )
        })}
        {canSumar && (
          <div className="hoy-node" data-node-extra>
            {(day.dups ?? []).filter((d) => d.dropped).map((d) => {
              const e = day.droppedRows?.find((x) => x.id === d.exId)
              return e && (
                <div key={d.exId} className="mb-2 flex items-center gap-2 text-xs text-white/55">
                  <span className="flex-1 min-w-0 truncate">Salteado: <b className="text-white/75 line-through decoration-white/30">{liftName(e) || e.name}</b></span>
                  <button onClick={() => setDrop(d.exId, false)} className="press shrink-0 min-h-[36px] px-3 rounded-full border border-white/15 text-white/70 font-bold flex items-center gap-1">
                    <Undo2 size={13} /> Deshacer
                  </button>
                </div>
              )
            })}
            <button onClick={() => setSumar(true)}
              className="press w-full min-h-[3.25rem] rounded-card border border-dashed border-white/20 text-white font-bold text-sm flex items-center justify-center gap-2">
              <Plus size={16} className="text-gold" /> {plan ? 'Sumar o quitar de otro día' : 'Sumar de otro día'}
            </button>
          </div>
        )}
        <Node on={st.on > stops.length} title="Cierre">
          <div className="rounded-card border border-dashed border-gold/30 p-4">
            <div className="flex items-center gap-2.5 text-sm text-white/70">
              <Flag size={15} className="text-gold shrink-0" /> Terminás, contás cómo te fue y queda en tu historial.
            </div>
            <div className="flex gap-2.5 mt-3 pt-3 border-t border-white/8">
              <Quote size={14} className="text-gold/60 shrink-0 mt-0.5" />
              <p className="text-white/70 text-[0.8rem] leading-relaxed">{quote}</p>
            </div>
          </div>
        </Node>
      </div>

      {/* Entrenar, docked: springs in once the hero button scrolls away */}
      <div className="hoy-dock" data-on={st.docked ? '1' : '0'} aria-hidden={!st.docked}>
        <div className="flex-1 min-w-0">
          <div className="hoy-dock-k text-[0.58rem] font-black uppercase tracking-micro text-gold">Estás en</div>
          <div key={here?.key} className="swap-in text-white text-[0.85rem] font-bold leading-tight line-clamp-2">{here?.title}</div>
        </div>
        <button onClick={train} tabIndex={st.docked ? 0 : -1}
          className="press shrink-0 inline-flex items-center gap-1.5 min-h-[2.9rem] rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-[0.78rem] px-4">
          <ArrowRight size={15} strokeWidth={2.6} /> Entrenar
        </button>
      </div>

      {/* day switcher: which day is HOY, which are already done this week */}
      {picker && (
        <BottomSheet open onClose={() => setPicker(false)} label="Cambiar el día">
          <div className="px-5 pb-8 pt-1">
            <div className="kicker mb-1">{multiWeek ? 'Cambiar día y semana' : 'Cambiar el día'}</div>
            <p className="text-white/45 text-xs mb-3">¿Adelantás o recuperás un día? El plan completo vive en la pestaña Plan.</p>

            {/* week of the cycle: choose it once and it advances one per real week,
                so finishing a day always continues from where you left off */}
            {multiWeek && (
              <div className="rounded-card border border-gold/25 bg-gold/[0.06] p-3 mb-4">
                <div className="text-[0.62rem] uppercase tracking-kicker font-black text-gold/85 mb-2">Semana del ciclo</div>
                <div className="flex items-center justify-center gap-4">
                  <button onClick={() => pickWeek(wk - 1)} disabled={wk <= 1} aria-label="Semana anterior"
                    className="h-11 w-11 grid place-items-center rounded-full bg-white/8 border border-white/10 text-white text-2xl font-black disabled:opacity-30 active:scale-90">−</button>
                  <div className="text-center min-w-[4.5rem]">
                    <div className="text-gold text-3xl font-black tabular-nums leading-none">{wk}</div>
                    <div className="text-white/45 text-[0.62rem] mt-0.5">de {routine.totalWeeks}</div>
                  </div>
                  <button onClick={() => pickWeek(wk + 1)} disabled={wk >= routine.totalWeeks} aria-label="Semana siguiente"
                    className="h-11 w-11 grid place-items-center rounded-full bg-white/8 border border-white/10 text-white text-2xl font-black disabled:opacity-30 active:scale-90">+</button>
                </div>
                <p className="text-white/40 text-[0.68rem] text-center mt-2">Avanza sola cada semana. Ajustala si te salteaste o adelantaste.</p>
              </div>
            )}

            <div className="space-y-1.5">
              {routine.days.map((d, i) => {
                const done = dayDone(d)
                const isSug = i === suggestedDay
                const cur = i === dayIdx
                return (
                  <button key={d.id} onClick={() => { setDayIdx(i); setPicker(false) }}
                    className={`w-full flex items-center gap-3 rounded-card border p-3 text-left active:scale-[0.99]
                      ${cur ? 'border-gold/50 bg-gold/[0.10]' : 'border-white/8 bg-white/[0.03]'}`}>
                    {done ? <CheckCircle2 size={18} className="text-gold shrink-0" /> : <Circle size={18} className={`shrink-0 ${cur ? 'text-gold' : 'text-white/25'}`} />}
                    <div className="flex-1 min-w-0">
                      <div className={`font-bold text-sm truncate ${done ? 'text-white/50' : 'text-white'}`}>{d.label.replace('DÍA', 'Día')}</div>
                      <div className="text-xs text-white/45 truncate">
                        {(() => { const e = d.blocks.find((b) => b.tag === 'big')?.exercises[0] ?? d.blocks.flatMap((b) => b.exercises)[0]; return e ? liftTitle(liftOfWeek(e, effWeek)) : '—' })()}
                        {done ? ' · hecho esta semana' : ''}
                      </div>
                    </div>
                    {isSug && <span className="text-[0.5rem] font-black uppercase tracking-wide text-ink bg-gold px-1.5 py-0.5 rounded-full shrink-0">Hoy</span>}
                  </button>
                )
              })}
            </div>
          </div>
        </BottomSheet>
      )}

      <ExerciseSheet ex={picked} week={effWeek} onClose={() => setPicked(null)} />
      <SumarSheet open={sumar} onClose={() => setSumar(false)} routine={routine} today={baseDay} week={effWeek} />
      <SumarSheet open={!!swapFor} onClose={() => setSwapFor(null)} routine={routine} today={baseDay} week={effWeek} target={swapFor} />
    </div>
  )
}
