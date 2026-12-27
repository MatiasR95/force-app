import type { ExerciseRow, Block, Load, Routine, Technique, WeekCell } from './types'
import { getStartWeek, localDate, getSessions, getCycleBaseline, getStartDay, getStartDayAfter } from './store'
import { isHangingLoad } from './plates'
import { parseStartDate, planStartRaw } from './planStart'
import { slugify, classifyPattern, deburr } from './normalize'
import { expandPulled, currentRotation } from './pull'

// Resolve an exercise's effective prescription for a given week. Week 1 = base
// fields; weeks 2+ use the "Semana N" override, falling back to base where the
// override is blank.

export interface Resolved {
  reps: number | null
  sets: number | null
  repsRaw: string
  setsRaw: string
  load: Load
  complexRaw: string | null // set when the week cell couldn't be split (show as-is)
  plan: number[] | null     // non-linear per-series reps ("4X1+3X3" → [4,3,3,3])
  planKg: number[] | null   // …and the load of each one, when the coach split it ("3X3 50kg + 5X1 45kg")
  specs: Technique[]        // how to do it THIS week, from the week cell ("Tempo 3¨", "c/1¨")
  timeSec: number | null    // HIIT/timed work-time in seconds for this week ("25¨X4" → 25)
  name: string              // the lift to train THIS week (a variation week swaps it)
  slug: string              // media/animation key for `name`
  substitution: boolean     // true when the coach swapped the lift for this week only
  variant: boolean          // the swap is the SAME lift with another implement/range ("… Mancuernas")
}

/** "+5kg" / "↑2,5kg" in a week cell means "last week's weight PLUS that", not 5 kg. */
function mergeLoad(w: WeekCell, prev: Resolved): Load {
  const l = w.load
  if (!l) return prev.load
  if (l.none) return l // "sin carga": the weight comes off, it isn't last week's
  // The cell names no weight and no band — it prescribes reps/series only ("2X4 ↑kg
  // x lado", "6X4"). Keep last week's weight instead of blanking it: showing "—" for
  // a lift the member has been loading all cycle is worse than repeating the weight.
  if (l.value == null && !l.band && !l.label) return prev.load
  if (!l.delta || l.value == null) return l
  if (prev.load.value == null) return { ...l, delta: false } // nothing to add to
  return { ...l, shown: undefined, value: prev.load.value + l.value, perSide: l.perSide || prev.load.perSide, delta: false }
}

// Merge one "Semana N" cell onto the previous week's resolved prescription.
function applyCell(w: WeekCell, prev: Resolved): Resolved {
  if (w.inherit) return prev // "Mismo semana ant."
  // a cell of its own says how THIS week goes: last week's tempo doesn't stick to it
  // (a blank week repeats the previous one whole, tempo included)
  const specs = w.specs ?? []
  if (w.complex) {
    // a non-linear per-series plan ("4X1+3X3"): the series count IS the plan length,
    // and the raw scheme stays as the label. (timeSec carries through via ...prev.)
    if (w.plan && w.plan.length) {
      return { ...prev, specs, sets: w.plan.length, plan: w.plan, planKg: w.planKg ?? null, load: mergeLoad(w, prev),
        // with a load per series the scheme reads on its own: "3 × 3 + 5 × 1", then the kilos
        complexRaw: w.planKg ? groupPlan(w.plan, w.planKg) : w.raw }
    }
    return { ...prev, specs, planKg: null, sets: w.sets ?? prev.sets, load: mergeLoad(w, prev), complexRaw: w.raw }
  }
  // a partial cell (e.g. "5X4" with no weight) inherits the missing fields from
  // the previous week, per the repeat-previous rule.
  return {
    // a labelled target ("6+6", "10 + 5″") is the week's reps even without one number
    reps: w.repsRaw != null ? w.reps : (w.reps ?? prev.reps),
    sets: w.sets ?? prev.sets,
    repsRaw: w.repsRaw ?? (w.reps != null ? String(w.reps) : prev.repsRaw),
    setsRaw: w.sets != null ? String(w.sets) : prev.setsRaw,
    load: mergeLoad(w, prev),
    complexRaw: null,
    plan: null, planKg: null, specs,
    // a timed HIIT override ("25¨X4") carries new seconds; a plain cell inherits.
    // …and a reps prescription ends a timed one ("15X3 Swing" after "17¨X4" iso weeks)
    timeSec: w.timeSec ?? (w.reps != null || w.repsRaw != null ? null : prev.timeSec),
    name: prev.name, slug: prev.slug, substitution: prev.substitution, variant: prev.variant,
  }
}

