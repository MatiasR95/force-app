// "Tu historia": every lift the member trains, by NAME, across cycles.
//
// "La vez pasada" is keyed by a position in the plan ("d1-1-x3") and is wiped when the
// coach loads the next month, so on the first day of a cycle — the day a member most
// needs to know what they were lifting — the app had nothing to say. This log is keyed
// by the lift itself: a new plan, another day or another slot all add to the same story.
//
// Local and small: one line per lift per day ([kg, reps] of each series, kg as written
// in the sheet), the last MAX_DAYS of each. resetForNewRoutine never touches it.

import type { ExerciseRow, Routine } from './types'
import { deburr } from './normalize'
import { epley1RM, recordKg } from './records'
import { detectImpl } from './exerciseMotion'
import { getLastDone, localDate, type LastDone, type SetActual } from './store'
import { doneFor, readPrescription } from './done'
import { entryKind } from './adjust'
import { liftOfWeek } from './week'

export type LiftSet = [kg: number | null, reps: number | null]
export interface LiftDay {
  d: string        // local YYYY-MM-DD
  x: string        // the row it was trained on (one lift can sit in two places of a day)
  s: LiftSet[]     // each series, as written (per side when `side`)
  side?: 1
  how?: string     // the coach's instruction that day ("Tempo 3″"): a different effort
}
/** One lift: its name as last written by the coach, and its days, oldest first. */
export interface LiftHist { n: string; l: LiftDay[] }

const KEY = 'force.liftLog'
const SEEDED = 'force.liftLogSeeded'
const MAX_DAYS = 26   // half a year of a lift trained every week
const MAX_LIFTS = 140

type Log = Record<string, LiftHist>
function readLog(): Log {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}') as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Log) : {}
  } catch { return {} }
}
function writeLog(log: Log): void {
  const keys = Object.keys(log)
  if (keys.length > MAX_LIFTS) {
    const last = (k: string) => log[k].l[log[k].l.length - 1]?.d ?? ''
    for (const k of keys.sort((a, b) => (last(a) < last(b) ? -1 : 1)).slice(0, keys.length - MAX_LIFTS)) delete log[k]
  }
  try { localStorage.setItem(KEY, JSON.stringify(log)) } catch { /* quota */ }
}

/** The lift's identity: its name without case, accents, punctuation or tempo digits.
 *  Anything else the coach writes ("+ 2¨", "High Bar", "Mancuernas") makes it another lift. */
