import { useEffect, useMemo, useState } from 'react'
import type { ExerciseRow, Routine, RoutineDay } from '../../lib/types'
import { BottomSheet } from '../ui'
import { setsReps, loadText, liftName } from '../TechniqueChips'
import { getSessions, getCycleBaseline, getPullPlan, setPullPlan, localDate } from '../../lib/store'
import { pendingDays, offerOf, pairing, togglePick, pickedIds, type PullPlan } from '../../lib/pull'
import { Check, CirclePlus, Repeat } from 'lucide-react'

// "Sumar de otro día": the days of this week not trained yet, each with its Big One
// first. Pick a lift, a few, or the whole day; they join today's route as "De Día N"
// and are written to THEIR own day's row in the coach's sheet.
export function SumarSheet({ open, onClose, routine, today, week, onDone }: {
  open: boolean; onClose: () => void
  routine: Routine; today: RoutineDay; week: number
  /** after "Sumar": the plan is saved (the screens re-render from it) */
  onDone?: () => void
}) {
  const days = useMemo(
    () => (open ? pendingDays(routine, getSessions().slice(getCycleBaseline()), today.id) : []),
    [open, routine, today.id],
  )
  const empty = (): PullPlan => ({ date: localDate(), dayId: today.id, picks: [] })
  const [plan, setPlan] = useState<PullPlan>(empty)
  useEffect(() => { if (open) setPlan(getPullPlan(today.id) ?? empty()) }, [open, today.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const on = pickedIds(plan)
  const toggle = (d: RoutineDay, ids: string[], v: boolean) => {
    setPlan((p) => togglePick(p, d.id, ids, v))
    try { navigator.vibrate?.(6) } catch { /* no-op */ }
  }
  const n = on.size
  const todayBig = offerOf(today).big[0]
  // the coach's word on what they picked: the first pulled Big One against today's
  const pickedBig = days.flatMap((d) => offerOf(d).big).find((e) => on.has(e.id))
  const hint = todayBig && pickedBig ? pairing(todayBig, pickedBig).text : null
  const bigDays = days.filter((d) => offerOf(d).big.some((e) => on.has(e.id))).map((d) => d.label.replace('DÍA', 'Día'))
  const status = n === 0 ? 'Elegí lo que querés sumar.'
    : bigDays.length ? `${bigDays.join(' y ')} ${bigDays.length > 1 ? 'quedan hechos' : 'queda hecho'}: su Big One va hoy.`
      : 'Sin su Big One, ese día sigue pendiente.'

  const save = () => {
    try { navigator.vibrate?.([8, 40, 14]) } catch { /* no-op */ }
    setPullPlan(plan)
    onDone?.()
    onClose()
  }

  return (
    <BottomSheet open={open} onClose={onClose} label="Sumar de otro día">
      <div className="px-5 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        <div className="kicker flex items-center gap-1.5"><CirclePlus size={12} /> Sumar de otro día</div>
        <h2 className="heading text-2xl text-white mt-0.5 leading-tight">¿Qué traés a hoy?</h2>
        <p className="text-white/50 text-sm mt-1 leading-snug">
          Días de esta semana que no hiciste. Cada ejercicio queda anotado en su propio día.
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
              const rows: Array<{ ids: string[]; ex: ExerciseRow; big: boolean; title?: string; sub?: string }> = [
                ...big.map((e) => ({ ids: [e.id], ex: e, big: true })),
                ...d.blocks.filter((b) => b.tag !== 'big' && b.tag !== 'ramp' && b.tag !== 'warmup' && b.exercises.length).flatMap((b) => b.circuit
                  ? [{ ids: b.exercises.map((e) => e.id), ex: b.exercises[0], big: false, title: b.exercises.map((e) => liftName(e) || e.name).join(' + '), sub: `${b.title} · ${b.exercises.length} ejercicios juntos` }]
                  : b.exercises.map((e) => ({ ids: [e.id], ex: e, big: false }))),
              ]
              const all = rows.flatMap((r) => r.ids)
              const full = all.every((id) => on.has(id))
              return (
                <section key={d.id} className="pull-day rounded-card border border-white/10 bg-white/[0.03] p-3" style={{ ['--i' as string]: k }}>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="text-[0.7rem] uppercase tracking-micro font-black text-white/55 truncate">
                      {d.label.replace('DÍA', 'Día')}{big[0] ? ` · ${liftName(big[0]) || big[0].name}` : ''}
                    </h3>
                    <button onClick={() => toggle(d, all, !full)}
                      className="press shrink-0 min-h-[36px] px-3 rounded-full border border-white/15 text-white/80 text-xs font-bold">
                      {full ? 'Quitar día' : 'Todo el día'}
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {rows.map((r) => (
                      <PickRow key={r.ids[0]} ex={r.ex} week={week} big={r.big} title={r.title} sub={r.sub}
                        on={r.ids.every((id) => on.has(id))} onToggle={(v) => toggle(d, r.ids, v)} />
                    ))}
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

        <p className="text-xs text-white/55 text-center mt-4 leading-snug">{status}</p>
        <button onClick={save} disabled={n === 0 && !(getPullPlan(today.id)?.picks.length)}
          className="press mt-2 w-full min-h-[52px] rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-sm disabled:opacity-35">
          {n === 0 ? (getPullPlan(today.id)?.picks.length ? 'Quitar lo sumado' : 'Elegí uno') : `Sumar ${n} ${n === 1 ? 'ejercicio' : 'ejercicios'}`}
        </button>
      </div>
    </BottomSheet>
  )
}

function PickRow({ ex, week, big, on, onToggle, title, sub }: {
  ex: ExerciseRow; week: number; big: boolean; on: boolean; onToggle: (v: boolean) => void
  title?: string; sub?: string
}) {
  const load = loadText(ex, week)
  return (
    <button role="checkbox" aria-checked={on} onClick={() => onToggle(!on)}
      className={`pull-row press w-full flex items-center gap-3 rounded-2xl border px-3 py-2.5 text-left min-h-[3.5rem]
        ${on ? 'border-gold/55 bg-gold/[0.10]' : 'border-white/8 bg-white/[0.02]'}`}>
      <span className="flex-1 min-w-0">
        {big && <span className="block text-[0.55rem] uppercase tracking-micro font-black text-gold">The Big One</span>}
        <span className={`block text-sm truncate ${big ? 'font-black text-white' : 'font-bold text-white/85'}`}>{title ?? (liftName(ex) || ex.name)}</span>
        <span className="block text-xs text-white/50 truncate">{sub ?? `${setsReps(ex, week)}${load !== '—' ? ` · ${load}` : ''}`}</span>
      </span>
      <span className={`pull-tick shrink-0 h-6 w-6 grid place-items-center rounded-full border-2
        ${on ? 'bg-gold border-gold text-ink' : 'border-white/20 text-transparent'}`}>
        <Check size={13} strokeWidth={3} />
      </span>
    </button>
  )
}
