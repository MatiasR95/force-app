import type { RoutineDay } from '../../lib/types'
import type { PullNudge as Nudge } from '../../lib/pull'
import { liftName, setsReps, loadText } from '../TechniqueChips'
import { setPullPlan, setPullNudgeOff, localDate } from '../../lib/store'
import { CirclePlus } from 'lucide-react'

// Inicio · "Para cerrar la semana": more days left than chances to train, so the app
// offers to bring the next day's Big One into today. One tap does it; "Elegir otro"
// opens the full sheet on Hoy; "Ahora no" keeps quiet until tomorrow.
export function PullNudge({ n, today, week, turnos, onSumar, onHide }: {
  n: Nudge; today: RoutineDay; week: number
  /** the chances are turnos (else: days left in the week) */
  turnos: boolean
  onSumar: (openSheet: boolean) => void
  onHide: () => void
}) {
  const other = n.day.label.replace('DÍA', 'Día')
  const mine = today.label.replace('DÍA', 'Día')
  const lift = liftName(n.lift) || n.lift.name
  const chances = turnos
    ? (n.slots === 1 ? '1 turno' : `${n.slots} turnos`)
    : (n.slots === 1 ? 'hoy para entrenar' : `${n.slots} días para entrenar`)
  const add = () => {
    try { navigator.vibrate?.([8, 40, 14]) } catch { /* no-op */ }
    setPullPlan({ date: localDate(), dayId: today.id, picks: [{ dayId: n.day.id, exIds: [n.lift.id] }] })
    onSumar(false)
  }
  const later = () => { setPullNudgeOff(); onHide() }
  const load = (ex: typeof n.lift) => { const l = loadText(ex, week); return `${setsReps(ex, week)}${l !== '—' ? ` · ${l}` : ''}` }
  return (
    <section className="widget pull-nudge p-4 mb-3" aria-label="Sumar de otro día">
      <div className="kicker flex items-center gap-1.5"><CirclePlus size={13} /> Para cerrar la semana</div>
      <p className="text-white font-extrabold text-[1.15rem] leading-snug mt-2">
        Te quedan {n.pending} días y {chances}. ¿Sumamos {n.lift.name.length < 22 ? `el ${lift}` : 'el Big One'} del {other} a hoy?
      </p>

      <div className="flex items-stretch mt-3.5">
        {n.todayLift && (
          <div className="flex-1 min-w-0 rounded-2xl bg-white/[0.04] border border-white/10 p-3">
            <div className="text-[0.58rem] uppercase tracking-micro font-black text-white/45">Hoy · {mine}</div>
            <div className="text-white font-extrabold text-sm mt-1 truncate">{liftName(n.todayLift) || n.todayLift.name}</div>
            <div className="text-gold text-xs font-bold mt-0.5 truncate">{load(n.todayLift)}</div>
          </div>
        )}
        {n.todayLift && <div className="pull-link" aria-hidden><span className="pull-node text-sm font-black">+</span></div>}
        <div className="pull-other flex-1 min-w-0 rounded-2xl bg-white/[0.04] border border-gold/40 p-3">
          <div className="text-[0.58rem] uppercase tracking-micro font-black text-white/45">De {other}</div>
          <div className="text-white font-extrabold text-sm mt-1 truncate">{lift}</div>
          <div className="text-gold text-xs font-bold mt-0.5 truncate">{load(n.lift)}</div>
        </div>
      </div>

      <p className="text-white/60 text-[0.8rem] leading-snug mt-3">
        {n.pairing ? `${n.pairing.text} ` : ''}El {other} queda hecho con su Big One.
      </p>

      <div className="flex gap-2 mt-3.5">
        <button onClick={add} className="press btn-glow flex-1 min-h-[3.1rem] rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-sm">
          Sumar a hoy
        </button>
        <button onClick={() => onSumar(true)} className="press min-h-[3.1rem] px-4 rounded-full border border-white/15 text-white font-bold text-sm">
          Elegir otro
        </button>
      </div>
      <button onClick={later} className="press block mx-auto mt-1 min-h-[44px] px-4 text-white/50 text-xs font-bold">Ahora no</button>
    </section>
  )
}
