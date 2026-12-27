// Translate a client's edited actual (kg / reps / series) into the exact sheet
// cell overwrites needed in their routine sheet. The user chose to OVERWRITE the
// prescription cell (not append) — so this rebuilds each target cell's text,
// preserving everything we're not changing ("x lado", bands, free notes, the
// reps×sets format). Every edit also flows to the Seguimiento log (see store.ts),
// which keeps the coach's original number recoverable.
//
// Sheet layout (see parser.ts): col C(2)=reps, D(3)=series, E(4)=OBSERVACIONES.
// Week-1 values live in C/D/E; week-N values are a composite cell ("10X3 28,75kg
// x lado") in that week's "Semana N" column (WeekCell.col).

import type { ExerciseRow } from './types'
import { resolveWeek } from './week'
import { RELATIVE_LOAD } from './parser'

// `prev` = the cell text this app parsed when the routine loaded. The backend
// refuses the write if the live cell no longer matches — the coach may have
// inserted/edited rows since, which would make our row index point at a
// DIFFERENT cell and silently corrupt the plan.
// `tint` = paint the cell pale gold so the coach sees at a glance the member changed it.
export interface CellWrite { row: number; col: number; value: string; prev: string; tint?: boolean }
export interface ActualEdit { kg?: number; reps?: number; series?: number }

// default layout; a sheet with a block-code column shifts all three one to the right
// (ExerciseRow.baseCol, set by the parser)
const REPS_COL = 2
const cols = (ex: ExerciseRow) => {
  const r = ex.baseCol ?? REPS_COL
  return { reps: r, series: r + 1, obs: r + 2 }
}

// What this phone already wrote back, keyed "row:col": the text the routine on screen
// had (`from`) and what we replaced it with (`to`). A SECOND edit to the same cell must
// fingerprint against `to` (live in the sheet by then), not against the text on screen,
// or the backend refuses it.
//
// Kept in localStorage, not in memory: iOS throws the page away while the phone is
// locked, and the second edit after a relaunch went out with the old fingerprint and was
// skipped in silence. `from` guards the other side: once the screen shows anything else
// (the refreshed sheet, a coach's new number) that text is the truth and `to` is history.
const MEM_KEY = 'force.cellMemory'
interface CellMemory { plan: string; cells: Record<string, { from: string; to: string }> }
let fallback: CellMemory | null = null // private mode / tests without storage

const planKey = (): string => {
  try { return localStorage.getItem('force.planKey') ?? '' } catch { return '' }
}
function readMemory(): CellMemory {
  let mem = fallback
  try { mem = (JSON.parse(localStorage.getItem(MEM_KEY) ?? 'null') as CellMemory | null) ?? fallback } catch { /* keep fallback */ }
  // rows and columns mean nothing on another month's sheet
  return mem && mem.cells && mem.plan === planKey() ? mem : { plan: planKey(), cells: {} }
}
function writeMemory(mem: CellMemory): void {
  fallback = mem
  try { localStorage.setItem(MEM_KEY, JSON.stringify(mem)) } catch { /* no storage: this session only */ }
}

/** A fresh copy of the sheet arrived. Any cell that no longer reads what it did before
 *  our edit has moved on (our write landed, or the coach changed it), so its memory goes:
 *  kept around, a coach putting the old number BACK would look like "not landed yet". */
export function settleCellMemory(values: string[][]): void {
  const mem = readMemory()
  const cells: CellMemory['cells'] = {}
  for (const [key, c] of Object.entries(mem.cells)) {
    const [row, col] = key.split(':').map(Number)
    if (String(values[row]?.[col] ?? '').trim() === c.from.trim()) cells[key] = c
  }
  if (Object.keys(cells).length !== Object.keys(mem.cells).length) writeMemory({ ...mem, cells })
}

/** Test-only: forget the writeback memory. */
export function _resetWritebackMemory(): void {
  fallback = null
  try { localStorage.removeItem(MEM_KEY) } catch { /* no storage */ }
}

