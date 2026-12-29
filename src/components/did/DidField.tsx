import { useState, type ReactNode } from 'react'
import type { ExerciseRow } from '../../lib/types'
import { getActual, saveActual } from '../../lib/store'
import { doneFor, readPrescription } from '../../lib/done'
import { commitDid, planNumbers } from '../../lib/didCommit'
import { DidSheet, type DidValues } from './DidSheet'
import { Correction } from './Correction'
import { SlidersHorizontal, PenLine } from 'lucide-react'

// The "what you really did" entry point under an exercise in Entrenar. Closed it is
// one line: a quiet prompt, or — once logged — the correction itself (coach's
// number struck in chalk, yours in gold). Tapping opens the drum sheet.
// `showSets` is off inside circuits (the round count sets the series there).
export function DidField({ ex, dayId, dayLabel, week, showSets = true, compact = false, onSets, aside }: {
  ex: ExerciseRow; dayId: string; dayLabel: string; week: number; showSets?: boolean; compact?: boolean
  /** the series drum moved — Entrenar's series rail follows it */
  onSets?: (n: number) => void
  /** rides at the right of the closed prompt (a circuit row's "la vez pasada") */
  aside?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [played, setPlayed] = useState(0) // bumps after a save → the mark animates once
  const p = planNumbers(ex, week)
  const entry = doneFor(ex, week)
  // the chalk is the coach's ORIGINAL: once the cell is overwritten the sheet holds
  // the member's number, so prefer the plan kept in the note / local log
  const orig = entry?.plan ? readPrescription(entry.plan) : null
  const plan: DidValues = {
    kg: orig?.kg ?? p.kg, reps: p.raw ? null : (orig?.reps ?? p.reps), sets: orig?.sets ?? p.sets,
  }
  const today = getActual(ex.id)
  const lastDid = entry?.did ? readPrescription(entry.did) : null
  const initial: DidValues = {
    kg: today?.kg ?? lastDid?.kg ?? p.kg,
    reps: today?.reps ?? lastDid?.reps ?? plan.reps,
    sets: today?.sets ?? lastDid?.sets ?? plan.sets,
  }
  const save = (v: DidValues, extra: { comment: string }) => {
    // Seguimiento + records + "última vez" keep reading the actual
    saveActual(ex.id, dayId, { kg: v.kg ?? undefined, reps: v.reps ?? undefined, sets: v.sets ?? undefined }, { exName: ex.name, dayLabel })
    commitDid({ ex, week, did: v, comment: extra.comment || undefined })
    if (showSets && v.sets != null) onSets?.(v.sets)
    setPlayed((n) => n + 1)
  }

  return (
    <>
      {entry?.did ? (
        <button onClick={() => setOpen(true)}
          className={`press w-full text-left rounded-card border border-gold/25 bg-gold/[0.06] px-3 py-2.5 flex items-center gap-3 ${compact ? 'mt-2' : 'mt-3'}`}>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="did-seal">Lo que hiciste</span>
              {entry.comment && <span className="text-[0.62rem] text-white/45 truncate">“{entry.comment}”</span>}
            </div>
            <Correction key={played} plan={entry.plan} did={entry.did} play={played > 0}
              className={`mt-1 ${compact ? 'text-sm' : 'text-base'}`} />
          </div>
          <span className="shrink-0 h-9 w-9 grid place-items-center rounded-full bg-white/6 text-white/60" aria-label="Editar">
            <PenLine size={15} />
          </span>
        </button>
      ) : (
        <div className={`flex flex-wrap items-center justify-between gap-x-2 ${compact ? 'mt-1' : 'mt-2'}`}>
          <button onClick={() => setOpen(true)}
            className={`press min-h-[44px] -ml-2 px-2 flex items-center gap-2 font-bold text-white/55 ${compact ? 'text-xs' : 'text-sm'}`}>
            <SlidersHorizontal size={compact ? 14 : 16} className="text-gold/70" />
            {compact ? 'Anotar peso / reps' : 'Ajustar lo que hiciste'}
          </button>
          {aside}
        </div>
      )}
      <DidSheet open={open} onClose={() => setOpen(false)}
        kicker={`Lo que hiciste · Semana ${week}`} title={ex.name}
        plan={plan} initial={initial} perSide={p.perSide} showSets={showSets && !p.raw}
        initialComment={entry?.comment ?? ''} onSave={save} />
    </>
  )
}
