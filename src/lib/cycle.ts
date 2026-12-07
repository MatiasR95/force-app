import type { ExerciseRow, Routine, RoutineDay } from './types'
import { resolveWeek, liftOfWeek } from './week'
import { setsReps } from '../components/TechniqueChips'

// PLAN · "Pronóstico del ciclo". Pure helpers that read the coach's plan as a
// forecast: what kind of week each one is (and its work in numbers), what changes
// from one week to the next, and which calendar days each plan week covers.
// Nothing here touches storage — the screen passes sessions/dates in.

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()

/** The day's headline row: its Big One, else the first loaded working lift. */
export function headlineRow(day: RoutineDay): ExerciseRow | null {
  const big = day.blocks.find((b) => b.tag === 'big' && b.exercises.length)?.exercises[0]
  if (big) return big
  const work = day.blocks
    .filter((b) => b.tag !== 'warmup' && b.tag !== 'ramp')
    .flatMap((b) => b.exercises)
    .filter((e) => !e.isWarmupRamp)
  return work.find((e) => e.load.value != null) ?? work[0] ?? null
}

// ---- the week in numbers ----------------------------------------------------------
// Progress isn't only "more kilos". A week can add reps at the same weight, add a
// series, or trade reps for load. So the week is read on three axes that together
// make up the work: how many SERIES, how many REPETITIONS, and the CARGA MEDIA
// (kg per repetition, weighted by reps, numbers as the coach wrote them).

export interface WeekTotals {
  series: number
  reps: number
  load: number | null // kg per rep over the loaded reps; null when nothing carries kg
}

/** `part`: 'main' = the Big One blocks only, 'rest' = everything else that's work. */
export function weekTotals(routine: Routine, w: number, dayIdx?: number, part?: 'main' | 'rest'): WeekTotals {
  let series = 0, reps = 0, kgReps = 0, loaded = 0
  routine.days.forEach((day, i) => {
    if (dayIdx != null && i !== dayIdx) return
    for (const b of day.blocks) {
      if (b.tag === 'warmup' || b.tag === 'ramp') continue
      if (part && (b.tag === 'big') !== (part === 'main')) continue
      for (const row of b.exercises) {
        if (row.isWarmupRamp) continue
        const r = resolveWeek(row, w)
        const sets = r.plan?.length || r.sets || 1
        series += sets
        if (r.timeSec != null) continue
        const n = r.plan?.length ? r.plan.reduce((x, y) => x + y, 0) : (r.reps ?? 0) * sets
        if (!n) continue
        reps += n
        if (r.load.value != null) { kgReps += r.load.value * n; loaded += n }
      }
    }
  })
  return { series, reps, load: loaded ? kgReps / loaded : null }
}

export type FocusKind =
  | 'base' | 'carga' | 'volumen' | 'intensidad' | 'exigente' | 'descarga' | 'liviana' | 'variacion' | 'retoma' | 'repite' | 'ajuste'

export interface WeekFocus {
  kind: FocusKind
  title: string
  line: string
  now: WeekTotals       // the whole week
  prev: WeekTotals | null
  main: WeekTotals      // the Big One work only (its load is the week's intensity)
  mainPrev: WeekTotals | null
  changes: Change[]
}

const TITLE: Record<FocusKind, string> = {
  base: 'La base', carga: 'Más peso', volumen: 'Más volumen', intensidad: 'Intensidad', exigente: 'Exigente', descarga: 'Descarga',
  liviana: 'Más liviana', variacion: 'Variación', retoma: 'Retoma', repite: 'Repite', ajuste: 'Ajuste',
}
// how the work moved, said the way a coach would ("más repeticiones con el mismo peso")
const PHRASE: Partial<Record<FocusKind, string>> = {
  carga: 'mismas repeticiones con más peso',
  volumen: 'más repeticiones con el mismo peso',
  intensidad: 'más peso y menos repeticiones',
  exigente: 'más peso y también más repeticiones',
  descarga: 'menos peso y menos repeticiones, para recuperar',
  liviana: 'menos repeticiones con el mismo peso',
}

export const FOCUS_SHORT: Record<FocusKind, string> = {
  base: 'Base', carga: 'Más peso', volumen: 'Volumen', intensidad: 'Intensidad', exigente: 'Exigente', descarga: 'Descarga',
  liviana: 'Liviana', variacion: 'Variación', retoma: 'Retoma', repite: 'Repite', ajuste: 'Ajuste',
}