function cellWrite(row: number, col: number, value: string, parsed: string): CellWrite {
  const key = `${row}:${col}`
  const mem = readMemory()
  const known = mem.cells[key]
  const prev = known && known.from === parsed ? known.to : parsed
  writeMemory({ ...mem, cells: { ...mem.cells, [key]: { from: parsed, to: value } } })
  return { row, col, value, prev, tint: true }
}

/** "27.5" → "27,5", "30" → "30" (match the rioplatense comma the sheets use). */
export function fmtKg(n: number): string {
  return (Math.round(n * 100) / 100).toString().replace('.', ',')
}

const KG_RE = /-?\d+(?:[.,]\d+)?\s*kg/i

// a scheme to step over ("10X4"), or a load with all its numbers ("8/9kg", "10kg+9kg")
const LOAD_RE = /\d+\s*[xX×]\s*\d+|\d+(?:[.,]\d+)?(?:\s*(?:kg)?\s*(?:[-–/+]|\b[aoy]\b)\s*\d+(?:[.,]\d+)?)+\s*kg/gi

/** Replace the kg token in `text` with `kg`, or append it if there was none. */
export function replaceKg(source: string, kg: number): string {
  const token = `${fmtKg(kg)}kg`
  // "+5kg" is an increment: written as "+65kg" it would read as last week plus 65
  const text = source.replace(/(^|\s)[+↑↓]\s*(?=\d+(?:[.,]\d+)?\s*kg)/i, '$1')
  // "5kg + semana 1" is a difference: what was lifted takes the place of the whole phrase
  if (RELATIVE_LOAD.test(text)) return text.replace(RELATIVE_LOAD, token)
  // "8/9kg" done with 10 is "10kg", not "8/10kg"
  let done = false
  const ranged = text.replace(LOAD_RE, (m) => {
    if (done || /^\d+\s*[xX×]/.test(m)) return m
    done = true
    return token
  })
  if (done) return ranged
  if (KG_RE.test(text)) return text.replace(KG_RE, token)
  return text.trim() ? `${text.trim()} ${token}` : token
}

/** A cell with a load per block ("3X3 50kg + 5X1 45kg"): the edit is the heaviest one. */
function replaceTopKg(text: string, top: number, kg: number): string {
  let done = false
  return text.replace(/(\d+(?:[.,]\d+)?)\s*kg/gi, (m, n: string) => {
    if (done || parseFloat(n.replace(',', '.')) !== top) return m
    done = true
    return `${fmtKg(kg)}kg`
  })
}

/**
 * Build the cell overwrites for one edit, for the week being trained. Mirrors
 * `resolveWeek` (src/lib/week.ts): each field is written wherever the effective
 * prescription is READ from — the "Semana N" cell when that cell carries the
 * field, otherwise the base reps/series/OBSERVACIONES cell.
 *
 * A week with NO cell of its own (blank, or "Mismo semana ant.") used to be skipped,
 * so most edits never reached the sheet. Now that week's own "Semana N" cell is
 * filled with the full prescription as done ("10X3 27,5kg x lado") — the edit lands
 * on THAT week only, never on the earlier week it was repeating. Later blank weeks
 * then carry it forward, which Matías chose (Dec 2026): progress from what was done.
 * A week past the last "Semana N" column has no cell at all → nothing is written
 * (the edit still reaches the coach as the name-cell note).
 */