/** [3,3,3,5] at [50,50,50,45] → "3 × 3 + 5 × 1": consecutive equal series, folded. */
function groupPlan(plan: number[], kg?: number[]): string {
  const groups: Array<[number, number, number | undefined]> = []
  plan.forEach((r, i) => {
    const last = groups[groups.length - 1]
    if (last && last[0] === r && last[2] === kg?.[i]) last[1]++
    else groups.push([r, 1, kg?.[i]])
  })
  return groups.map(([r, n]) => `${r} × ${n}`).join(' + ')
}

/** The label of a base per-series plan: the coach's own scheme when one column holds
 *  it ("3X2+2X2", "10-10-8-8"); for the paired-columns notation (REPS "2 / 3", SERIES
 *  "3 / 2") neither column reads alone, so it is spelled out: "2 × 3 + 3 × 2". */
function planLabel(ex: ExerciseRow): string {
  const own = [ex.raw.series, ex.raw.reps].find((v) => /\d\s*[xX]\s*\d|\d\s*-\s*\d/.test(v))
  if (own) return own
  return groupPlan(ex.plan ?? [])
}

/**
 * The BASE progression at `week` — the chain a blank cell inherits from.
 * Substitution weeks are deliberately skipped: when a coach swaps the lift for one
 * variation week (Matias's plan does it every 4th week) and leaves the following
 * weeks blank, those blanks mean "resume the normal progression", not "keep doing
 * the variation forever". Vetted with the S&C coach.
 */
function carryTo(ex: ExerciseRow, week: number): Resolved {
  const base: Resolved = {
    reps: ex.reps, sets: ex.sets, repsRaw: ex.repsRaw, setsRaw: ex.setsRaw,
    load: ex.load,
    complexRaw: ex.plan && ex.plan.length ? planLabel(ex) : null,
    plan: ex.plan ?? null, planKg: null, specs: [],
    timeSec: ex.timeSec,
    name: ex.name, slug: ex.slug, substitution: false, variant: false,
  }
  if (week <= 1) {
    // some coaches put week 1 in an explicit "Semana 1" column instead of the
    // base cells — honor it so week 1 isn't read from blank base columns.
    const w1 = ex.weeks[1]
    return w1 && !w1.name ? applyCell(w1, base) : base
  }
  const w = ex.weeks[week]
  // GYM RULE: a blank/missing week cell means "repeat the PREVIOUS week" (load,
  // series and reps) — not "fall back to week 1". So weeks past the last defined
  // column (e.g. weeks 4–8 of an 8-week plan that only lists Semana 2/3) inherit
  // the last week that WAS defined, walking back one week at a time.
  if (!w) return carryTo(ex, week - 1)
  // "Mismo semana 4" repeats THAT week, not simply the one before this cell.
  if (w.inherit && w.inheritFrom) return carryTo(ex, w.inheritFrom)
  // A substitution week is skipped so the weeks after it resume the base lift's
  // progression — but only when it carries its OWN load (kg or a band colour: the
  // "Búlgaras Naranjas" week must not leave the Hatfield squat on an orange band).
  // If it carries none (or if the swap was a misread), dropping it would strand later
  // weeks on an older, lighter load, so the prescription still flows through.
  const ownLoad = w.load != null && (w.load.value != null || !!w.load.band || !!w.load.label)
  if (w.name && !w.variant && ownLoad) return carryTo(ex, week - 1)
  const prev = carryTo(ex, week - 1)
  if (w.variation && isVariationOnly(w, prev)) return prev
  return applyCell(w, prev)
}

