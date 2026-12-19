// "Sumar de otro día" — bring lifts (or a whole day) from a day not trained yet this
// week into today's session, when the week is running short.
//
// The pulled lifts keep their identity: same ExerciseRow (id, row, week columns), so
// set logging, records and the coach's sheet note all land on THEIR day's row — the
// Z press done on a Saturday still fills Día 4's Semana N cell. Only the session row
// belongs to today's day.
//
// Matias's rules (Dec 2026):
//  • a pulled day COUNTS AS DONE once its Big One was trained (at least one series
//    marked): the rotation skips it, the week ring counts it. What's left of it is
//    optional ("lo que quedó") and never blocks the week.
//  • two Big Ones that don't compete (push + pull) are offered as a superserie; upper +
//    lower, and two of the same pattern, stay apart, the heavier first (S&C review).
//  • an accessory that repeats what the other day's lift already trains is offered
//    to be skipped (Saltear / Dejarlo).
//
// Everything here is pure (sessions and plans are passed in) so it is unit-tested.

import type { Block, ExerciseRow, Routine, RoutineDay } from './types'

// ---- the plan for today ------------------------------------------------------

export interface PullPick { dayId: string; exIds: string[] }
export interface PullPlan {
  date: string          // YYYY-MM-DD — a plan is only ever for the day it was made
  dayId: string         // today's day (the session's own day)
  picks: PullPick[]
  /** the member chose "por separado" over the offered superserie */
  apart?: boolean
  /** exercise ids taken out of the session (Saltear on a duplicate) */
  drop?: string[]
  /** pulled exercise id → the id of TODAY's lift it is done in place of. Most of the
   *  time a member brings a lift over to REPLACE one (dominadas instead of the remo en
   *  polea), not to add work: the pulled lift takes that lift's slot and the coach
   *  reads "Cambió por …" on the replaced row. */
  swap?: Record<string, string>
}

/** The minimum a session log needs here. `pulled` = days whose Big One rode along. */
export interface SessionLike { date: string; dayId: string; dayLabel?: string; pulled?: string[] }

export const pickedIds = (plan: PullPlan | null | undefined): Set<string> =>
  new Set((plan?.picks ?? []).flatMap((p) => p.exIds))

export function togglePick(plan: PullPlan, dayId: string, exIds: string[], on: boolean): PullPlan {
  const picks = plan.picks.map((p) => ({ ...p, exIds: [...p.exIds] }))
  let p = picks.find((x) => x.dayId === dayId)
  if (!p) { p = { dayId, exIds: [] }; picks.push(p) }
  for (const id of exIds) {
    const has = p.exIds.includes(id)
    if (on && !has) p.exIds.push(id)
    if (!on && has) p.exIds = p.exIds.filter((x) => x !== id)
  }
  // an unpicked lift no longer replaces anything
  let swap = plan.swap
  if (!on && swap && exIds.some((id) => id in swap!)) {
    swap = { ...swap }
    for (const id of exIds) delete swap[id]
  }
  const out: PullPlan = { ...plan, picks: picks.filter((x) => x.exIds.length) }
  if (swap && Object.keys(swap).length) out.swap = swap; else delete out.swap
  return out
}

/** `pulledId` is done in place of today's `todayId` (null = added, nothing replaced).
 *  One lift of today is replaced by at most one pulled lift. */
export function setSwap(plan: PullPlan, pulledId: string, todayId: string | null): PullPlan {
  const swap: Record<string, string> = {}
  for (const [k, v] of Object.entries(plan.swap ?? {})) if (k !== pulledId && v !== todayId) swap[k] = v
  if (todayId) swap[pulledId] = todayId
  const out: PullPlan = { ...plan }
  if (Object.keys(swap).length) out.swap = swap; else delete out.swap
  return out
}

/** Replace mode (the ⇄ on one of today's lifts): `pulledId` from `dayId` takes the
 *  place of `todayId`. Whatever replaced it before is dropped from the plan. */
