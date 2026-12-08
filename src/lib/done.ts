// "Lo que hiciste" — what a member REALLY did, week by week, next to what the coach
// planned. Coaches don't read Seguimiento, so every edit also becomes a note on the
// exercise's name cell in the routine sheet (see annotateCells_ in Code.gs) and the
// numbers themselves overwrite the prescription cell. Once overwritten, the sheet no
// longer holds the coach's number — the note (and this local log) is where it lives.
//
// One text format everywhere — "10 × 3 · 27,5 kg/lado" — so the app, the coach's
// note and the parser all read the same string.

import type { DoneEntry, ExerciseRow, Routine } from './types'

const n = (v: number) => (Math.round(v * 100) / 100).toLocaleString('es-AR')

export interface Prescription {
  reps?: number | null
  sets?: number | null
  kg?: number | null
  perSide?: boolean
  /** a non-linear scheme the reps/sets can't express ("4X1+3X3") — shown as-is */
  raw?: string | null
}

/** "10 × 3 · 27,5 kg/lado" — reps × series, then the load. */
export function prescriptionText(p: Prescription): string {
  const head = p.raw
    ? p.raw
    : p.reps != null && p.sets != null ? `${n(p.reps)} × ${n(p.sets)}`
      : p.reps != null ? `${n(p.reps)} reps`
        : p.sets != null ? `${n(p.sets)} series` : ''
  const kg = p.kg != null ? `${n(p.kg)} kg${p.perSide ? '/lado' : ''}` : ''
  return [head, kg].filter(Boolean).join(' · ')
}

/** Pull the numbers back out of a prescription string (null where absent). */
export function readPrescription(text: string | undefined): { reps: number | null; sets: number | null; kg: number | null } {
  const t = text ?? ''
  const num = (s: string | undefined) => (s == null ? null : Number(s.replace(/\./g, '').replace(',', '.')))
  const rs = t.match(/^(\d+(?:,\d+)?) × (\d+)/)
  const kg = t.match(/(\d+(?:[.,]\d+)?) kg/)
  return { reps: num(rs?.[1]), sets: num(rs?.[2]), kg: num(kg?.[1]) }
}

// ---- the sheet note (mirror of mergeForceNote_ / parseForceNote_ in Code.gs) ----

export const NOTE_HEAD = 'FORCE · lo que hizo'

/** 'd/m/yy' → 'YYYY-MM-DD' (notes carry the short form). */
function isoFromShort(s: string): string {
  const m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/)
  if (!m) return ''
  const y = m[3].length === 2 ? `20${m[3]}` : m[3]
  return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
}

/** Parse the FORCE block of one cell note into week entries. */
export function parseForceNote(text: string): DoneEntry[] {
  const at = text.indexOf('FORCE · ')
  if (at < 0) return []
  const out: DoneEntry[] = []
  let cur: DoneEntry | null = null
  for (const raw of text.slice(at).split('\n')) {
    const line = raw.trim()
    const m = line.match(/^Sem (\d+) · (.*)$/)
    if (m) { cur = { week: Number(m[1]), date: isoFromShort(m[2]) }; out.push(cur); continue }
    if (!cur) continue
    const f = line.match(/^(Plan|Hizo|Series|Comentario): (.*)$/)
    if (!f) continue
    const key = ({ Plan: 'plan', Hizo: 'did', Series: 'series', Comentario: 'comment' } as const)[f[1] as 'Plan']
    cur[key] = f[2]
  }
  return out
}

/** All FORCE notes of the routine, grouped by sheet row → week → entry. */
export function doneNotesByRow(notes: Array<[number, number, string]>): Map<number, Record<number, DoneEntry>> {
  const byRow = new Map<number, Record<number, DoneEntry>>()
  for (const [row, , text] of notes) {
    if (typeof text !== 'string') continue
    const rec = byRow.get(row) ?? {}
    for (const e of parseForceNote(text)) rec[e.week] = { ...rec[e.week], ...e }
    byRow.set(row, rec)
  }
  return byRow
}

// ---- the local log (instant, offline, survives until the next cycle) ------------

const KEY = 'force.doneLog'
type DoneLog = Record<string, Record<string, DoneEntry>>
const readLog = (): DoneLog => {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as DoneLog } catch { return {} }
}

/** Record (or update) this week's entry. The FIRST plan stays: once the sheet cell
 *  is overwritten, a re-read would hand us the member's own number as "the plan". */
export function recordDone(exerciseId: string, e: DoneEntry): DoneEntry {
  const log = readLog()
  const wk = String(e.week)
  const prev = log[exerciseId]?.[wk]
  const given = Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined)) as DoneEntry
  const next: DoneEntry = { ...prev, ...given, plan: prev?.plan ?? e.plan }
  if (!next.comment) delete next.comment
  if (!next.series) delete next.series
  log[exerciseId] = { ...log[exerciseId], [wk]: next }
  try { localStorage.setItem(KEY, JSON.stringify(log)) } catch { /* quota */ }
  return next
}

/** This week's entry: the sheet note (any phone) merged under the local log (this
 *  phone, maybe not synced yet). The coach's plan comes from whichever saw it first. */
export function doneFor(ex: Pick<ExerciseRow, 'id' | 'done'>, week: number): DoneEntry | undefined {
  const sheet = ex.done?.[week]
  const local = readLog()[ex.id]?.[String(week)]
  if (!sheet && !local) return undefined
  return { ...sheet, ...local, week, date: local?.date ?? sheet?.date ?? '', plan: sheet?.plan ?? local?.plan } as DoneEntry
}

/** True when the entry changed a number (not just a comment, not "same as plan"). */
export const changedNumbers = (e: DoneEntry | undefined): boolean =>
  !!e?.did && !!e.plan && e.did !== e.plan

export interface DoneRow { ex: ExerciseRow; dayLabel: string; entries: DoneEntry[] }

/** Every exercise of the plan with at least one entry, entries newest week first. */
export function allDone(routine: Routine): DoneRow[] {
  const rows: DoneRow[] = []
  const seen = new Set<string>()
  for (const day of routine.days) {
    for (const block of day.blocks) {
      for (const ex of block.exercises) {
        if (seen.has(ex.id)) continue
        seen.add(ex.id)
        const weeks = new Set<number>([
          ...Object.keys(ex.done ?? {}).map(Number),
          ...Object.keys(readLog()[ex.id] ?? {}).map(Number),
        ])
        const entries = [...weeks].map((w) => doneFor(ex, w)).filter((e): e is DoneEntry => !!e && !!(e.did || e.comment))
        if (entries.length) rows.push({ ex, dayLabel: day.label, entries: entries.sort((a, b) => b.week - a.week) })
      }
    }
  }
  return rows
}