/**
 * Inside a whole-plan variation week (see `markVariationWeeks` in parser.ts), which
 * cells belong to THAT week only. Real case, Matias: S4 deadlift "6X4 70kg c/bandas"
 * and S8 bench "5X4 31,25kg x lado Pines" — the blank weeks after them kept 70 and
 * 31,25 instead of going back to 80 and 32,5. Kept out of the chain:
 *  - any swap or implement/range variant, with or without its own load (its reps
 *    are for another exercise too: "15X4 Gemelos KB" is not the next calf target);
 *  - prose the parser couldn't split ("COMPLEX KB: …") — a per-series plan is fine;
 *  - a LIGHTER weight on the same lift: that is the variation's deload, not the new
 *    baseline. A heavier one is ordinary progression and flows through, and so does a
 *    reps-only cell ("10X3" on a finisher keeps progressing through the week).
 */
function isVariationOnly(w: WeekCell, prev: Resolved): boolean {
  if (w.name) return true
  // "5X4 45kg Sentadillas Tempo 3¨" is that week's stimulus, never the new working weight
  if (w.specs?.length) return true
  if (w.complex && !(w.plan && w.plan.length) && !(w.sets != null && w.load == null)) return true
  const kg = w.load?.value
  return kg != null && !w.load?.delta && prev.load.value != null && kg < prev.load.value
}

// The substitute is the base lift with something added ("Sentadillas" → "Sentadillas al
// banco"), so the base lift's weight still says something about it.
function sameFamily(base: string, swap: string): boolean {
  const stems = (v: string) => new Set(deburr(v).split(/[^a-z0-9]+/).filter((t) => t.length > 2).map((t) => t.replace(/(?:es|s)$/, '')))
  const b = stems(base), s = stems(swap)
  return b.size > 0 && ([...b].every((t) => s.has(t)) || [...s].every((t) => b.has(t)))
}

function resolveRaw(ex: ExerciseRow, week: number): Resolved {
  const w = ex.weeks[week]
  if (w?.name) {
    // this week trains a DIFFERENT lift: its own prescription, on top of the base
    // progression up to the previous week (so a swap cell with no weight still
    // inherits something sane), and the substituted name/animation/cues.
    const own = applyCell(w, carryTo(ex, week - 1))
    // a DIFFERENT lift with no weight of its own must not wear the base lift's: "15X4
    // Band Pull apart" on the upright-row line was showing 15 kg per side
    if (!w.variant && !(w.load && (w.load.value != null || w.load.band || w.load.label || w.load.none)) && !sameFamily(ex.raw.exercise, w.name))
      own.load = { value: null, perSide: false, unit: 'kg', raw: '' }
    return { ...own, name: w.name, slug: slugify(w.name), substitution: true, variant: !!w.variant }
  }
  // a variation week's own cell still applies to THAT week ("4X4 40kg x lado +1¨" is
  // what the member trains on Semana 8) — `carryTo` only keeps it out of later weeks
  if (w?.variation && !w.inherit) return applyCell(w, carryTo(ex, week - 1))
  return carryTo(ex, week)
}

/** What the coach asks of series `i` (0-based). A series past the plan repeats its last one. */
export function seriesTarget(r: Resolved, i: number): { kg: number | null; reps: number | null } {
  const at = <T,>(xs: T[] | null): T | undefined => xs?.[i] ?? xs?.[xs.length - 1]
  return { kg: at(r.planKg) ?? r.load.value, reps: at(r.plan) ?? r.reps }
}