/** How one slice of the work moved against the week before. 'repite' = it didn't. */
function classify(now: WeekTotals, prev: WeekTotals): FocusKind {
  const T = 0.02
  const rel = (a: number | null, b: number | null) => (a != null && b ? a / b - 1 : 0)
  const r = rel(now.reps, prev.reps), l = rel(now.load, prev.load)
  const up = (x: number) => x > T, down = (x: number) => x < -T
  if (up(l) && down(r)) return 'intensidad'
  if (up(l) && up(r)) return 'exigente'
  if (up(l)) return 'carga'
  if (up(r)) return 'volumen'
  if (down(r) && down(l)) return 'descarga'
  if (down(r)) return 'liviana'
  if (down(l)) return 'descarga'
  return 'repite'
}

/**
 * What kind of week `w` is. The Big One and the rest are read apart: a week where
 * the main lift gets heavier for fewer reps while the accessories gain a series is an
 * intensity week for the lift that matters, not "more volume" on a blended average.
 */
export function weekFocus(routine: Routine, w: number): WeekFocus {
  const now = weekTotals(routine, w)
  const main = weekTotals(routine, w, undefined, 'main')
  const changes = weekChanges(routine, w)
  const done = (kind: FocusKind, line: string, prev: WeekTotals | null, mainPrev: WeekTotals | null): WeekFocus =>
    ({ kind, title: TITLE[kind], line, now, prev, main, mainPrev, changes })
  if (w <= 1) return done('base', 'Primera semana del ciclo. Todo lo que viene se arma sobre esta.', null, null)
  const prev = weekTotals(routine, w - 1)
  const mainPrev = weekTotals(routine, w - 1, undefined, 'main')
  const swaps = changes.filter((c) => c.kind === 'swap').length
  if (swaps >= 2) return done('variacion', `Cambian ${swaps} ejercicios por esta semana. Mismo objetivo, otro estímulo.`, prev, mainPrev)
  if (changes.filter((c) => c.kind === 'back').length >= 2) return done('retoma', 'Vuelven los ejercicios de siempre después de la variación.', prev, mainPrev)
  if (!changes.length) return done('repite', 'Igual que la semana pasada. La idea es que esta vez te salga más fácil.', prev, mainPrev)
  const mk = main.reps || mainPrev.reps ? classify(main, mainPrev) : 'repite'
  const rk = classify(weekTotals(routine, w, undefined, 'rest'), weekTotals(routine, w - 1, undefined, 'rest'))
  const parts: string[] = []
  if (PHRASE[mk]) parts.push(`${main.reps ? 'Big One' : 'Ejercicios'}: ${PHRASE[mk]}.`)
  if (PHRASE[rk]) parts.push(`${main.reps ? 'Accesorios' : 'Ejercicios'}: ${PHRASE[rk]}.`)
  const kind: FocusKind = mk !== 'repite' ? mk : rk !== 'repite' ? rk : swaps ? 'variacion' : 'ajuste'
  if (kind === 'volumen' && parts.length === 1) parts.push('También es progresar.')
  const line = parts.join(' ') || (swaps ? 'Cambia un ejercicio esta semana; el resto sigue igual.' : 'Cambian detalles en algunos ejercicios; el trabajo se mantiene.')
  return done(kind, line, prev, mainPrev)
}

// ---- what changes from one week to the next ----------------------------------

export type ChangeKind = 'up' | 'down' | 'vol' | 'swap' | 'back'
export interface Change { name: string; from: string; to: string; kind: ChangeKind; detail?: string }


const kgText = (v: number | null, perSide: boolean) =>
  v == null ? '' : `${v.toLocaleString('es-AR')} kg${perSide ? ' /lado' : ''}`