export const liftKey = (name: string): string =>
  deburr(name).replace(/\btempo\s*\d\s*:\s*\d\s*:\s*\d/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

export function liftHist(name: string): LiftHist | null {
  const h = readLog()[liftKey(name)]
  return h?.l?.length ? h : null
}

/** Every lift with history, the most recently trained first. */
export function allLifts(): LiftHist[] {
  return Object.values(readLog()).filter((h) => h?.l?.length)
    .sort((a, b) => b.l[b.l.length - 1].d.localeCompare(a.l[a.l.length - 1].d)) // same day: in the order they were done
}

const isSet = (s: LiftSet) => s[0] != null || s[1] != null

/** Write one day of a lift. The same row on the same day is replaced (a weight fixed
 *  after closing the lift); two rows of the same lift keep the heavier one. */
export function logLift(name: string, day: LiftDay): void {
  const key = liftKey(name)
  const s = day.s.filter(isSet)
  if (!key || !s.length) return
  const log = readLog()
  const h = log[key] ?? { n: name, l: [] }
  const at = h.l.findIndex((e) => e.d === day.d)
  if (at >= 0) {
    if (h.l[at].x !== day.x && !heavier(top({ ...day, s }), top(h.l[at]))) return
    h.l.splice(at, 1)
  }
  h.l.push({ ...day, s })
  h.l.sort((a, b) => (a.d < b.d ? -1 : 1))
  h.n = name
  h.l = h.l.slice(-MAX_DAYS)
  log[key] = h
  writeLog(log)
}

/** What this row logged on a day, taken back: the series was unmarked, or the lift was
 *  swapped for another one after all. Under any name, since the swap changes it. */
export function unlogLift(exId: string, date = localDate(), except?: string): void {
  const log = readLog()
  const keep = except ? liftKey(except) : null
  let hit = false
  for (const [k, h] of Object.entries(log)) {
    if (k === keep) continue
    const l = h.l.filter((e) => !(e.d === date && e.x === exId))
    if (l.length === h.l.length) continue
    hit = true
    if (l.length) h.l = l; else delete log[k]
  }
  if (hit) writeLog(log)
}

// ---- reading a day ------------------------------------------------------------------

const heavier = (a: LiftSet, b: LiftSet): boolean =>
  (a[0] ?? -1) > (b[0] ?? -1) || ((a[0] ?? -1) === (b[0] ?? -1) && (a[1] ?? 0) > (b[1] ?? 0))

/** The top series: the heaviest, and at the same weight the one with more reps. */
export const top = (day: LiftDay): LiftSet => day.s.reduce((b, s) => (heavier(s, b) ? s : b))

/** The last day this lift was trained before `before` (default: today). */
export function lastDayOf(name: string, before = localDate()): LiftDay | null {
  const l = liftHist(name)?.l ?? []
  for (let i = l.length - 1; i >= 0; i--) if (l[i].d < before) return l[i]
  return null
}

/** Last time in this slot of the plan, or — first time the slot is trained this cycle —
 *  the last time this lift was trained anywhere. */
export function lastTimeOf(ex: Pick<ExerciseRow, 'id' | 'name'>): LastDone | undefined {
  const here = getLastDone(ex.id)
  if (here && (!here.n || liftKey(here.n) === liftKey(ex.name))) return here
  const day = lastDayOf(ex.name)
  if (!day) return undefined
  const [kg, reps] = top(day)
  return {
    kg, reps, perSide: !!day.side, date: day.d,
    perSet: Object.fromEntries(day.s.map((s, i): [string, SetActual] => [String(i), { ...(s[0] != null ? { kg: s[0] } : {}), ...(s[1] != null ? { reps: s[1] } : {}) }])),
  }
}

/** One scale for the whole history. Coaches switch between "80 kg" and "30 kg x lado"
 *  from one plan to the next; days that disagree are compared by their total. */
export type Unit = 'kg' | 'lado' | 'total'
export function unitOf(h: LiftHist): Unit {
  const kg = h.l.filter((e) => e.s.some((s) => s[0] != null))
  if (kg.every((e) => !e.side)) return 'kg'
  return kg.every((e) => e.side) ? 'lado' : 'total'
}
const isBar = (h: LiftHist) => detectImpl(h.n) === 'barbell'
export const inUnit = (h: LiftHist, e: LiftDay, kg: number, u = unitOf(h)): number =>
  (u === 'total' ? recordKg(kg, !!e.side, isBar(h)) : kg)

export interface Best { kg: number; reps: number; d: string }
/** Their best series, one per rep range: each is beaten by no other in BOTH weight and
 *  reps ("85 × 3", "80 × 5", "70 × 10"). Heaviest first. */
export function bestSeries(h: LiftHist): Best[] {
  const u = unitOf(h)
  const all: Best[] = h.l.flatMap((e) => e.s.flatMap(([kg, reps]) => (kg != null && kg > 0 && reps ? [{ kg: inUnit(h, e, kg, u), reps, d: e.d }] : [])))
  const out: Best[] = []
  for (const s of all.sort((a, b) => b.kg - a.kg || b.reps - a.reps || (a.d < b.d ? -1 : 1))) {
    if (!out.length || s.reps > out[out.length - 1].reps) out.push(s)
  }
  return out
}

export type Metric = 'fuerza' | 'kg' | 'reps'
export interface Point { day: LiftDay; v: number }
/**
 * The line worth drawing. With weight and up to 10 reps, estimated strength (Epley): it
 * moves when the weight OR the reps go up, which is how a coach progresses. Above 10 reps
 * the estimate stops meaning much, so the weight itself; without weight, the reps.
 */
export function trend(h: LiftHist): { metric: Metric; points: Point[] } {
  const u = unitOf(h)
  const loaded = h.l.filter((e) => (top(e)[0] ?? 0) > 0)
  if (loaded.length >= Math.max(1, h.l.length / 2)) {
    const low = loaded.every((e) => { const r = top(e)[1]; return r != null && r > 0 && r <= 10 })
    if (low && detectImpl(h.n) !== 'bodyweight') {
      return { metric: 'fuerza', points: loaded.map((day) => ({ day, v: Math.max(...day.s.map(([kg, r]) => strength(h, day, kg, r))) })) }
    }
    return { metric: 'kg', points: loaded.map((day) => ({ day, v: inUnit(h, day, top(day)[0]!, u) })) }
  }
  return { metric: 'reps', points: h.l.flatMap((day) => { const r = Math.max(0, ...day.s.map((s) => s[1] ?? 0)); return r ? [{ day, v: r }] : [] }) }
}
/** Estimated 1RM of one series: the bar's total for a barbell, else in the unit written. */
function strength(h: LiftHist, e: LiftDay, kg: number | null, reps: number | null): number {
  if (!kg || !reps) return 0
  return epley1RM(isBar(h) ? recordKg(kg, !!e.side, true) : inUnit(h, e, kg), Math.min(reps, 10))
}
/** What the strength number counts: "kg" (the loaded bar) or "kg/lado" (one dumbbell). */
export const strengthUnit = (h: LiftHist): string => (!isBar(h) && unitOf(h) === 'lado' ? 'kg/lado' : 'kg')

// ---- today against last time --------------------------------------------------------

export interface Gain { name: string; from: LiftSet; to: LiftSet; side: boolean; fromDate: string }
/** What `date` improved over the lift's previous day: more weight, or the same weight for
 *  more reps. Null when it didn't, or when the two days aren't comparable. */
export function gainOn(name: string, date = localDate()): Gain | null {
  const now = liftHist(name)?.l.find((e) => e.d === date)
  const prev = lastDayOf(name, date)
  if (!now || !prev || !!now.side !== !!prev.side || (now.how ?? '') !== (prev.how ?? '')) return null
  const a = top(prev), b = top(now)
  const up = a[0] != null && b[0] != null
    ? b[0] > a[0] || (b[0] === a[0] && (b[1] ?? 0) > (a[1] ?? 0))
    : a[0] == null && b[0] == null && (b[1] ?? 0) > (a[1] ?? 0) && (a[1] ?? 0) > 0
  return up ? { name, from: a, to: b, side: !!now.side, fromDate: prev.d } : null
}

// ---- first run ----------------------------------------------------------------------

/** "1ª 100×4 · 2ª 105×3" → the series behind an entry of "lo que hiciste". */
function seriesFrom(text: string | undefined): LiftSet[] {
  const num = (s: string) => (s === '—' ? null : Number(s.replace(/\./g, '').replace(',', '.')))
  return [...(text ?? '').matchAll(/\d+ª ([\d.,]+|—)×([\d.,]+|—)/g)].map((m): LiftSet => [num(m[1]), num(m[2])])
}

/**
 * Start the history with what this phone (or, on a new one, the coach's sheet) already
 * knows, so it isn't empty the day it arrives: each lift's last time and the weeks with
 * an entry in "lo que hiciste". Runs once.
 */
export function seedLiftLog(routine: Pick<Routine, 'days' | 'totalWeeks'>): void {
  try { if (localStorage.getItem(SEEDED) != null) return; localStorage.setItem(SEEDED, '1') } catch { return }
  for (const day of routine.days) for (const b of day.blocks) {
    if (b.tag === 'warmup' || b.tag === 'ramp') continue
    for (const ex of b.exercises) {
      if (ex.isWarmupRamp) continue
      for (let w = 1; w <= Math.max(1, routine.totalWeeks || 1); w++) {
        const e = doneFor(ex, w)
        if (!e?.did || !e.date || entryKind(e.did)) continue
        const p = readPrescription(e.did)
        const own = seriesFrom(e.series)
        logLift(liftOfWeek(ex, w).name, {
          d: e.date, x: ex.id, s: own.length ? own : Array.from({ length: Math.min(12, Math.max(1, p.sets ?? 1)) }, (): LiftSet => [p.kg, p.reps]),
          ...(/\/lado/.test(e.did) ? { side: 1 as const } : {}),
        })
      }
      // which week that "last time" was isn't stored: skip lifts a variation week swaps
      const last = getLastDone(ex.id)
      if (last?.date && !last.n && !Object.values(ex.weeks).some((c) => c?.name)) {
        const per = Object.values(last.perSet ?? {}).map((s): LiftSet => [s.kg ?? null, s.reps ?? null])
        logLift(ex.name, { d: last.date, x: ex.id, s: per.length ? per : [[last.kg, last.reps]], ...(last.perSide ? { side: 1 as const } : {}) })
      }
    }
  }
}
