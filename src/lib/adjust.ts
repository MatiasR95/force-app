// "Ajustar sobre la marcha" — the session as it really went, not as it was planned.
//
// A member adds a series because they feel strong, cuts one because time ran out,
// swaps a lift because the rack is taken, skips one, or stops the day early. All of
// it is held here for the session (persisted with SessionProgress, so a cold start
// keeps it) and reaches the coach the same way "lo que hiciste" does: an entry in
// the FORCE note on the lift's name cell.
//
// Deliberately NOTE-ONLY — never a cell overwrite. A blank "Semana N" cell carries
// the last thing written into it (see force-lo-que-hiciste), so writing "3 series"
// because the member ran out of time would quietly shrink every following week.
// A one-off is a one-off; the coach decides whether it becomes the plan.
//
// The note format is the existing one (Plan / Hizo / Series / Comentario), so the
// Apps Script needs no change: a skip is "Hizo: No lo hizo", a swap is
// "Hizo: Cambió por <lift>" with its numbers on the Series line.

import type { ExerciseRow } from './types'
import { prescriptionText, recordDone, doneFor } from './done'
import { planNumbers } from './didCommit'
import { noteTarget } from './sheetWrite'
import { localDate, queueCellNote, getToken, getActual, topSet } from './store'
import { syncOutbox } from './api'

export type AdjustReason = 'tiempo' | 'maquina' | 'molestia' | 'costo' | 'decidi' | 'equipo' | 'prefiero' | 'fuerte' | 'repetido'

export const REASON_LABEL: Record<AdjustReason, string> = {
  tiempo: 'Por tiempo',
  maquina: 'Máquina ocupada',
  molestia: 'Molestia',
  costo: 'Me costó',
  decidi: 'Decidí cortar',
  equipo: 'Faltaba equipo',
  prefiero: 'Preferí otro',
  fuerte: 'Me sentí fuerte',
  repetido: 'Ya lo cubría otro ejercicio',
}

/** Reasons offered per decision, most likely first. */
export const REASONS = {
  skip: ['tiempo', 'maquina', 'molestia', 'decidi'] as AdjustReason[],
  cut: ['tiempo', 'costo', 'molestia', 'decidi'] as AdjustReason[],
  end: ['tiempo', 'costo', 'molestia', 'decidi'] as AdjustReason[],
  swap: ['maquina', 'molestia', 'equipo', 'prefiero'] as AdjustReason[],
}

export interface Swap {
  name: string
  reason?: AdjustReason
  /** what they moved on the substitute — entered in the swap's own drum sheet */
  kg?: number
  reps?: number
  /** series actually done when it differs from the plan (cut short / extra) */
  sets?: number
}

export interface SessionAdjust {
  /** item key → series added (+) or cut (−) against the plan */
  extra?: Record<string, number>
  /** item key → why it was left undone */
  skipped?: Record<string, AdjustReason>
  /** item key → why it closed with fewer series than planned */
  cut?: Record<string, AdjustReason>
  /** exercise id → what was trained instead */
  swaps?: Record<string, Swap>
  /** the day was closed with work left ("Terminar acá") */
  endedEarly?: AdjustReason
}

/** The series count the member is actually doing for this item. */
export function adjustedTarget(base: number, adj: SessionAdjust, key: string): number {
  return Math.max(1, base + (adj.extra?.[key] ?? 0))
}

// ---- pure state helpers (Entrenar keeps `adj` in React state) -----------------

export function withExtra(adj: SessionAdjust, key: string, delta: number, base: number): SessionAdjust {
  const cur = adj.extra?.[key] ?? 0
  // never below one series; an empty exercise is a skip, not a trim
  const next = Math.max(1 - base, cur + delta)
  const extra = { ...adj.extra }
  if (next === 0) delete extra[key]; else extra[key] = next
  // back at (or past) the plan: a cut's reason no longer describes what happened
  if (next >= 0 && adj.cut?.[key]) {
    const cut = { ...adj.cut }
    delete cut[key]
    return { ...adj, extra, cut }
  }
  return { ...adj, extra }
}

/** Close the item at `done` series. */
export function withCut(adj: SessionAdjust, key: string, done: number, base: number, reason?: AdjustReason): SessionAdjust {
  const next = withExtra(adj, key, done - adjustedTarget(base, adj, key), base)
  return reason && done < base ? { ...next, cut: { ...next.cut, [key]: reason } } : next
}

export function withSkip(adj: SessionAdjust, key: string, reason: AdjustReason | null): SessionAdjust {
  const skipped = { ...adj.skipped }
  if (reason) skipped[key] = reason; else delete skipped[key]
  return { ...adj, skipped }
}