export function resolveWeek(ex: ExerciseRow, week: number): Resolved {
  // a non-finite week (a corrupted anchor) would recurse forever — clamp to 1
  const w = Number.isFinite(week) ? Math.max(1, Math.floor(week)) : 1
  const r = resolveRaw(ex, w)
  if (r.load.value == null) return r
  // ---- normalize per-side semantics (display + records + plate calc) --------
  // judged on the lift ACTUALLY trained this week (a swap week may hang the load
  // even when the base lift doesn't, or the other way round).
  const hanging = isHangingLoad(r.name)
  // weighted pull-ups/dips hang a single load — never "per side" (a coach typo or
  // a mid-cycle cable swap must not show an impossible "x lado" / plate calc).
  if (hanging && r.load.perSide) return { ...r, load: { ...r.load, perSide: false } }
  // a week cell that gives a NEW weight but omits "x lado" keeps the exercise's
  // per-side convention — coaches write "70kg" as shorthand for "70 x lado" when
  // the base lift was already per side (e.g. deadlift week 4 "6X4 70kg c/bandas").
  // NOT across a substitution: the swapped lift has its own convention (a cable
  // pulldown is one stack even if the base lift was loaded per side). Inheriting it
  // doubled the weight and pushed a fabricated PR onto the gym-wide records board.
  // A same-lift VARIANT keeps it ("Deadlift c/bandas 70kg" is still 70 per side).
  if (!hanging && (!r.substitution || r.variant) && !r.load.perSide && ex.load.perSide)
    return { ...r, load: { ...r.load, perSide: true } }
  return r
}

/**
 * The exercise AS TRAINED in a given week. On a variation week the coach swapped the
 * lift inside the "Semana N" cell, so the name, media/animation, movement pattern,
 * coaching cues and record matching must all follow the substitute — while the id and
 * sheet row stay put, so logging and writeback still land on the right cell.
 * Returns the row untouched when there's no substitution.
 */
export function liftOfWeek(ex: ExerciseRow, week: number): ExerciseRow {
  const r = resolveWeek(ex, week)
  if (!r.substitution || !r.name) {
    // same lift, done a certain way this week ("Tempo 3¨"): the name stays, the how joins it
    return r.specs.length ? { ...ex, techniques: mergeSpecs(ex.techniques, r.specs), how: mergeSpecs(ex.how ?? [], r.specs) } : ex
  }
  // a different lift (not just another implement) names what it replaces, so the
  // member reads "en lugar de Z Press" instead of thinking the plan went back a cycle
  const swappedFrom = r.variant ? undefined : (ex.swappedFrom ?? ex.name)
  // …and a different lift brings its own instructions: the base row's pause, band or
  // coach note were written about the lift it replaces
  const own = r.variant ? { techniques: mergeSpecs(ex.techniques, r.specs), how: mergeSpecs(ex.how ?? [], r.specs) } : { techniques: r.specs, how: r.specs, notes: '' }
  return { ...ex, name: r.name, slug: r.slug, pattern: classifyPattern(r.name), ...own, ...(swappedFrom ? { swappedFrom } : {}) }
}

/** This week's tempo/pause over the base row's (same kind: this week's wins). */
const mergeSpecs = (base: Technique[], week: Technique[]): Technique[] =>
  [...week, ...base.filter((t) => !week.some((w) => w.type === t.type))]

/** The base lift this week's substitute replaces, or null when nothing was swapped. */
export function substitutedFrom(ex: ExerciseRow, week: number): string | null {
  return resolveWeek(ex, week).substitution ? ex.name : null
}

/**
 * The plan week a screen shows and trains: the member's week, kept inside the plan.
 * NOT clamped to the last "Semana N" column a day happens to list — `resolveWeek`
 * already carries a blank/missing week forward (repeat-previous), so a day that only
 * lists Semana 1–3 still shows week 8's real numbers. Clamping there used to label
 * Hoy "Sem 3" while Inicio said "Sem 8", log the session as week 3, and send the
 * member's weight/rep edits to the coach's SEMANA 3 cells.
 */
export function planWeek(routine: Pick<Routine, 'totalWeeks'>, week: number): number {
  const total = Math.max(1, routine.totalWeeks || 1)
  return Number.isFinite(week) ? Math.min(total, Math.max(1, Math.floor(week))) : 1
}

