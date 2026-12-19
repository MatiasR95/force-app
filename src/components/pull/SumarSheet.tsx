import { useEffect, useMemo, useState } from 'react'
import type { ExerciseRow, Routine, RoutineDay } from '../../lib/types'
import { BottomSheet } from '../ui'
import { AnimatedExercise } from '../AnimatedExercise'
import { setsReps, loadText, liftName } from '../TechniqueChips'
import { getSessions, getCycleBaseline, getPullPlan, setPullPlan, localDate } from '../../lib/store'
import {
  pendingDays, offerOf, pairing, togglePick, pickedIds, setSwap, replaceWith, suggestSwap, swapScore, swapTargets,
  type PullPlan,
} from '../../lib/pull'
import { ArrowLeftRight, Check, CirclePlus, Plus, Repeat, Undo2 } from 'lucide-react'

const nameOf = (e: ExerciseRow) => liftName(e) || e.name
const dayName = (d: RoutineDay) => d.label.replace('DÍA', 'Día')
const buzz = (p: number | number[]) => { try { navigator.vibrate?.(p) } catch { /* no-op */ } }

// "Sumar de otro día". Two ways in, one plan:
//  · from the route's "Sumar de otro día": pick lifts of the days still to do. Each
//    picked lift opens its own "en lugar de" rail — most of the time a member brings a
//    lift over to REPLACE one of today's, so the app proposes which one (same movement
//    first) and "Sumar" keeps it as extra work.
//  · from the ⇄ on one of today's lifts (`target`): "¿qué hacés en lugar de esto?" —
//    the days' lifts ranked by how well they do its job, one tap.
// Every lift keeps its identity: it is noted on ITS own day's row, and the replaced
// one reads "Cambió por …" in the coach's sheet.
export function SumarSheet({ open, onClose, routine, today, week, target, onDone }: {
  open: boolean; onClose: () => void
  routine: Routine; today: RoutineDay; week: number
  /** replace mode: the lift of today's being swapped out */
  target?: ExerciseRow | null
  onDone?: () => void
}) {
  const days = useMemo(
    () => (open ? pendingDays(routine, getSessions().slice(getCycleBaseline()), today.id) : []),
    [open, routine, today.id],
  )
  const empty = (): PullPlan => ({ date: localDate(), dayId: today.id, picks: [] })
  const [plan, setPlan] = useState<PullPlan>(empty)
  useEffect(() => { if (open) setPlan(getPullPlan(today.id) ?? empty()) }, [open, today.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = (p: PullPlan) => {
    buzz([8, 40, 14])
    setPullPlan(p)
    onDone?.()
    onClose()
  }

  return (
    <BottomSheet open={open} onClose={onClose} label={target ? 'Cambiar por otro de tu semana' : 'Sumar de otro día'}>
      <div className="px-5 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        {target
          ? <ReplaceMode days={days} target={target} plan={plan} week={week} onSave={save} />
          : <PickMode days={days} today={today} plan={plan} setPlan={setPlan} week={week} onSave={save} />}
      </div>
    </BottomSheet>
  )
}

// ---- pick lifts, each with its "en lugar de" ------------------------------------

function PickMode({ days, today, plan, setPlan, week, onSave }: {
  days: RoutineDay[]; today: RoutineDay; plan: PullPlan; setPlan: (f: (p: PullPlan) => PullPlan) => void
  week: number; onSave: (p: PullPlan) => void
}) {
  const on = pickedIds(plan)
  const targets = swapTargets(today)
  const swaps = plan.swap ?? {}
  const taken = (except?: string) => new Set(Object.entries(swaps).filter(([k]) => k !== except).map(([, v]) => v))

  const toggle = (d: RoutineDay, rows: ExerciseRow[], v: boolean, suggest: boolean) => {
    setPlan((p) => {
      let next = togglePick(p, d.id, rows.map((r) => r.id), v)
      // one lift picked: propose what it replaces (the member can change it right there)
      if (v && suggest && rows.length === 1) {
        const used = new Set(Object.values(next.swap ?? {}))
        const t = suggestSwap(rows[0], today, used)
        if (t) next = setSwap(next, rows[0].id, t.id)
      }
      return next
    })
    buzz(6)
  }

  const n = on.size
  const nSwaps = Object.keys(swaps).filter((k) => on.has(k)).length
  const todayBig = offerOf(today).big[0]
  const pickedBig = days.flatMap((d) => offerOf(d).big).find((e) => on.has(e.id))
  const hint = todayBig && pickedBig ? pairing(todayBig, pickedBig).text : null
  const bigDays = days.filter((d) => offerOf(d).big.some((e) => on.has(e.id))).map(dayName)
  const had = !!getPullPlan(today.id)?.picks.length
  const label = n === 0
    ? (had ? 'Quitar lo sumado' : 'Elegí uno')
    : [nSwaps ? `${nSwaps} ${nSwaps === 1 ? 'cambio' : 'cambios'}` : '', n - nSwaps ? `${n - nSwaps} ${n - nSwaps === 1 ? 'sumado' : 'sumados'}` : ''].filter(Boolean).join(' · ')

  return (
    <>
      <div className="kicker flex items-center gap-1.5"><CirclePlus size={12} /> De otro día</div>
      <h2 className="heading text-2xl text-white mt-0.5 leading-tight">¿Qué traés a hoy?</h2>
      <p className="text-white/50 text-sm mt-1 leading-snug">
        Elegí un ejercicio y decidí si <b className="text-white/75">reemplaza</b> uno de hoy o se <b className="text-white/75">suma</b>.
      </p>

      {days.length === 0 ? (
        <div className="mt-5 rounded-card border border-white/10 bg-white/[0.03] p-4 text-sm text-white/65">
          No te queda ningún otro día por hacer esta semana.
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {days.map((d, k) => {
            const { big } = offerOf(d)
            // a circuit (HIIT, a finisher pair) goes as one: its moves aren't trained apart
            const rows: Array<{ ex: ExerciseRow[]; big: boolean; title?: string; sub?: string }> = [
              ...big.map((e) => ({ ex: [e], big: true })),
              ...d.blocks.filter((b) => b.tag !== 'big' && b.tag !== 'ramp' && b.tag !== 'warmup' && b.exercises.length).flatMap((b) => b.circuit && b.timed
                ? [{ ex: b.exercises, big: false, title: b.exercises.map(nameOf).join(' + '), sub: `${b.title} · ${b.exercises.length} juntos` }]
                : b.exercises.map((e) => ({ ex: [e], big: false }))),
            ]
            const all = rows.flatMap((r) => r.ex)
            const full = all.every((e) => on.has(e.id))
            return (
              <section key={d.id} className="pull-day rounded-card border border-white/10 bg-white/[0.03] p-3" style={{ ['--i' as string]: k }}>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h3 className="text-[0.7rem] uppercase tracking-micro font-black text-white/55 truncate">
                    {dayName(d)}{big[0] ? ` · ${nameOf(big[0])}` : ''}
                  </h3>
                  <button onClick={() => toggle(d, all, !full, false)}
                    className="press shrink-0 min-h-[36px] px-3 rounded-full border border-white/15 text-white/70 text-xs font-bold">
                    {full ? 'Quitar día' : 'Todo el día'}
                  </button>
                </div>
                <div className="space-y-1.5">
                  {rows.map((r) => {
                    const id = r.ex[0].id
                    const isOn = r.ex.every((e) => on.has(e.id))
                    const single = r.ex.length === 1
                    return (
                      <PickRow key={id} ex={r.ex[0]} week={week} big={r.big} title={r.title} sub={r.sub}
                        on={isOn} onToggle={(v) => toggle(d, r.ex, v, single)}>
                        {isOn && single && targets.length > 0 && (
                          <SwapRail pulled={r.ex[0]} targets={targets} value={swaps[id] ?? null} taken={taken(id)}
                            onChange={(t) => { setPlan((p) => setSwap(p, id, t)); buzz(6) }} />
                        )}
                      </PickRow>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      )}

      {hint && n > 0 && (
        <div className="pull-hint mt-3 rounded-card border border-gold/30 bg-gold/[0.07] p-3 flex gap-2.5">
          <Repeat size={16} className="text-gold shrink-0 mt-0.5" />
          <p className="text-white/85 text-[0.8rem] leading-snug">{hint}</p>
        </div>
      )}

      <p className="text-xs text-white/55 text-center mt-4 leading-snug">
        {n === 0 ? 'Cada ejercicio queda anotado en su propio día.'
          : bigDays.length ? `${bigDays.join(' y ')} ${bigDays.length > 1 ? 'quedan hechos' : 'queda hecho'}: su Big One va hoy.`
            : 'Sin su Big One, ese día sigue pendiente.'}
      </p>
      <button onClick={() => onSave(plan)} disabled={n === 0 && !had}
        className="press mt-2 w-full min-h-[52px] rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-sm disabled:opacity-35">
        {n === 0 ? label : `Listo · ${label}`}
      </button>
    </>
  )
}

function PickRow({ ex, week, big, on, onToggle, title, sub, children }: {
  ex: ExerciseRow; week: number; big: boolean; on: boolean; onToggle: (v: boolean) => void
  title?: string; sub?: string; children?: React.ReactNode
}) {
  const load = loadText(ex, week)
  return (
    <div className={`pull-row rounded-2xl border transition-colors ${on ? 'border-gold/55 bg-gold/[0.08]' : 'border-white/8 bg-white/[0.02]'}`}>
      <button role="checkbox" aria-checked={on} onClick={() => onToggle(!on)}
        className="press w-full flex items-center gap-3 px-3 py-2.5 text-left min-h-[3.5rem]">
        <span className="flex-1 min-w-0">
          {big && <span className="block text-[0.55rem] uppercase tracking-micro font-black text-gold">The Big One</span>}
          <span className={`block text-sm truncate ${big ? 'font-black text-white' : 'font-bold text-white/85'}`}>{title ?? nameOf(ex)}</span>
          <span className="block text-xs text-white/50 truncate">{sub ?? `${setsReps(ex, week)}${load !== '—' ? ` · ${load}` : ''}`}</span>
        </span>
        <span className={`pull-tick shrink-0 h-6 w-6 grid place-items-center rounded-full border-2
          ${on ? 'bg-gold border-gold text-ink' : 'border-white/20 text-transparent'}`}>
          <Check size={13} strokeWidth={3} />
        </span>
      </button>
      {children}
    </div>
  )
}

/** "En lugar de": today's lifts as one row of chips, the likely one marked; "Sumar"
 *  keeps the pulled lift as extra work. */
function SwapRail({ pulled, targets, value, taken, onChange }: {
  pulled: ExerciseRow; targets: ExerciseRow[]; value: string | null; taken: Set<string>
  onChange: (todayId: string | null) => void
}) {
  // the best fits first, the rest in the day's order
  const ranked = [...targets].sort((a, b) => swapScore(pulled, b) - swapScore(pulled, a))
  const chosen = targets.find((t) => t.id === value)
  return (
    <div className="pull-swap px-3 pb-3">
      <div className="flex items-center gap-1.5 text-[0.58rem] uppercase tracking-micro font-black text-white/45 mb-1.5">
        <ArrowLeftRight size={11} className="text-gold" />
        {chosen ? <>Reemplaza a <span className="text-gold normal-case tracking-normal text-[0.7rem]">{nameOf(chosen)}</span></> : 'Se suma · no reemplaza nada'}
      </div>
      <div className="pull-swap-rail -mx-3 px-3 flex gap-1.5 overflow-x-auto no-scrollbar" role="radiogroup" aria-label={`${nameOf(pulled)}: en lugar de`}>
        <button role="radio" aria-checked={!value} onClick={() => onChange(null)}
          className={`pull-chip shrink-0 min-h-[40px] px-3 rounded-full border text-xs font-bold flex items-center gap-1
            ${!value ? 'border-gold bg-gold text-ink' : 'border-white/15 text-white/65'}`}>
          <Plus size={13} strokeWidth={2.6} /> Sumar
        </button>
        {ranked.map((t) => {
          const sel = value === t.id
          const busy = taken.has(t.id)
          const fit = swapScore(pulled, t) >= 2
          return (
            <button key={t.id} role="radio" aria-checked={sel} disabled={busy} onClick={() => onChange(t.id)}
              className={`pull-chip shrink-0 min-h-[40px] max-w-[12rem] px-3 rounded-full border text-xs font-bold flex items-center gap-1.5 disabled:opacity-30
                ${sel ? 'border-gold bg-gold text-ink' : fit ? 'border-gold/40 text-white/85' : 'border-white/12 text-white/55'}`}>
              {fit && !sel && <span className="h-1.5 w-1.5 rounded-full bg-gold shrink-0" aria-hidden />}
              <span className={`truncate ${sel ? '' : busy ? 'line-through' : ''}`}>{nameOf(t)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ---- replace one of today's lifts -------------------------------------------------

function ReplaceMode({ days, target, plan, week, onSave }: {
  days: RoutineDay[]; target: ExerciseRow; plan: PullPlan; week: number; onSave: (p: PullPlan) => void
}) {
  const current = Object.entries(plan.swap ?? {}).find(([, v]) => v === target.id)?.[0] ?? null
  const [pick, setPick] = useState<{ id: string; dayId: string } | null>(null)
  useEffect(() => {
    const d = current ? days.find((x) => x.blocks.some((b) => b.exercises.some((e) => e.id === current))) : null
    setPick(current && d ? { id: current, dayId: d.id } : null)
  }, [current, days])

  // every lift of the days still to do, ranked by how well it does this one's job
  const cands = days.flatMap((d, di) => {
    const { big, rest } = offerOf(d)
    return [...big, ...rest].map((e, k) => ({ e, d, big: big.includes(e), score: swapScore(target, e), order: di * 100 + k }))
  }).sort((a, b) => b.score - a.score || a.order - b.order)
  const best = cands.filter((c) => c.score >= 2)
  const others = cands.filter((c) => c.score < 2)

  const row = (c: typeof cands[number], k: number) => {
    const on = pick?.id === c.e.id
    return (
      <button key={c.e.id} role="radio" aria-checked={on} style={{ ['--i' as string]: k }}
        onClick={() => { setPick({ id: c.e.id, dayId: c.d.id }); buzz(6) }}
        className={`swap-opt press w-full flex items-center gap-3 rounded-card border p-2 pr-3 text-left
          ${on ? 'border-gold/60 bg-gold/[0.10]' : 'border-white/10 bg-white/[0.03]'}`}>
        <AnimatedExercise name={c.e.name} pattern={c.e.pattern} size="thumb" />
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-1.5">
            <span className="pull-tag shrink-0">{dayName(c.d)}</span>
            {c.big && <span className="text-[0.52rem] uppercase tracking-micro font-black text-gold shrink-0">Big One</span>}
          </span>
          <span className={`block font-bold text-sm truncate mt-0.5 ${on ? 'text-white' : 'text-white/80'}`}>{nameOf(c.e)}</span>
          <span className="block text-[0.7rem] text-white/45 truncate">{setsReps(c.e, week)}{loadText(c.e, week) !== '—' ? ` · ${loadText(c.e, week)}` : ''}</span>
        </span>
        <span className={`swap-tick shrink-0 h-6 w-6 grid place-items-center rounded-full border-2
          ${on ? 'bg-gold border-gold text-ink' : 'border-white/15 text-transparent'}`}>
          <Check size={13} strokeWidth={3} />
        </span>
      </button>
    )
  }

  const chosen = cands.find((c) => c.e.id === pick?.id)
  return (
    <>
      <div className="kicker flex items-center gap-1.5"><ArrowLeftRight size={12} /> Cambiar por otro de tu semana</div>
      <h2 className="heading text-2xl text-white mt-0.5 leading-tight">En lugar de {nameOf(target)}</h2>
      <p className="text-white/50 text-sm mt-1 leading-snug">Lo que elijas toma su lugar hoy y queda anotado en su propio día.</p>

      {cands.length === 0 ? (
        <div className="mt-5 rounded-card border border-white/10 bg-white/[0.03] p-4 text-sm text-white/65">
          No te queda ningún otro día por hacer esta semana. Para cambiarlo por otro ejercicio, usá “Cambiar” al entrenar.
        </div>
      ) : (
        <div className="mt-4 max-h-[52vh] overflow-y-auto -mx-1 px-1" role="radiogroup" aria-label="Ejercicios de tu semana">
          {best.length > 0 && <div className="text-[0.58rem] uppercase tracking-micro font-black text-gold mb-1.5">Hacen el mismo trabajo</div>}
          <div className="space-y-1.5">{best.map(row)}</div>
          {others.length > 0 && <div className="text-[0.58rem] uppercase tracking-micro font-black text-white/40 mt-4 mb-1.5">El resto de tu semana</div>}
          <div className="space-y-1.5">{others.map((c, k) => row(c, k + best.length))}</div>
        </div>
      )}

      <div className="mt-4 flex gap-2">
        {current && (
          <button onClick={() => onSave(replaceWith(plan, target.id, '', null))} aria-label={`Volver a ${nameOf(target)}`}
            className="press min-h-[52px] px-4 rounded-full border border-white/12 text-white/65 font-bold text-sm flex items-center gap-1.5">
            <Undo2 size={16} /> Original
          </button>
        )}
        <button disabled={!pick || pick.id === current} onClick={() => pick && onSave(replaceWith(plan, target.id, pick.dayId, pick.id))}
          className="press flex-1 min-h-[52px] rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-sm disabled:opacity-35 truncate px-4">
          {chosen ? `Hacer ${nameOf(chosen.e).length > 20 ? 'este' : nameOf(chosen.e)}` : 'Elegí uno'}
        </button>
      </div>
    </>
  )
}