export function replaceWith(plan: PullPlan, todayId: string, dayId: string, pulledId: string | null): PullPlan {
  const prev = Object.entries(plan.swap ?? {}).find(([, v]) => v === todayId)?.[0]
  let p = prev && prev !== pulledId ? togglePick(plan, plan.picks.find((x) => x.exIds.includes(prev))?.dayId ?? dayId, [prev], false) : plan
  if (!pulledId) return p
  p = togglePick(p, dayId, [pulledId], true)
  return setSwap(p, pulledId, todayId)
}

// ---- what kind of lift is it ---------------------------------------------------

export type Family = 'vpush' | 'hpush' | 'vpull' | 'hpull' | 'squat' | 'hinge' | 'lunge' | 'core' | 'arms' | 'delts' | 'other'

const RX: Array<[Family, RegExp]> = [
  // shoulders & traps BEFORE the rows: "remo erguido" is a trapecio/deltoid lift, not a row
  ['delts', /remo (con )?(barra |mancuernas? |polea |kb )?(al )?(ergui|ment[oó]n)|ergui[dt]o|upright|al ment[oó]n|vuelos? (lateral|frontal|posterior)|elevaci(o|ó)n(es)? (lateral|frontal)|laterales|p[aá]jaros?|encogimiento|shrug|y[\s-]?raise/i],
  ['vpull', /\bdomin|pull[\s-]?up|chin[\s-]?up|jal[oó]n|polea al pecho|lat ?pull/i],
  ['vpull', /muscle[\s-]?up/i],
  ['hpull', /remo|\brows?\b|face ?pull|serrucho|pendlay/i],
  // lower body BEFORE the pushes: "pecho" / "press" must not steal "sentadilla con pausa
  // en el pecho" or "press de piernas". Lunge before squat ("sentadilla búlgara"/"split squat").
  ['lunge', /b[uú]lgar|estocad|zancad|lunge|split|step ?(up|down)|subida|cosaco|cossack/i],
  ['squat', /sentadilla|squat|prensa|leg ?press|press de pierna|hack|goblet|pistol/i],
  ['hinge', /peso muerto|deadlift|\brdl\b|rumano|hip ?thrust|good ?morning|swing|buenos d[ií]as|puente|gl[uú]teo|\bghd\b|hiperextens|back ?extension|n[oó]rdic|nordic|femoral|isquio/i],
  ['vpush', /z ?press|press (militar|hombro|de hombro|arnold|overhead|sobre la cabeza)|militar|overhead|push ?press|landmine press|arnold|\bohp\b/i],
  ['hpush', /press (plano|banca|inclinad|declinad|cerrado)|close[\s-]?grip|banca|bench|flexion|push[\s-]?up|fondo|dips?\b|pecho|^(?!.*pallof).*\bpress\b/i],
  ['arms', /b[ií]ceps|curl|tr[ií]ceps|extensi[oó]n de codo|martillo|fr[aá]nc[eé]s/i],
  ['core', /plancha|plank|abdom|crunch|pallof|rueda|ruedit|hollow|dead ?bug|bird ?dog|zona media|batir la olla|woodchop|leñador/i],
]

export function familyOf(ex: Pick<ExerciseRow, 'name' | 'pattern'>): Family {
  for (const [f, rx] of RX) if (rx.test(ex.name)) return f
  if (ex.pattern === 'squat') return 'squat'
  if (ex.pattern === 'hinge') return 'hinge'
  if (ex.pattern === 'core') return 'core'
  return 'other'
}

const ISOLATION = /face ?pull|hip ?thrust|puente|gl[uú]teo|apertura|\bfly\b|flyes?|pec ?deck|pull ?over|pullover|\bghd\b|hiperextens|back ?extension|femoral|n[oó]rdic|nordic/i

