import { useState, type ReactNode } from 'react'
import type { ExerciseRow } from '../../lib/types'
import { resolveWeek, seriesTarget, type Resolved } from '../../lib/week'
import { actualForSet, getActual, localDate, saveSetActual, setsDetail, type SetActual } from '../../lib/store'
import { lastTimeOf } from '../../lib/liftLog'
import { commitDid, planNumbers } from '../../lib/didCommit'
import { liftTitle } from '../TechniqueChips'
import { DidSheet } from './DidSheet'

export interface SeriesRow {
  i: number
  kg: number | null
  reps: number | null
  plan: { kg: number | null; reps: number | null }
  prev: SetActual | null
  edited: boolean
}

/**
 * One lift, series by series: what each one is, and the sheet that edits it. Shared by
 * the ledger of a single Big One and the cells of two Big Ones done as a pair, which
 * used to offer only one weight and one rep count for the whole lift.
 */
export function useSeriesLog({ ex, dayId, dayLabel, week, count, onEdit }: {
  ex: ExerciseRow; dayId: string; dayLabel: string; week: number; count: number; onEdit?: () => void
}): { r: Resolved; rows: SeriesRow[]; open: number | null; setOpen: (i: number | null) => void; saved: { i: number; n: number }; sheet: ReactNode } {
  const [open, setOpen] = useState<number | null>(null)
  const [saved, setSaved] = useState({ i: -1, n: 0 }) // storage is the source of truth; this forces the re-read
  const r = resolveWeek(ex, week)
  const stored = getActual(ex.id)

  // last session's shape, for the per-series ghost. Suppressed when it was recorded
  // today (re-entering a session you already finished shouldn't chase its own tail).
  const last = lastTimeOf(ex)
  const ghostOn = !!last && last.date !== localDate()

  const rows = Array.from({ length: count }, (_, i): SeriesRow => {
    const logged = stored?.perSet?.[String(i)]
    const own = actualForSet(stored, i)
    const plan = seriesTarget(r, i)
    return {
      i, plan, kg: own.kg ?? plan.kg, reps: own.reps ?? plan.reps,
      prev: ghostOn ? (last!.perSet?.[String(i)] ?? { kg: last!.kg ?? undefined, reps: last!.reps ?? undefined }) : null,
      // (confirming the plan as it was is not a change)
      edited: !!logged && ((logged.kg != null && logged.kg !== plan.kg) || (logged.reps != null && logged.reps !== plan.reps)),
    }
  })

  // Touching ONE field commits the whole series: the row is a log of what actually
  // happened, so a member who only changes the weight still records the reps they
  // did — otherwise the coach's line reads "2ª 31,25×—" and the record has no reps.
  const put = (i: number, v: { kg: number | null; reps: number | null }) => {
    const kg = v.kg ?? rows[i].kg, reps = v.reps ?? rows[i].reps
    saveSetActual(ex.id, dayId, i, { ...(kg != null ? { kg } : {}), ...(reps != null ? { reps } : {}) },
      { exName: ex.name, dayLabel, sets: count })
  }
  // One save from the sheet: this series (and, if asked, the ones after it), then the
  // coach's sheet — the TOP weight into the cell (no cell means "series 3 only"), the
  // full breakdown into the note.
  const save = (i: number, v: { kg: number | null; reps: number | null }, extra: { comment: string; applyRest: boolean }) => {
    for (let k = i; k <= (extra.applyRest ? count - 1 : i); k++) put(k, v)
    const a = getActual(ex.id)
    // the heaviest of ALL the series, edited or not: dropping the last one from 100 to 90
    // must not tell the sheet that the week was done at 90
    const kgs = rows.map((x) => actualForSet(a, x.i).kg ?? x.plan.kg).filter((k): k is number => k != null)
    const p = planNumbers(ex, week)
    // series count stays the plan's here: an added/cut series is a one-off and goes
    // to the note when the lift closes (adjust.ts), never into the cell
    commitDid({ ex, week, did: { kg: kgs.length ? Math.max(...kgs) : p.kg, reps: p.reps, sets: p.sets },
      series: setsDetail(a, count), comment: extra.comment || undefined })
    setSaved((s) => ({ i, n: s.n + 1 }))
    onEdit?.()
  }

  const at = open != null ? rows[open] : undefined
  const sheet = at ? (
    <DidSheet open onClose={() => setOpen(null)} kicker={`Lo que hiciste · Semana ${week}`} title={liftTitle(ex)}
      series={{ index: at.i, count }} showSets={false} perSide={r.load.perSide}
      plan={{ ...at.plan, sets: null }} initial={{ kg: at.kg, reps: at.reps, sets: null }}
      onSave={(v, extra) => save(at.i, v, extra)} />
  ) : null

  return { r, rows, open, setOpen, saved, sheet }
}