/** Circuit rounds for a given week (max resolved set count in the block). */
export function circuitRounds(block: Block, week: number): number | null {
  const counts = block.exercises
    .map((e) => resolveWeek(e, week).sets)
    .filter((n): n is number => n != null)
  return counts.length ? Math.max(...counts) : block.rounds
}

// ---- start date + current week -------------------------------------------

export { parseStartDate }

/** Which week of the plan is "today" (1-based, clamped to the plan length). */
export function currentWeek(startRaw: string, totalWeeks: number, now = new Date()): number {
  const start = parseStartDate(startRaw)
  if (!start) return 1
  const days = Math.floor((now.getTime() - start.getTime()) / 86_400_000)
  if (days < 0) return 1
  return Math.min(totalWeeks || 1, Math.floor(days / 7) + 1)
}

/**
 * The member's current plan week: anchored to the week they told us they were on
 * (advancing one per real week since), else derived from the plan's start date.
 */
export function memberCurrentWeek(routine: Routine): number {
  const anchor = getStartWeek()
  const today = localDate()
  // The title-based estimate is only a guess: it never competes with what the member said.
  const startRaw = anchor ? routine.meta.startDate : planStartRaw(routine)
  const start = parseStartDate(startRaw)
  const next = routine.days[suggestedDayIndex(routine)]
  return rotationWeek({
    // a day that rode along with another (Sumar de otro día) counts as trained
    sessions: expandPulled(getSessions().slice(getCycleBaseline())),
    dayIds: routine.days.map((d) => d.id),
    nextDayId: next?.id ?? null,
    calendarWeekAt: (date) => anchoredWeek(anchor, startRaw, routine.totalWeeks, date),
    // no anchor (a new phone): last cycle's sessions must not count as rotations of this one
    since: anchor?.date ?? (start ? localDate(start) : null),
    today,
    totalWeeks: routine.totalWeeks,
  })
}

/**
 * The day the member trains next: the plan advancing ONE day at a time, in sequence.
 *  • already trained today → keep THAT day (it's still "hoy")
 *  • otherwise → the day AFTER the most recent session (wraps; skip-aware)
 *  • the day they told us they start on wins until they log a session after saying so
 *    (first run AND a brand-new routine: the old plan's sessions must not decide it)
 */
export function suggestedDayIndex(routine: Pick<Routine, 'days'>): number {
  const sessions = getSessions()
  const dayIndexOf = (id: string) => routine.days.findIndex((d) => d.id === id)
  const byDateDesc = [...sessions]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .reverse()
  const doneToday = byDateDesc.find((s) => s.date === localDate() && dayIndexOf(s.dayId) >= 0)
  const mostRecent = byDateDesc.find((s) => dayIndexOf(s.dayId) >= 0)
  let idx = 0
  if (doneToday) idx = dayIndexOf(doneToday.dayId)
  else if (mostRecent) {
    const n = Math.max(1, routine.days.length)
    idx = (dayIndexOf(mostRecent.dayId) + 1) % n
    // a day already covered by riding along with another one (its Big One was done
    // on a combined day) is not "next": step over it, unless the whole rotation is done
    const { pulled } = currentRotation(sessions, routine.days.map((d) => d.id))
    for (let k = 0; k < n && pulled.has(routine.days[idx]?.id); k++) idx = (idx + 1) % n
  }
  const startDayId = getStartDay()
  const chosenAfter = getStartDayAfter()
  const chosenStillFresh = sessions.length === 0 || (chosenAfter >= 0 && sessions.length <= chosenAfter)
  if (startDayId && chosenStillFresh) {
    const i = dayIndexOf(startDayId)
    if (i >= 0) idx = i
  }
  return idx
}