const UPPER: Family[] = ['vpush', 'hpush', 'vpull', 'hpull']
const LOWER: Family[] = ['squat', 'hinge', 'lunge']
const isPush = (f: Family) => f === 'vpush' || f === 'hpush'
const isPull = (f: Family) => f === 'vpull' || f === 'hpull'

export interface Pairing {
  superset: boolean
  /** one line the member reads (vos, no jerga) */
  text: string
  /** how well they fit together: 3 same-plane push/pull … 0 apart */
  rank: number
}

/** Can these two Big Ones go back to back, alternating series? */
export function pairing(a: Pick<ExerciseRow, 'name' | 'pattern'>, b: Pick<ExerciseRow, 'name' | 'pattern'>): Pairing {
  const fa = familyOf(a), fb = familyOf(b)
  const both = (x: Family, y: Family) => (fa === x && fb === y) || (fa === y && fb === x)
  // Heavy antagonist pairs (push + pull) are the only superseries we offer for Big Ones:
  // they don't share prime movers, so strength holds up (Robbins 2010; Paz 2017 meta-analysis)
  // as long as the rest after each PAIR is full. Upper + lower is NOT offered: the heavy
  // lower lift (squat / deadlift) taxes the whole system, grip and low back, and bleeds
  // into the other lift's quality. They go one after the other, heaviest first.
  if (both('vpush', 'vpull')) return { superset: true, rank: 3, text: 'Empuje y tracción vertical no se pisan: van en superserie. Descansá completo antes de cada vuelta.' }
  if (both('hpush', 'hpull')) return { superset: true, rank: 3, text: 'Empuje y tracción horizontal no se pisan: van en superserie. Descansá completo antes de cada vuelta.' }
  if ((isPush(fa) && isPull(fb)) || (isPull(fa) && isPush(fb))) return { superset: true, rank: 2, text: 'Uno empuja y el otro tracciona: van en superserie. Descansá completo antes de cada vuelta.' }
  if ((UPPER.includes(fa) && LOWER.includes(fb)) || (LOWER.includes(fa) && UPPER.includes(fb)))
    return { superset: false, rank: 1, text: 'Uno es de tren superior y el otro de inferior: hacelos uno después del otro, el más pesado primero, y descansá bien entre series.' }
  if (LOWER.includes(fa) && LOWER.includes(fb)) {
    if (fa === 'hinge' || fb === 'hinge')
      return { superset: false, rank: 0, text: 'Los dos cargan piernas y espalda baja: por separado, el más pesado primero. Cuidá la técnica en el segundo y, si llegás cansado, bajá una serie.' }
    return { superset: false, rank: 0, text: 'Los dos cargan las piernas: por separado, el más pesado primero. Si llegás cansado al segundo, bajá una serie.' }
  }
  if ((isPush(fa) && isPush(fb)) || (isPull(fa) && isPull(fb)))
    return { superset: false, rank: 0, text: 'Trabajan los mismos músculos: hacelos por separado, el más pesado primero.' }
  if (fa === fb && fa !== 'other') return { superset: false, rank: 0, text: 'Trabajan lo mismo: hacelos por separado, el más pesado primero.' }
  return { superset: false, rank: 0, text: 'Hacelos uno después del otro, el más pesado primero.' }
}

// ---- "en lugar de": which of today's lifts a pulled one replaces -----------------

const GROUP: Record<Family, string> = {
  vpush: 'push', hpush: 'push', vpull: 'pull', hpull: 'pull',
  squat: 'legs', hinge: 'legs', lunge: 'legs', core: 'core', arms: 'arms', delts: 'delts', other: 'other',
}
const TRI = /tr[ií]ceps|franc[eé]s|extensi[oó]n de codo|skull|dorsalera|press cerrado|close[\s-]?grip/i

