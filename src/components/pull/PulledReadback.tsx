import type { Routine, RoutineDay } from '../../lib/types'
import { doneFor } from '../../lib/done'
import { PULLED_PREFIX } from '../../lib/adjust'
import { liftName, setsReps } from '../TechniqueChips'
import { Check } from 'lucide-react'

// Plan · a day trained on ANOTHER day's session (Sumar de otro día): it counts as
// done, so say with which day and when, and list what stayed — optional, never a debt.
export function PulledReadback({ routine, day, week, sessions }: {
  routine: Routine; day: RoutineDay; week: number
  sessions: ReadonlyArray<{ date: string; dayId: string; week?: number; pulled?: string[] }>
}) {
  const s = [...sessions].reverse().find((x) => x.week === week && x.pulled?.includes(day.id))
  if (!s) return null
  const carrier = routine.days.find((d) => d.id === s.dayId)?.label.replace('DÍA', 'Día') ?? 'otro día'
  const when = new Date(s.date + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'numeric' })
  const work = day.blocks.filter((b) => b.tag !== 'warmup' && b.tag !== 'ramp')
  const rode = (id: string) => !!work.flatMap((b) => b.exercises).find((e) => e.id === id && doneFor(e, week)?.comment?.includes(PULLED_PREFIX))
  const bigs = work.filter((b) => b.tag === 'big').flatMap((b) => b.exercises)
  const left = work.flatMap((b) => b.exercises).filter((e) => !bigs.includes(e) && !rode(e.id))
  return (
    <div className="pull-slot mb-4 rounded-card border border-gold/35 bg-gold/[0.06] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="kicker">Hecho con el {carrier}</div>
          <p className="text-white/60 text-xs mt-1 first-letter:uppercase">{when}</p>
        </div>
        <span className="shrink-0 h-8 w-8 grid place-items-center rounded-full bg-gold text-ink"><Check size={16} strokeWidth={3} /></span>
      </div>
      {bigs.map((e) => (
        <div key={e.id} className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-black/25 px-3 py-2.5">
          <span className="min-w-0"><span className="block text-[0.55rem] uppercase tracking-micro font-black text-gold">The Big One</span>
            <span className="block text-white font-extrabold text-sm truncate">{liftName(e) || e.name}</span></span>
          <span className="shrink-0 text-gold text-xs font-bold">{setsReps(e, week)}</span>
        </div>
      ))}
      {left.length > 0 && (
        <div className="mt-3">
          <div className="flex items-baseline justify-between">
            <span className="text-[0.6rem] uppercase tracking-micro font-black text-white/50">Lo que quedó</span>
            <span className="text-[0.65rem] text-white/45 font-bold">opcional</span>
          </div>
          <ul className="mt-1">
            {left.map((e) => (
              <li key={e.id} className="flex justify-between gap-3 py-2 border-b border-white/8 text-sm">
                <span className="text-white/80 truncate">{liftName(e) || e.name}</span>
                <span className="text-white/45 shrink-0">{setsReps(e, week)}</span>
              </li>
            ))}
          </ul>
          <p className="text-white/50 text-xs mt-2 leading-snug">No frena tu semana. Si un día te sobra tiempo, sumalo desde Hoy.</p>
        </div>
      )}
    </div>
  )
}