/** Every working exercise of every day, w-1 → w. Duplicates (same lift, same move) fold. */
export function weekChanges(routine: Routine, w: number): Change[] {
  if (w <= 1) return []
  const out: Change[] = []
  const keys = new Set<string>()
  for (const day of routine.days) {
    for (const b of day.blocks) {
      if (b.tag === 'warmup' || b.tag === 'ramp') continue
      for (const row of b.exercises) {
        if (row.isWarmupRamp) continue
        const a = resolveWeek(row, w - 1), z = resolveWeek(row, w)
        const an = clean(liftOfWeek(row, w - 1).name), zn = clean(liftOfWeek(row, w).name)
        let c: Change | null = null
        if (an !== zn) {
          c = z.substitution && !z.variant
            ? { name: clean(row.name), from: an, to: zn, kind: 'swap' }
            : a.substitution && !a.variant
              ? { name: zn, from: an, to: zn, kind: 'back' }
              : { name: zn, from: an, to: zn, kind: 'swap' }
        } else {
          const ak = a.load.value, zk = z.load.value
          const ad = setsReps(row, w - 1), zd = setsReps(row, w)
          if (ak != null && zk != null && ak !== zk) {
            c = { name: zn, from: ak.toLocaleString('es-AR'), to: kgText(zk, z.load.perSide), kind: zk > ak ? 'up' : 'down' }
            if (ad !== zd) c.detail = `${ad} → ${zd}`
          } else if (ad !== zd) {
            c = { name: zn, from: ad, to: zd, kind: 'vol' }
          } else if (a.load.band !== z.load.band && (a.load.band || z.load.band)) {
            c = { name: zn, from: a.load.band || '—', to: z.load.band || '—', kind: 'vol' }
          }
        }
        if (!c) continue
        const k = `${c.name}|${c.from}|${c.to}`
        if (keys.has(k)) continue
        keys.add(k)
        out.push(c)
      }
    }
  }
  // the headline: swaps first, then loads, then volume
  const rank: Record<ChangeKind, number> = { swap: 0, back: 1, up: 2, down: 3, vol: 4 }
  return out.sort((x, y) => rank[x.kind] - rank[y.kind])
}

// ---- calendar ---------------------------------------------------------------------

const DAY = 86_400_000
const atNoon = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1, 12) }

/**
 * The calendar days plan week `w` covers. The member's current week is the one that
 * holds today; its first day follows the cycle's own weekday (the anchor date or the
 * sheet's start date), Monday when neither is known. Other weeks step 7 days from it.
 */
export function weekRange(w: number, currentWk: number, todayISO: string, phase: Date | null): { start: Date; end: Date } {
  const today = atNoon(todayISO)
  let start: Date
  if (phase) {
    const p = new Date(phase.getFullYear(), phase.getMonth(), phase.getDate(), 12)
    const off = ((Math.round((today.getTime() - p.getTime()) / DAY) % 7) + 7) % 7
    start = new Date(today.getTime() - off * DAY)
  } else {
    const off = (today.getDay() + 6) % 7 // Monday-based
    start = new Date(today.getTime() - off * DAY)
  }
  const s = new Date(start.getTime() + (w - currentWk) * 7 * DAY)
  return { start: s, end: new Date(s.getTime() + 6 * DAY) }
}

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
/** "14–20 dic" · "28 dic – 3 ene" */
export function fmtRange(r: { start: Date; end: Date }): string {
  const a = r.start, b = r.end
  return a.getMonth() === b.getMonth()
    ? `${a.getDate()}–${b.getDate()} ${MES[b.getMonth()]}`
    : `${a.getDate()} ${MES[a.getMonth()]} – ${b.getDate()} ${MES[b.getMonth()]}`
}
export const fmtDay = (d: Date) => `${d.getDate()} ${MES[d.getMonth()]}`

// ---- the season, inside a week ----------------------------------------------------

export type FiestaTag = 'arbolito' | 'navidad' | 'anio' | 'reyes'
export const FIESTA_LABEL: Record<FiestaTag, string> = { arbolito: 'Arbolito', navidad: 'Navidad', anio: 'Año nuevo', reyes: 'Reyes' }

/** The Christmas stops a week runs through (Dec 8, Dec 24–25, Dec 31–Jan 1, Jan 6). */
export function fiestasIn(r: { start: Date; end: Date }): FiestaTag[] {
  const hit = (m: number, d: number) => {
    for (const y of new Set([r.start.getFullYear(), r.end.getFullYear()])) {
      const t = new Date(y, m - 1, d, 12).getTime()
      if (t >= r.start.getTime() - DAY / 2 && t <= r.end.getTime() + DAY / 2) return true
    }
    return false
  }
  const out: FiestaTag[] = []
  if (hit(12, 8)) out.push('arbolito')
  if (hit(12, 24) || hit(12, 25)) out.push('navidad')
  if (hit(12, 31) || hit(1, 1)) out.push('anio')
  if (hit(1, 6)) out.push('reyes')
  return out
}