/** How well `b` stands in for `a`: 3 same movement, 2 same kind of work, 0 unrelated. */
export function swapScore(a: Pick<ExerciseRow, 'name' | 'pattern'>, b: Pick<ExerciseRow, 'name' | 'pattern'>): number {
  const fa = familyOf(a), fb = familyOf(b)
  if (fa === 'other' || fb === 'other') return 0
  if (fa === 'arms' && fb === 'arms') return TRI.test(a.name) === TRI.test(b.name) ? 3 : 0
  if (fa === fb) return 3
  return GROUP[fa] === GROUP[fb] ? 2 : 0
}

/** Today's lifts a pulled lift can take the place of: everything but the Big One,
 *  its ramp sets and the warm-up line. */
export function swapTargets(today: RoutineDay): ExerciseRow[] {
  return today.blocks.filter((b) => b.tag !== 'big' && b.tag !== 'ramp' && b.tag !== 'warmup').flatMap((b) => b.exercises)
}

/** The lift of today's a pulled one most likely replaces (same movement first, then
 *  the same kind of work; accessories before finishers), or null when nothing fits —
 *  then it is simply added. `taken` = today's lifts already replaced by another pick. */
export function suggestSwap(pulled: Pick<ExerciseRow, 'name' | 'pattern'>, today: RoutineDay, taken: ReadonlySet<string> = new Set()): ExerciseRow | null {
  let best: ExerciseRow | null = null, bestScore = 1
  for (const e of swapTargets(today)) {
    if (taken.has(e.id)) continue
    const sc = swapScore(pulled, e)
    if (sc > bestScore) { best = e; bestScore = sc }
  }
  return best
}

export interface WeekLift {
  ex: ExerciseRow
  dayId: string
  dayLabel: string
  big: boolean
  /** the day is still to do this week: the lift is PULLED (keeps its identity, is
   *  noted on its own row). A day already trained only lends its name. */
  pending: boolean
  score: number
}

/** Every lift of the OTHER days of the plan, ranked by how well it does `target`'s
 *  job (then pending days first, then plan order) — the "De tu semana" list when a
 *  member swaps a lift in the middle of the session. Ramp rows and timed circuits
 *  (HIIT) are not offered; a lift with the same name as the target is skipped. */
export function weekLifts(routine: Pick<Routine, 'days'>, todayId: string, target: Pick<ExerciseRow, 'name' | 'pattern'>, pendingIds: ReadonlySet<string>): WeekLift[] {
  const out: Array<WeekLift & { order: number }> = []
  const seen = new Set([baseName(target.name)])
  routine.days.forEach((d, di) => {
    if (d.id === todayId) return
    d.blocks.forEach((b) => {
      if (b.tag === 'warmup' || b.tag === 'ramp' || b.timed) return
      b.exercises.forEach((e, k) => {
        const key = baseName(e.name)
        if (seen.has(key)) return
        seen.add(key)
        out.push({ ex: e, dayId: d.id, dayLabel: label(d), big: b.tag === 'big', pending: pendingIds.has(d.id), score: swapScore(target, e), order: di * 100 + k })
      })
    })
  })
  return out
    .sort((a, b) => b.score - a.score || Number(b.pending) - Number(a.pending) || a.order - b.order)
    .map(({ order: _o, ...w }) => w)
}

// ---- the week: which days are still to do -------------------------------------

/** Pulled days show up as their own (virtual) entries, right BEFORE the session that
 *  carried them — so "the day after the last one" is still the day after today's. */
export function expandPulled<T extends SessionLike>(sessions: readonly T[]): Array<T & { virtual?: boolean }> {
  const out: Array<T & { virtual?: boolean }> = []
  for (const s of sessions) {
    for (const d of s.pulled ?? []) if (d !== s.dayId) out.push({ ...s, dayId: d, dayLabel: undefined, pulled: undefined, virtual: true })
    out.push(s)
  }
  return out
}

