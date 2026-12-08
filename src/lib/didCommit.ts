// Saving "lo que hiciste": one call does the three things an edit means.
//   1. the numbers overwrite the coach's cell for THIS week (tinted gold),
//   2. a note on the lift's name cell keeps the coach's original + what was done,
//   3. the local log shows it at once in Plan and Panel › Hecho (offline too).
// The Seguimiento row + records still go through saveActual / saveSetActual — the
// caller does that, since a per-series save and a whole-exercise save differ there.

import type { ExerciseRow } from './types'
import { resolveWeek } from './week'
import { buildCellWrites, noteTarget } from './sheetWrite'
import { prescriptionText, recordDone, doneFor } from './done'
import { localDate, queueCellWrites, queueCellNote, getToken } from './store'
import { syncOutbox } from './api'

export interface DidNumbers { kg: number | null; reps: number | null; sets: number | null }

/** The coach's prescription for this week, as the sheet holds it right now. */
export function planNumbers(ex: ExerciseRow, week: number): DidNumbers & { perSide: boolean; raw: string | null } {
  const r = resolveWeek(ex, week)
  return {
    kg: r.load.value, reps: r.plan ? null : r.reps, sets: r.sets,
    perSide: r.load.perSide, raw: r.plan && r.plan.length ? (r.complexRaw ?? ex.raw.series) : null,
  }
}

export function commitDid(o: {
  ex: ExerciseRow; week: number; did: DidNumbers
  series?: string; comment?: string
}): void {
  const { ex, week, did } = o
  const p = planNumbers(ex, week)
  const planText = prescriptionText({ ...p, raw: p.raw })
  const didText = prescriptionText({ reps: did.reps ?? p.reps, sets: did.sets ?? p.sets, kg: did.kg, perSide: p.perSide, raw: p.raw })

  // only the fields that differ from what the sheet holds now get written
  const edit: { kg?: number; reps?: number; series?: number } = {}
  if (did.kg != null && did.kg !== p.kg) edit.kg = did.kg
  if (!p.raw && did.reps != null && did.reps !== p.reps) edit.reps = did.reps
  if (!p.raw && did.sets != null && did.sets !== p.sets) edit.series = did.sets
  if (Object.keys(edit).length) queueCellWrites(buildCellWrites(ex, week, edit))

  // the coach's ORIGINAL plan: the sheet note's (any phone) or this phone's first one
  const plan = doneFor(ex, week)?.plan ?? planText
  const entry = recordDone(ex.id, {
    week, date: localDate(), plan, did: didText,
    ...(o.series ? { series: o.series } : {}), ...(o.comment ? { comment: o.comment } : {}),
  })
  queueCellNote({ ...noteTarget(ex), entry: { week, date: entry.date, plan: entry.plan, did: entry.did,
    ...(o.series ? { series: o.series } : {}), ...(o.comment ? { comment: o.comment } : {}) } })
  syncOutbox(getToken()).catch(() => {})
}

/** A free-text comment for the coach on this lift, this week (the observación). */
export function commitComment(ex: ExerciseRow, week: number, comment: string): void {
  const text = comment.trim()
  recordDone(ex.id, { week, date: localDate(), comment: text })
  queueCellNote({ ...noteTarget(ex), entry: { week, date: localDate(), comment: text } })
  syncOutbox(getToken()).catch(() => {})
}