/**
 * The plan week, following the member's ROTATION instead of the calendar alone.
 *
 * The day comes from the session sequence (the day after the last one), but the week
 * used to come only from the calendar — and the two drift apart whenever the member's
 * training week doesn't line up with the plan's start weekday. Real case, Matias (Nov
 * 2026): plan starts Saturday 7/11, so the calendar turns the week every Saturday; he
 * trains Día 6 on Saturdays, so on 28/11 the app opened his Semana 3 Día 6 as Semana 4
 * — the variation week. The week now turns over when the rotation does: a day already
 * trained in the current week starts the next one.
 *
 * The calendar still counts: the week never lags it by more than one (a member who
 * stopped for weeks comes back to where the plan is, not where they left), and a wrap
 * jumps straight to the calendar week when the member skipped one entirely. Nor does it
 * run ahead by more than one: someone who trains a 3-day plan four times a week gained a
 * week every three and reached the last one long before the cycle ended.
 */
export function rotationWeek(o: {
  sessions: { date: string; dayId: string }[] // this cycle's sessions, any order
  dayIds: string[]
  nextDayId: string | null                  // the day the member trains next
  calendarWeekAt: (date: string) => number  // calendar/anchor week on a given date
  since: string | null                      // a week anchor's date: earlier sessions don't count
  today: string
  totalWeeks: number
}): number {
  const total = Math.max(1, o.totalWeeks || 1)
  const clamp = (w: number) => Math.min(total, Math.max(1, w))
  const cal = (d: string) => o.calendarWeekAt(d)
  const turn = (w: number, d: string) => Math.min(Math.max(w + 1, cal(d)), cal(d) + 1)
  const logged = new Set<string>() // a session saved twice the same day is one session
  const list = o.sessions
    .filter((s) => o.dayIds.includes(s.dayId) && s.date <= o.today && (!o.since || s.date >= o.since))
    .filter((s) => { const k = `${s.date}|${s.dayId}`; return logged.has(k) ? false : !!logged.add(k) })
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (a.s.date < b.s.date ? -1 : a.s.date > b.s.date ? 1 : a.i - b.i))
    .map((x) => x.s)
  if (!list.length) return clamp(cal(o.today))
  let week = cal(list[0].date)
  let seen = new Set<string>([list[0].dayId])
  for (const s of list.slice(1)) {
    if (seen.has(s.dayId)) { week = turn(week, s.date); seen = new Set() }
    else week = Math.max(week, cal(s.date) - 1)
    seen.add(s.dayId)
  }
  // trained today: today's day is "hoy" and belongs to the week it was trained in
  if (list[list.length - 1].date === o.today) return clamp(week)
  if (o.nextDayId && seen.has(o.nextDayId)) return clamp(turn(week, o.today))
  return clamp(Math.max(week, cal(o.today) - 1))
}

/**
 * Pure core of `memberCurrentWeek` (testable without localStorage).
 *
 * An anchor set BEFORE the plan's first day counts from that first day, not from the
 * day it was set. Real case, Matias (Nov 2026): the "Noviembre 2026" sheet was loaded
 * a few days before its Fecha de Inicio (7/11); the new-cycle gate stored "semana 1"
 * that day, so the app turned every week over a week early and, on the last day of
 * Semana 3, opened Día 5 on Semana 4 — the variation week (Press Hombros instead of
 * Z Press, every accessory swapped). Only a start date up to 14 days AFTER the anchor
 * counts: a typo'd or far-future date must not freeze the member on week 1.
 */
export function anchoredWeek(
  a: { week: number; date: string } | null,
  startRaw: string,
  totalWeeks: number,
  today: string,
): number {
  const total = Math.max(1, totalWeeks || 1)
  if (a && Number.isFinite(a.week)) {
    let from = Date.parse(a.date + 'T00:00:00')
    const start = parseStartDate(startRaw)?.getTime()
    if (start != null && Number.isFinite(from) && start > from && start - from <= 14 * 86_400_000) from = start
    const days = Math.floor((Date.parse(today + 'T00:00:00') - from) / 86_400_000)
    // a corrupted/legacy anchor date must not poison the week with NaN
    if (Number.isFinite(days)) return Math.min(total, Math.max(1, a.week + Math.floor(Math.max(0, days) / 7)))
  }
  const [y, m, d] = today.split('-').map(Number)
  return currentWeek(startRaw, total, new Date(y, (m || 1) - 1, d || 1, 12))
}