/**
 * The days of the CURRENT rotation: walking the sessions in order, a day trained a
 * second time starts a new rotation (the same rule rotationWeek uses). `pulled` is
 * the subset that was covered by riding along with another day.
 */
export function currentRotation(sessions: readonly SessionLike[], dayIds: readonly string[]): { seen: Set<string>; pulled: Set<string> } {
  const sorted = sessions
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (a.s.date < b.s.date ? -1 : a.s.date > b.s.date ? 1 : a.i - b.i))
    .map((x) => x.s)
  let seen = new Set<string>(), pulled = new Set<string>()
  const logged = new Set<string>()
  for (const s of expandPulled(sorted)) {
    if (!dayIds.includes(s.dayId)) continue
    const k = `${s.date}|${s.dayId}`
    if (logged.has(k)) continue
    logged.add(k)
    if (seen.has(s.dayId)) { seen = new Set(); pulled = new Set() }
    seen.add(s.dayId)
    if (s.virtual) pulled.add(s.dayId)
  }
  return { seen, pulled }
}

/** Days still to do in this rotation, in plan order from today on — never today's own
 *  day, never a day with nothing to train. */
export function pendingDays(routine: Pick<Routine, 'days'>, sessions: readonly SessionLike[], todayDayId: string): RoutineDay[] {
  const ids = routine.days.map((d) => d.id)
  const rot = currentRotation(sessions, ids)
  // today's day already in the rotation = training it starts a new one: all days are ahead
  const seen = rot.seen.has(todayDayId) ? new Set<string>() : rot.seen
  const start = Math.max(0, ids.indexOf(todayDayId))
  const n = routine.days.length
  const out: RoutineDay[] = []
  for (let k = 1; k < n; k++) {
    const d = routine.days[(start + k) % n]
    if (seen.has(d.id) || d.id === todayDayId) continue
    if (!d.blocks.some((b) => b.tag !== 'warmup' && b.exercises.length)) continue
    out.push(d)
  }
  return out
}

/** The exercises a day offers to bring along: Big One first, then the rest (the ramp
 *  sets ride with their Big One and are not listed). */
export function offerOf(day: RoutineDay): { big: ExerciseRow[]; rest: ExerciseRow[] } {
  const big = day.blocks.filter((b) => b.tag === 'big').flatMap((b) => b.exercises)
  const rest = day.blocks.filter((b) => b.tag !== 'big' && b.tag !== 'ramp' && b.tag !== 'warmup').flatMap((b) => b.exercises)
  return { big, rest }
}

// ---- today's session, merged ---------------------------------------------------

export interface PulledMeta { dayId: string; label: string; exIds: string[]; big: string[] }

export interface MergedDay extends RoutineDay {
  /** set only when something was pulled in */
  pulledFrom?: PulledMeta[]
  /** the two Big Ones go as a superserie: [today's id, pulled id] */
  superset?: { ids: [string, string]; text: string }
  /** pairing advice when they go apart */
  pairText?: string
  /** accessories that repeat another lift → offered to skip */
  dups?: Array<{ exId: string; because: string; dropped: boolean }>
  /** the rows taken out by Saltear (noted to the coach at the finish) */
  droppedRows?: ExerciseRow[]
  /** today's lifts replaced by a pulled one ("en lugar de"), noted as a swap at the finish */
  replaced?: Array<{ out: ExerciseRow; by: ExerciseRow }>
  /** the entrada en calor when a pulled Big One brought its own: each move with the
   *  day it comes from (unset = today's). `warmup` holds the same moves joined. */
  warmParts?: Array<{ text: string; from?: string }>
}

const label = (d: RoutineDay) => d.label.replace('DÍA', 'Día')

/**
 * Today's day with the pulled lifts added as their own blocks (so the route and
 * Entrenar show "De Día 4" apart), minus the dropped duplicates. The pulled day's ramp
 * sets come along with its Big One. Nothing changes when the plan is empty.
 */