export function withSwap(adj: SessionAdjust, exId: string, swap: Swap | null): SessionAdjust {
  const swaps = { ...adj.swaps }
  if (swap) swaps[exId] = swap; else delete swaps[exId]
  return { ...adj, swaps }
}

export const hasAdjustments = (adj: SessionAdjust): boolean =>
  !!(Object.keys(adj.extra ?? {}).length || Object.keys(adj.skipped ?? {}).length
    || Object.keys(adj.swaps ?? {}).length || adj.endedEarly)

// ---- the coach's note -------------------------------------------------------

const planTextOf = (ex: ExerciseRow, week: number): string => {
  const p = planNumbers(ex, week)
  return doneFor(ex, week)?.plan ?? prescriptionText({ ...p, raw: p.raw })
}

function send(ex: ExerciseRow, week: number, entry: { did?: string; series?: string; comment?: string }): void {
  const e = recordDone(ex.id, { week, date: localDate(), plan: planTextOf(ex, week), ...entry })
  // `comment: ''` is meaningful: it clears a stale reason (the Apps Script merge
  // treats a present-but-empty comment as "no comment line")
  queueCellNote({ ...noteTarget(ex), entry: {
    week, date: e.date, plan: e.plan,
    ...(entry.did != null ? { did: entry.did } : {}),
    ...(entry.series != null ? { series: entry.series } : {}),
    ...(entry.comment != null ? { comment: entry.comment } : {}),
  } })
  syncOutbox(getToken()).catch(() => {})
}

export const SKIP_TEXT = 'No lo hizo'
export const SWAP_PREFIX = 'Cambió por '

/** The member left this lift undone today. */
export function noteSkip(ex: ExerciseRow, week: number, reason: AdjustReason): void {
  send(ex, week, { did: SKIP_TEXT, comment: REASON_LABEL[reason] })
}

/** They came back to a skipped lift and did it after all. */
export function noteUnskip(ex: ExerciseRow, week: number): void {
  send(ex, week, { did: planTextOf(ex, week), comment: '' })
}

/** They did a different number of series than planned. */
export function noteSeries(ex: ExerciseRow, week: number, done: number, reason?: AdjustReason): void {
  const p = planNumbers(ex, week)
  const top = topSet(getActual(ex.id))
  const kg = top?.kg ?? p.kg
  const did = p.raw
    ? `${done} de ${p.raw}`
    : prescriptionText({ reps: top?.reps ?? p.reps, sets: done, kg, perSide: p.perSide })
  const planned = p.sets ?? 0
  const why = reason ? REASON_LABEL[reason] : done > planned ? `${done - planned === 1 ? 'Una serie' : `${done - planned} series`} de más` : ''
  send(ex, week, { did, comment: why })
}

/** They trained a different lift in its place. */
export function noteSwap(ex: ExerciseRow, week: number, swap: Swap): void {
  const p = planNumbers(ex, week)
  const series = prescriptionText({ reps: swap.reps ?? p.reps, sets: swap.sets ?? p.sets, kg: swap.kg ?? null })
  send(ex, week, {
    did: `${SWAP_PREFIX}${swap.name}`,
    series,
    comment: swap.reason ? REASON_LABEL[swap.reason] : '',
  })
}

/** Undo a swap: back to the coach's lift as planned. */
export function noteUnswap(ex: ExerciseRow, week: number): void {
  send(ex, week, { did: planTextOf(ex, week), series: '', comment: '' })
}

/** A lift trained on another day's session (Sumar de otro día): the coach reads
 *  where it went, next to anything the member already wrote for it. */
export const PULLED_PREFIX = 'Junto con '
export function notePulled(ex: ExerciseRow, week: number, withDay: string, superset: boolean, inPlaceOf?: string): void {
  const line = `${PULLED_PREFIX}${withDay}${superset ? ' (en superserie)' : ''}${inPlaceOf ? `, en lugar de ${inPlaceOf}` : ''}`
  const prev = doneFor(ex, week)?.comment?.trim()
  const comment = prev && !prev.includes(PULLED_PREFIX) ? `${prev} · ${line}` : line
  send(ex, week, { comment })
}

/** How a "lo que hiciste" entry reads in one word (the seal). */
export function entryKind(did: string | undefined): 'skip' | 'swap' | null {
  if (!did) return null
  if (did.startsWith(SKIP_TEXT)) return 'skip'
  if (did.startsWith(SWAP_PREFIX)) return 'swap'
  return null
}
