import { useState } from 'react'
import { ChevronRight, History } from 'lucide-react'
import type { ExerciseRow } from '../lib/types'
import { relDay, localDate } from '../lib/store'
import { lastTimeOf, liftHist } from '../lib/liftLog'
import { LiftSheet } from './lift/LiftStory'

// "La vez pasada" — what the member did last time for this lift, so they know what to
// match or beat. On the first day of a new plan it comes from the lift's own history.
// Tapping it opens that history. Hidden when there's nothing, or it was done today.
export function LastTime({ ex, inline = false }: {
  ex: Pick<ExerciseRow, 'id' | 'name'>
  /** one row of a circuit: just the numbers, beside "Anotar peso / reps" */
  inline?: boolean
}) {
  const [open, setOpen] = useState(false)
  const ld = lastTimeOf(ex)
  if (!ld || ld.date === localDate()) return null
  const parts: string[] = []
  if (ld.kg != null) parts.push(`${ld.kg.toLocaleString('es-AR')} kg${ld.perSide ? '/lado' : ''}`)
  if (ld.reps != null) parts.push(ld.kg != null ? `× ${ld.reps}` : `${ld.reps} reps`)
  if (!parts.length) return null
  const more = !!liftHist(ex.name)
  // one line on a phone: the date only shows when it isn't the usual "last week"
  const ago = relDay(ld.date)
  const when = /semanas|mes|año/.test(ago) ? ago.replace(/^./, (c) => c.toUpperCase()) : 'La vez pasada'
  const body = inline
    ? <><History size={13} className="text-gold/70 shrink-0" /><span className="truncate"><b className="text-white/80 tabular-nums">{parts.join(' ')}</b></span></>
    : <><History size={13} className="text-gold/70 shrink-0" /><span>{when}: <b className="text-white/85 tabular-nums">{parts.join(' ')}</b></span></>
  const look = inline
    ? 'min-h-[44px] -mr-1 px-1 inline-flex items-center gap-1.5 min-w-0 text-xs font-bold text-white/55'
    : 'mt-2 min-h-[36px] inline-flex items-center gap-1.5 rounded-full bg-white/5 border border-white/10 px-3 py-1 text-xs text-left text-white/70'
  if (!more) return <div className={look}>{body}</div>
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label={`La vez pasada: ${parts.join(' ')}. Ver tu historia en ${ex.name}`} className={`press ${look}`}>
        {body}<ChevronRight size={13} className="shrink-0 text-white/40 -ml-0.5" />
      </button>
      <LiftSheet name={ex.name} open={open} onClose={() => setOpen(false)} />
    </>
  )
}