export function mergeDay(routine: Pick<Routine, 'days'>, today: RoutineDay, plan: PullPlan | null | undefined): MergedDay {
  if (!plan || plan.dayId !== today.id || !plan.picks.length) return today
  const drop = new Set(plan.drop ?? [])
  const blocks: Block[] = []
  const meta: PulledMeta[] = []
  const keep = (b: Block): Block => ({ ...b, exercises: b.exercises.filter((e) => !drop.has(e.id)) })
  // "en lugar de": today's lift → the pulled one doing its job (only lifts that exist today)
  const targets = new Map(swapTargets(today).map((e) => [e.id, e]))
  const swapOf = new Map<string, ExerciseRow>() // pulled id → today's replaced row
  for (const [pid, tid] of Object.entries(plan.swap ?? {})) { const t = targets.get(tid); if (t) swapOf.set(pid, t) }
  const own = today.blocks.map((b) => ({ ...b, exercises: [...b.exercises] }))
  const replaced: Array<{ out: ExerciseRow; by: ExerciseRow }> = []
  const warmParts: Array<{ text: string; from?: string }> = splitWarm(today.warmup).map((text) => ({ text }))
  for (const pick of plan.picks) {
    const src = routine.days.find((d) => d.id === pick.dayId)
    if (!src || src.id === today.id) continue
    const ids = new Set(pick.exIds)
    const bigIds = src.blocks.filter((b) => b.tag === 'big').flatMap((b) => b.exercises).filter((e) => ids.has(e.id)).map((e) => e.id)
    const bigNames = new Set(src.blocks.filter((b) => b.tag === 'big').flatMap((b) => b.exercises).filter((e) => ids.has(e.id)).map((e) => baseName(e.name)))
    const fromLabel = label(src)
    const tagged = (e: ExerciseRow): ExerciseRow => {
      const t = swapOf.get(e.id)
      return { ...e, fromDay: { id: src.id, label: fromLabel }, ...(t ? { inPlaceOf: { id: t.id, name: t.name } } : {}) }
    }
    for (const b of src.blocks) {
      if (b.tag === 'warmup') continue
      // a ramp row belongs to the Big One it climbs into
      const rows = b.tag === 'ramp'
        ? b.exercises.filter((e) => bigNames.has(baseName(e.name)))
        : b.exercises.filter((e) => ids.has(e.id))
      if (!rows.length) continue
      const whole = b.circuit && rows.length === b.exercises.length
      if (b.tag === 'big' || b.tag === 'ramp' || whole) {
        blocks.push({ ...b, circuit: whole, title: b.tag === 'big' || b.tag === 'ramp' ? b.title : `${b.title} · de ${fromLabel}`, exercises: rows.map(tagged) })
        continue
      }
      // a single accessory: it takes the slot of the lift it replaces, or joins
      // today's block of the same kind — one lift changed, not a new block
      const loose: ExerciseRow[] = []
      for (const e of rows) {
        const t = swapOf.get(e.id)
        const host = t && own.find((x) => x.exercises.some((y) => y.id === t.id))
        if (host) host.exercises[host.exercises.findIndex((y) => y.id === t!.id)] = tagged(e)
        else loose.push(tagged(e))
      }
      if (!loose.length) continue
      const same = own.find((x) => x.tag === b.tag && !x.circuit && x.exercises.length)
      if (same) same.exercises.push(...loose)
      else blocks.push({ ...b, circuit: false, title: `${b.title} · de ${fromLabel}`, exercises: loose })
    }
    // a pulled Big One brings its day's entrada en calor (what it already shares with
    // today's is not repeated)
    if (bigIds.length) {
      const have = new Set(warmParts.map((w) => warmKey(w.text)))
      for (const text of splitWarm(src.warmup)) if (!have.has(warmKey(text))) { warmParts.push({ text, from: fromLabel }); have.add(warmKey(text)) }
    }
    meta.push({ dayId: src.id, label: fromLabel, exIds: [...ids], big: bigIds })
  }
  if (!meta.length) return today
  // the replaced lifts leave today's list (a Big One that replaced an accessory trains
  // in the Big One spot, so its target simply goes)
  for (const [pid, t] of swapOf) {
    const by = [...own, ...blocks].flatMap((b) => b.exercises).find((e) => e.id === pid)
    if (!by) continue
    replaced.push({ out: t, by })
    for (const b of own) b.exercises = b.exercises.filter((e) => e.id !== t.id)
  }
  const droppedRows = [...today.blocks, ...blocks].flatMap((b) => b.exercises).filter((e) => drop.has(e.id))
  const merged: MergedDay = {
    ...today, ...(droppedRows.length ? { droppedRows } : {}),
    blocks: [...own, ...blocks].map(keep).filter((b) => b.exercises.length || b.tag === 'warmup'), pulledFrom: meta,
    ...(replaced.length ? { replaced } : {}),
  }
  if (warmParts.some((w) => w.from)) { merged.warmParts = warmParts; merged.warmup = warmParts.map((w) => w.text).join(' + ') }

  // the Big Ones: today's first and the first pulled one
  // (a superserie only for ONE lift each: a day that already alternates two Big Ones
  // keeps its own pair, and the pulled one goes after it)
  const todayBigs0 = today.blocks.filter((b) => b.tag === 'big')
  const pulledBigs0 = blocks.filter((b) => b.tag === 'big')
  const todayBig = todayBigs0.flatMap((b) => b.exercises)[0]
  const pulledBig = pulledBigs0.flatMap((b) => b.exercises)[0]
  const one = (bs: Block[]) => bs.flatMap((b) => b.exercises).length === 1 && !bs.some((b) => b.circuit)
  if (todayBig && pulledBig) {
    const p = pairing(todayBig, pulledBig)
    if (p.superset && !plan.apart && one(todayBigs0) && one(pulledBigs0)) merged.superset = { ids: [todayBig.id, pulledBig.id], text: p.text }
    else merged.pairText = one(todayBigs0) ? p.text : 'Primero tus dos Big Ones de hoy, después el que sumaste.'
  }

  // duplicates: an accessory of one source that trains what the OTHER source's
  // lifts already train (pulled dominadas → today's jalón)
  const work = (b: Block) => b.tag !== 'ramp' && b.tag !== 'warmup'
  const gone = new Set(replaced.map((r) => r.out.id))
  const todayLifts = today.blocks.filter(work).flatMap((b) => b.exercises).filter((e) => !gone.has(e.id))
  const pulledLifts = [...blocks, ...own].filter(work).flatMap((b) => b.exercises).filter((e) => e.fromDay)
  const dups: Array<{ exId: string; because: string }> = []
  const check = (acc: ExerciseRow[], others: ExerciseRow[]) => {
    for (const e of acc) {
      const f = familyOf(e)
      if (f === 'other' || f === 'core' || f === 'arms') continue
      // isolation / different-target work isn't a repeat of the compound (face pull ≠ remo,
      // hip thrust ≠ peso muerto, aperturas ≠ press)
      if (ISOLATION.test(e.name)) continue
      const hit = others.find((o) => familyOf(o) === f)
      if (hit && !dups.some((d) => d.exId === e.id)) dups.push({ exId: e.id, because: hit.name })
    }
  }
  const acc = (rows: ExerciseRow[], blocksOf: Block[]) => rows.filter((e) => blocksOf.some((b) => b.tag !== 'big' && b.exercises.includes(e)))
  const pulledBigs = blocks.filter((b) => b.tag === 'big').flatMap((b) => b.exercises)
  const todayBigs = today.blocks.filter((b) => b.tag === 'big').flatMap((b) => b.exercises)
  // a lift that already took another's place is the member's own choice: never flag it
  check(acc(todayLifts, today.blocks), pulledBigs)
  check(acc(pulledLifts, [...blocks, ...own]).filter((e) => !e.inPlaceOf), todayBigs)
  if (dups.length) merged.dups = dups.map((d) => ({ ...d, dropped: drop.has(d.exId) }))
  return merged
}