export function buildCellWrites(ex: ExerciseRow, week: number, edit: ActualEdit): CellWrite[] {
  const w = week > 1 ? ex.weeks[week] : undefined
  if (week > 1 && (!w || w.inherit)) return fillWeekCell(ex, week, edit, w?.raw ?? '')
  // a non-linear scheme ("3X1+2X3") can't take new reps/series without destroying
  // it; its weight is still safe to rewrite.
  if (w && w.complex) {
    if (edit.kg == null || w.col < 0) return []
    const v = w.planKg ? replaceTopKg(w.raw, Math.max(...w.planKg), edit.kg) : replaceKg(w.raw, edit.kg)
    return v === w.raw ? [] : [cellWrite(ex.row, w.col, v, w.raw)]
  }
  if (!w && ex.plan && ex.plan.length) {
    // base row is a non-linear per-series plan ("3X2+2X2") — overwriting reps/series
    // would destroy the scheme; only kg is safe to rewrite.
    const writes: CellWrite[] = []
    if (edit.kg != null) writes.push(cellWrite(ex.row, cols(ex).obs, replaceKg(ex.raw.obs, edit.kg), ex.raw.obs))
    return writes
  }
  const writes: CellWrite[] = []
  const hasWeekCol = !!w && w.col >= 0

  // The composite "Semana N" cell only owns a field when that field is present in
  // it; otherwise the value comes from the base row (same rule as resolveWeek).
  let cell = w ? w.raw : ''
  let touched = false
  if (edit.reps != null && w && w.reps != null) { cell = cell.replace(/^(\s*)\d+(\s*[xX])/, `$1${edit.reps}$2`); touched = true }
  if (edit.series != null && w && w.sets != null) { cell = cell.replace(/([xX]\s*)\d+/, `$1${edit.series}`); touched = true }
  if (edit.kg != null && w && w.load != null) { cell = replaceKg(cell, edit.kg); touched = true }
  if (hasWeekCol && touched && cell !== w!.raw) writes.push(cellWrite(ex.row, w!.col, cell, w!.raw))

  // Fields not owned by the week cell fall back to the base reps/series/OBS cells.
  const c = cols(ex)
  if (edit.reps != null && !(w && w.reps != null)) writes.push(cellWrite(ex.row, c.reps, String(edit.reps), ex.raw.reps))
  if (edit.series != null && ex.setOrdinal == null && !(w && w.sets != null)) writes.push(cellWrite(ex.row, c.series, String(edit.series), ex.raw.series))
  if (edit.kg != null && !(w && w.load != null)) writes.push(cellWrite(ex.row, c.obs, replaceKg(ex.raw.obs, edit.kg), ex.raw.obs))
  return writes
}

/** Write the whole week-as-done into that week's own (blank / "Mismo…") cell. */
function fillWeekCell(ex: ExerciseRow, week: number, edit: ActualEdit, prevRaw: string): CellWrite[] {
  const col = ex.weekCols?.[week]
  if (col == null || col < 0 || ex.setOrdinal != null) return []
  const r = resolveWeek(ex, week)
  if (r.timeSec != null) return [] // a timed HIIT slot: nothing a member edits here
  if (r.planKg) return [] // two loads in one cell can't be rebuilt from one number: the coach's note tells it
  const kg = edit.kg ?? r.load.value
  const kgTok = kg != null ? ` ${fmtKg(kg)}kg${r.load.perSide ? ' x lado' : ''}` : ''
  let value: string
  if (r.plan && r.plan.length) {
    // the repeated scheme stays; only the weight can change
    if (edit.kg == null) return []
    value = replaceKg(r.complexRaw ?? ex.raw.series ?? '', edit.kg)
  } else {
    const reps = edit.reps ?? r.reps
    const sets = edit.series ?? r.sets
    if (reps == null || sets == null) return []
    value = `${reps}X${sets}${kgTok}${r.load.band && kg == null ? ` ${r.load.band}` : ''}`
  }
  return value.trim() ? [cellWrite(ex.row, col, value.trim(), prevRaw)] : []
}

/** Where the "lo que hizo" note hangs: the exercise's name cell (one note per lift,
 *  holding every week). `prev` guards against the coach having moved rows since. */
export function noteTarget(ex: ExerciseRow): { row: number; col: number; prev: string } {
  return { row: ex.row, col: ex.nameCol ?? 1, prev: ex.raw.exercise }
}