// the warm-up line's moves, split the way the coach chains them ("A 8 x 2 + B 10 x 2")
const splitWarm = (t: string | undefined): string[] =>
  (t ?? '').split(/\s+\+\s+(?=[A-Za-zÁÉÍÓÚÜÑáéíóúüñ])|\n|;/).map((x) => x.trim()).filter(Boolean)
// "Flexiones de brazo 8 x 2" and "Flexiones de Brazo 10x2" are the same move
const warmKey = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\(.*?\)/g, '').replace(/\d+\s*[x×]\s*\d+.*$|\d+\s*(''|"|″|s|seg)\b.*$/, '').replace(/\s+/g, ' ').trim()

const baseName = (n: string) => n.replace(/\s*TEMPO\s*[\d:\s]*/i, ' ').replace(/\s+/g, ' ').trim().toLowerCase()

/** The days a finished session covered: every pulled day whose Big One got at least
 *  one marked series. `marked` = exercise id → series marked. */
export function coveredDays(day: MergedDay, marked: (exId: string) => number): string[] {
  return (day.pulledFrom ?? []).filter((p) => p.big.some((id) => marked(id) > 0)).map((p) => p.dayId)
}

// ---- the Inicio nudge ------------------------------------------------------------

export interface PullNudge {
  day: RoutineDay
  lift: ExerciseRow
  todayLift: ExerciseRow | null
  pairing: Pairing | null
  pending: number
  slots: number
}

/**
 * Suggest pulling a Big One when there are more days left than chances to train:
 * `slots` = training opportunities left this week counting today (turnos, or the
 * days left in the calendar week). Prefers a lift that pairs well with today's.
 */
export function suggestPull(o: {
  routine: Pick<Routine, 'days'>
  today: RoutineDay
  sessions: readonly SessionLike[]
  slots: number
}): PullNudge | null {
  const pend = pendingDays(o.routine, o.sessions, o.today.id)
  // today's day itself is one of the days to do, and takes today's slot
  if (!pend.length || o.slots >= pend.length + 1) return null
  const todayLift = offerOf(o.today).big[0] ?? null
  const cands = pend.map((d) => ({ d, lift: offerOf(d).big[0] })).filter((c): c is { d: RoutineDay; lift: ExerciseRow } => !!c.lift)
  if (!cands.length) return null
  const single = offerOf(o.today).big.length === 1 && !o.today.blocks.some((b) => b.tag === 'big' && b.circuit)
  const scored = cands.map((c) => ({ ...c, p: todayLift && single ? pairing(todayLift, c.lift) : null }))
  const best = scored.reduce((a, c) => ((c.p?.rank ?? 0) > (a.p?.rank ?? 0) ? c : a), scored[0])
  return { day: best.d, lift: best.lift, todayLift, pairing: best.p, pending: pend.length + 1, slots: Math.max(0, o.slots) }
}

/** Training chances left in the Monday-week, today included (they're here, asking
 *  for today's session) unless they already trained. After today: the turno days
 *  left (the caller skips holidays), or every calendar day left when there are no
 *  turnos on file. */
export function slotsLeft(o: { today: string; turnoDays?: string[] | null; trainedToday: boolean }): number {
  const d = new Date(o.today + 'T12:00:00')
  const dow = (d.getDay() + 6) % 7 // 0 = lunes
  let n = o.trainedToday ? 0 : 1
  for (let k = 1; k < 7 - dow; k++) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + k, 12)
    const iso = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
    if (!o.turnoDays || o.turnoDays.includes(iso)) n++
  }
  return n
}
