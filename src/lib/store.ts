// Client-side persistence + offline outbox. All inputs (check-ins, RPE, notes,
// actual loads, set completion) save locally first (optimistic), then flush to
// the backend when online. Coaches read the synced log in the Seguimiento sheet.

import type { RecordEntry, Gender } from './records'
import type { FriccionMemoria } from './friccion'
import type { ShareData } from './share/types' // type-only: erased at build
import type { SessionAdjust } from './adjust' // type-only: no import cycle at runtime
import type { PullPlan } from './pull' // type-only

export interface SetLog {
  exerciseId: string
  dayId: string
  done: boolean
  actualKg?: number
  actualReps?: number
  ts: string // local ISO
}

export interface SessionLog {
  date: string        // local YYYY-MM-DD
  dayId: string
  rpe?: number        // session RPE 1–10
  note?: string
  durationMin?: number
  week?: number       // plan week trained
  dayLabel?: string   // e.g. "DÍA 1"
  bigOne?: string     // the Big One performed (for the "last time" recap)
  kg?: number         // session tonnage (prescription-based) — feeds the lifetime odometer
  pulled?: string[]   // other days whose Big One rode along (Sumar de otro día) — they count as done
}

export interface OutboxItem {
  id: string
  kind: 'checkin' | 'set' | 'session' | 'note' | 'record' | 'cell' | 'cellnote' | 'reglamento'
  payload: unknown
  ts: string
  /** epoch ms: not sent before this. A record waits out Entrenar's undo window here,
   *  so a series marked by mistake never puts a false mark on the gym board. */
  holdUntil?: number
}

const KEYS = {
  token: 'force.token',
  client: 'force.client',
  checkins: 'force.checkins',
  sets: 'force.sets',
  sessions: 'force.sessions',
  outbox: 'force.outbox',
  restPref: 'force.restPref',
  gender: 'force.gender',
  myRecords: 'force.myRecords',
  notes: 'force.notes',
  actuals: 'force.actuals',
  maxStreak: 'force.maxStreak',
  bodyweights: 'force.bodyweights',
  birthday: 'force.birthday',
  startDay: 'force.startDay',
  startWeek: 'force.startWeek',
  introSeen: 'force.introSeen',
  lastDone: 'force.lastDone',
  seenMedals: 'force.seenMedals',
  progress: 'force.progress',
  restEdu: 'force.restEdu',
  restAuto: 'force.restAuto',
  installNudge: 'force.installNudge',
  recapSeen: 'force.recapSeen',
  routineId: 'force.routineId',
  cycleBaseline: 'force.cycleBaseline',
  awakeIdle: 'force.ui.awakeIdleSec',
  finishDraft: 'force.finishDraft',
  fontScale: 'force.ui.fontScale',
  theme: 'force.ui.theme',
  simple: 'force.ui.simple',
  friccion: 'force.friccion',
  reserva: 'force.recordsReserva',
  pase: 'force.paseSellada',
  oroVisto: 'force.oroVisto',
  pull: 'force.pull',
  pullNudge: 'force.pullNudgeOff',
}

// A stored `null`, or a value of the wrong shape (an older build, a half-written key),
// reads as "nothing stored". Handing it back as-is broke the caller far from here:
// one null in a map took the whole Inicio down.
function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const v = JSON.parse(raw) as unknown
    if (v == null) return fallback
    if (Array.isArray(fallback)) return Array.isArray(v) ? (v as T) : fallback
    if (fallback !== null && typeof fallback === 'object') return typeof v === 'object' && !Array.isArray(v) ? (v as T) : fallback
    return v as T
  } catch {
    return fallback
  }
}
function write<T>(key: string, val: T): void {
  try { localStorage.setItem(key, JSON.stringify(val)) } catch { /* quota */ }
}

const pad = (n: number) => String(n).padStart(2, '0')
export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
// Ids must be unique, not just "probably unique": records are deduped BY ID both
// in the outbox and by the backend, so two ids that collide silently drop one of
// the two marks. Time alone collides — a circuit block captures a record per
// exercise inside the same tick, and Date.now()+floor(performance.now()) is the
// same value for all of them. A process-lifetime counter closes that.
let ridSeq = 0
const rid = (): string =>
  `${Date.now().toString(36)}-${Math.floor(performance.now()).toString(36)}${(ridSeq++).toString(36)}`
/** The one id generator. Never write a second one (Entrenar had its own copy without
 *  the counter, and two PRs of the same circuit round went out with the same id). */
export const newId = (prefix = ''): string => prefix + rid()

/** "hoy" / "ayer" / "hace N días" / "hace N semanas" for a YYYY-MM-DD date. */
export function relDay(date: string): string {
  const days = Math.round((Date.parse(localDate() + 'T00:00:00') - Date.parse(date + 'T00:00:00')) / 86_400_000)
  if (days <= 0) return 'hoy'
  if (days === 1) return 'ayer'
  if (days < 7) return `hace ${days} días`
  if (days < 14) return 'hace 1 semana'
  if (days < 61) return `hace ${Math.floor(days / 7)} semanas`
  const months = Math.floor(days / 30.4)
  return months < 12 ? `hace ${months} meses` : days < 730 ? 'hace más de un año' : `hace ${Math.floor(days / 365)} años`
}

// ---- identity -------------------------------------------------------------
export const getToken = () => read<string | null>(KEYS.token, null)
export const setToken = (t: string) => write(KEYS.token, t)
export const getClientName = () => read<string | null>(KEYS.client, null)
export const setClientName = (n: string) => write(KEYS.client, n)

// The brand welcome (Intro) plays when the member comes back after a real break —
// 6+ hours since it last played (so: every morning, and again for an evening
// session). Relaunches within the window skip it (iOS kills backgrounded PWAs
// constantly; re-showing it every relaunch would get old fast). Stored as a
// timestamp; legacy values from older builds (boolean/date string) read as
// "stale" so the member simply sees it on their next open.
const INTRO_GAP_MS = 6 * 3_600_000
export const getIntroSeen = (): boolean => {
  const v = read<number | string | boolean>(KEYS.introSeen, 0)
  return typeof v === 'number' && v > 0 && Date.now() - v < INTRO_GAP_MS
}
export const setIntroSeen = (): void => write(KEYS.introSeen, Date.now())

/** Pull the access token out of a pasted access link (or a bare token). */
export function extractToken(input: string): string | null {
  const v = input.trim()
  if (!v) return null
  const m = v.match(/[?&]t=([^&\s]+)/) // a full link / query string
  if (m) { try { return decodeURIComponent(m[1]) } catch { return m[1] } }
  if (/^[A-Za-z0-9_-]{6,}$/.test(v)) return v // a bare token
  return null
}

// ---- check-ins ------------------------------------------------------------
export const getCheckins = (): string[] => read<string[]>(KEYS.checkins, [])
export function addCheckin(date = localDate()): string[] {
  const all = new Set(getCheckins())
  all.add(date)
  const arr = [...all].sort()
  write(KEYS.checkins, arr)
  enqueue('checkin', { date })
  return arr
}
export const hasCheckedInToday = (): boolean => getCheckins().includes(localDate())

/** Most recent training day (from check-ins or completed sessions), or null. */
export function lastTrainingDay(): string | null {
  const dates = [...getCheckins(), ...getSessions().map((s) => s.date)].filter(Boolean).sort()
  return dates.length ? dates[dates.length - 1] : null
}

// ---- set logs -------------------------------------------------------------
export const getSets = (): SetLog[] => read<SetLog[]>(KEYS.sets, [])
export function logSet(entry: Omit<SetLog, 'ts'>): SetLog[] {
  const all = getSets().filter((s) => s.exerciseId !== entry.exerciseId)
  const item: SetLog = { ...entry, ts: new Date().toISOString() }
  all.push(item)
  write(KEYS.sets, all)
  enqueue('set', item)
  return all
}
/** The lift was reopened (a series unmarked): it isn't done. Drops the log and the row
 *  still waiting to go to Seguimiento, so finishing it again doesn't report it twice. */
export function retractSet(exerciseId: string): void {
  write(KEYS.sets, getSets().filter((s) => s.exerciseId !== exerciseId))
  write(KEYS.outbox, getOutbox().filter((i) => !(i.kind === 'set' && (i.payload as { exerciseId?: string })?.exerciseId === exerciseId)))
}
export const getSetLog = (exerciseId: string): SetLog | undefined =>
  getSets().find((s) => s.exerciseId === exerciseId)

// ---- session logs (RPE / notes) ------------------------------------------
export const getSessions = (): SessionLog[] => read<SessionLog[]>(KEYS.sessions, [])
export function logSession(entry: SessionLog): SessionLog[] {
  const all = getSessions().filter((s) => !(s.date === entry.date && s.dayId === entry.dayId))
  all.push(entry)
  write(KEYS.sessions, all)
  enqueue('session', entry)
  return all
}
export const getSession = (date: string, dayId: string): SessionLog | undefined =>
  getSessions().find((s) => s.date === date && s.dayId === dayId)

/** Most recent session (by date then insertion), for the "última vez" recap. */
export function lastSession(): SessionLog | null {
  const all = getSessions()
  if (!all.length) return null
  return [...all].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(-1)[0]
}

// ---- pause: does it start by itself when a series is marked? Off by default ("la
// manejás vos"); the member turns it on in the pause card.
export const getRestAuto = (): boolean => read<boolean>(KEYS.restAuto, false) === true
export const setRestAuto = (v: boolean): void => write(KEYS.restAuto, v === true)

// ---- streak history (personal best racha, in weeks) -----------------------
export const getMaxStreak = (): number => read<number>(KEYS.maxStreak, 0)
export function bumpMaxStreak(current: number): number {
  const max = Math.max(getMaxStreak(), current)
  write(KEYS.maxStreak, max)
  return max
}

// ---- rest-timer preference (client-controlled pause length) ---------------
const DEFAULT_REST = 120
export const getRestPref = (): number => {
  const n = read<number>(KEYS.restPref, DEFAULT_REST)
  return typeof n === 'number' && n > 0 ? n : DEFAULT_REST
}
export const setRestPref = (sec: number): void =>
  write(KEYS.restPref, Math.max(15, Math.min(600, Math.round(sec))))

// ---- rest-time education preference (null = never asked; the member chooses) --
export const getRestEduPref = (): boolean | null => read<boolean | null>(KEYS.restEdu, null)
export const setRestEduPref = (v: boolean): void => write(KEYS.restEdu, v)

// ---- install nudge (branded "agregar a inicio" sheet, shown once) -----------
export const installNudgeSeen = (): boolean => read<boolean>(KEYS.installNudge, false)
export const markInstallNudgeSeen = (): void => write(KEYS.installNudge, true)

// ---- records (PRs) --------------------------------------------------------
export const getGender = (): Gender | null => read<Gender | null>(KEYS.gender, null)
export const setGender = (g: Gender): void => write(KEYS.gender, g)

// ---- first-run starting day ----------------------------------------------
// On first launch (before any session is logged) the member tells us which day
// of their plan they're starting on, so the app suggests the right one. After
// that, the suggestion follows what they've actually completed. '' = skipped.
// Stored as { dayId, date } so a NEW cycle's choice outranks sessions logged on the
// previous plan; legacy plain-string values still read fine.
export const getStartDay = (): string | null => {
  const v = read<string | { dayId: string } | null>(KEYS.startDay, null)
  return typeof v === 'string' ? v : v?.dayId ?? null
}
/**
 * How many sessions the member had logged when they last told us which day they're
 * starting on. Their choice outranks older sessions (incl. every session from the
 * cycle that just ended) until they train again — a date comparison wasn't enough,
 * since a member who trained this morning gets a new plan at midday.
 * -1 = never asked (legacy value).
 */
export const getStartDayAfter = (): number => {
  const v = read<string | { nSessions?: number } | null>(KEYS.startDay, null)
  return typeof v === 'string' || !v ? -1 : v.nSessions ?? -1
}
export const setStartDay = (dayId: string): void =>
  write(KEYS.startDay, { dayId, date: localDate(), nSessions: getSessions().length })

// Members often join mid-cycle (e.g. "I start on week 5"). We anchor their week to
// the date they told us, so it advances on its own each real week afterwards.
export interface WeekAnchor { week: number; date: string }
export const getStartWeek = (): WeekAnchor | null => read<WeekAnchor | null>(KEYS.startWeek, null)
export const setStartWeek = (week: number): void => write(KEYS.startWeek, { week, date: localDate() })

// ---- routine identity: detecting a NEW cycle ------------------------------
// Everything the app remembers per exercise (completed sets, "última vez", the
// weights the member edited, the in-progress session) is keyed by an id like
// "d1-1-x3" — a POSITION in the plan, not a lift. When the coach loads a new
// routine ("Julio 2026" → "Agosto 2026") those ids point at different exercises,
// and the week anchor ("estoy en la semana 9") belongs to the finished cycle. Both
// made members open the app on a new plan and see the previous plan's numbers.
// So we fingerprint the served plan and reset that state when it changes.
// Deliberately NOT reset: sessions, check-ins, streaks, records, bodyweight,
// birthday, gender, the outbox — that's the member's history, it must survive.
interface FingerprintRoutine {
  title: string
  meta: { startDate: string; firstTabStart?: string }
}
/**
 * Stable id for "which plan is this": the sheet's title + its declared start date.
 * Deliberately NOT derived from day/exercise content — a coach mid-edit (a day tab
 * momentarily cleared, a typo fixed in a lift name) would otherwise look like a new
 * cycle to whoever refreshes in that window, and the routine is refetched on every
 * phone unlock.
 */
export function routineFingerprint(r: FingerprintRoutine): string {
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
  return `${norm(r.title)}#${norm(r.meta.startDate)}`
}
/** The id builds before Dec 2026 stored for this same plan: they read the first tab's date. */
export const legacyFingerprint = (r: FingerprintRoutine): string =>
  routineFingerprint({ title: r.title, meta: { startDate: r.meta.firstTabStart ?? r.meta.startDate } })
/**
 * Same plan, new way of writing its id: nothing is reset. The unpaid-cuota memory holds
 * the id too, and a mismatch there reads as "a new routine arrived" and seals it.
 */
export function renameRoutineId(from: string, to: string): void {
  setRoutineId(to)
  const mem = getFriccionMem()
  const deudas = Object.fromEntries(Object.entries(mem.deudas)
    .map(([p, d]) => [p, d.rutina === from ? { ...d, rutina: to } : d]))
  setFriccionMem({ ...mem, deudas })
}
export const getRoutineId = (): string | null => read<string | null>(KEYS.routineId, null)
export const setRoutineId = (id: string): void => write(KEYS.routineId, id)

/**
 * How many sessions existed BEFORE this cycle started — sessions are never reset
 * (streaks/records/history must survive a new plan), so a per-cycle view like the
 * week × day matrix needs its own cutoff to avoid showing the PREVIOUS plan's
 * sessions as "trained" cells just because week/day numbers happen to collide.
 */
export const getCycleBaseline = (): number => read<number>(KEYS.cycleBaseline, 0)

/**
 * Retire the plan-scoped local state so a new routine starts clean. Values are MOVED
 * to a "<key>.prev" slot rather than deleted: if this ever fires when it shouldn't
 * (a renamed sheet, a corrected start date), nothing the member did is destroyed.
 */
export function resetForNewRoutine(): void {
  for (const k of [KEYS.startWeek, KEYS.startDay, KEYS.progress, KEYS.actuals, KEYS.lastDone, KEYS.sets, KEYS.notes, 'force.doneLog']) {
    try {
      const v = localStorage.getItem(k)
      if (v != null) localStorage.setItem(`${k}.prev`, v)
      localStorage.removeItem(k)
    } catch { /* quota/private mode */ }
  }
  write(KEYS.cycleBaseline, getSessions().length)
}

/** A week anchor set BEFORE the plan even started belongs to the previous cycle —
 *  drop it so the week comes from the new plan's own start date. */
export function dropStaleWeekAnchor(planStartMs: number | null): boolean {
  const a = getStartWeek()
  if (!a || planStartMs == null) return false
  const set = Date.parse(a.date + 'T00:00:00')
  // 2 weeks of slack: a coach correcting the sheet's start date by a few days must not
  // look like an anchor from a previous cycle.
  if (Number.isNaN(set) || set >= planStartMs - 14 * 86_400_000) return false
  try { localStorage.removeItem(KEYS.startWeek) } catch { /* no-op */ }
  return true
}

/**
 * Merge history rebuilt from the server into this device — a new phone starts
 * empty while every check-in, session and record already lives in the sheets.
 * Writes straight to storage and NEVER enqueues: these rows came from the server,
 * posting them back would duplicate the coach's Seguimiento log and the board.
 * Merge, not replace: anything the device already has wins (it is newer or richer
 * — a restored session has no week/duration/tonnage).
 *
 * `planStart` (YYYY-MM-DD): sessions from before the current plan are earlier
 * cycles, so the cycle baseline is set past them — the Plan matrix and the
 * rotation week must not read last month's Día 3 as this cycle's.
 */
export function importHistory(h: {
  checkins: string[]
  sessions: SessionLog[]
  records: RecordEntry[]
  gender: Gender | null
  maxStreak: number
  planStart?: string | null
}): { checkins: number; sessions: number; records: number } {
  const ci = new Set(getCheckins())
  const ciBefore = ci.size
  for (const d of h.checkins) ci.add(d)
  write(KEYS.checkins, [...ci].sort())

  const local = getSessions()
  const have = new Set(local.map((s) => `${s.date}|${s.dayId}`))
  const added = h.sessions.filter((s) => !have.has(`${s.date}|${s.dayId}`))
  const sessions = [...local, ...added].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  write(KEYS.sessions, sessions)
  if (h.planStart) write(KEYS.cycleBaseline, sessions.filter((s) => s.date < h.planStart!).length)

  const mine = getMyRecords()
  const ids = new Set(mine.map((e) => e.id))
  const recs = h.records.filter((e) => !ids.has(e.id))
  write(KEYS.myRecords, [...mine, ...recs])

  if (h.gender && !getGender()) setGender(h.gender)
  if (h.maxStreak > getMaxStreak()) write(KEYS.maxStreak, h.maxStreak)
  return { checkins: ci.size - ciBefore, sessions: added.length, records: recs.length }
}

export const getMyRecords = (): RecordEntry[] => read<RecordEntry[]>(KEYS.myRecords, [])
export function addMyRecord(entry: RecordEntry, reserva = false, holdMs = 0): RecordEntry[] {
  const all = [...getMyRecords(), entry]
  write(KEYS.myRecords, all)
  // Escalera de cuota (friccion.ts), nivel 2+: el récord es suyo y se guarda acá, pero
  // no va a la tabla de FORCE hasta que la cuota esté al día. Al pagar, `liberarReserva`.
  if (reserva) write(KEYS.reserva, [...getReserva(), entry])
  else enqueue('record', entry, holdMs)
  return all
}

/** Take back a record whose series was unmarked. Only while it is still ours to take
 *  back: held in the outbox (undo window) or in reserva. Once it may have reached the
 *  gym board, the mark stands and staff remove it there. Returns whether it was dropped. */
export function retractRecord(id: string, now = Date.now()): boolean {
  const box = getOutbox()
  const item = box.find((i) => i.kind === 'record' && (i.payload as { id?: string })?.id === id)
  const held = !!item?.holdUntil && item.holdUntil > now
  const reserva = getReserva()
  const kept = reserva.some((e) => e.id === id)
  if (!held && !kept) return false
  if (held) write(KEYS.outbox, box.filter((i) => i !== item))
  if (kept) write(KEYS.reserva, reserva.filter((e) => e.id !== id))
  write(KEYS.myRecords, getMyRecords().filter((e) => e.id !== id))
  return true
}

/** Récords guardados en este teléfono que esperan la cuota al día para publicarse. */
export const getReserva = (): RecordEntry[] => read<RecordEntry[]>(KEYS.reserva, [])
/** Manda a la tabla los récords en reserva (se llama cuando la cuota vuelve al día). */
export function liberarReserva(): RecordEntry[] {
  const r = getReserva()
  if (!r.length) return r
  const mine = new Set(getMyRecords().map((e) => e.id))
  for (const e of r) if (mine.has(e.id)) enqueue('record', e)
  write(KEYS.reserva, [])
  return r
}

// ---- escalera de cuota: lo que este teléfono recuerda (friccion.ts) ----------
export const getFriccionMem = (): FriccionMemoria => read<FriccionMemoria>(KEYS.friccion, { deudas: {} })
export const setFriccionMem = (m: FriccionMemoria): void => write(KEYS.friccion, m)
/** Nivel 4: el día (YYYY-MM-DD) en que se usó el pase de "abrir solo hoy". */
export const getPaseSellada = (): string | null => read<string | null>(KEYS.pase, null)
export const setPaseSellada = (day: string): void => write(KEYS.pase, day)
/** El último nivel que vio el socio: si era > 0 y ahora está al día, "vuelve el oro". */
export const getOroVisto = (): { nivel: number } => read<{ nivel: number }>(KEYS.oroVisto, { nivel: 0 })
export const setOroVisto = (nivel: number): void => write(KEYS.oroVisto, { nivel })

/**
 * Drop this device's marks that the gym board no longer has. The board (the `records`
 * tab) is the source of truth once a mark has synced: when staff delete a false record
 * there, the copy on the member's phone must go too — otherwise it reappears on their
 * own board, keeps its medal, and keeps blocking real PRs (a phantom 320 kg deadlift
 * makes every honest 190 "not a record").
 *
 * Kept: anything still queued in the outbox (not synced yet), and anything younger
 * than an hour — the board is served from a short cache, so a mark posted a minute
 * ago may not be on the list yet. Returns how many were dropped.
 */
export function reconcileMyRecords(serverIds: Set<string>, now = Date.now()): number {
  const queued = new Set(getOutbox().filter((i) => i.kind === 'record').map((i) => (i.payload as { id?: string }).id))
  for (const e of getReserva()) queued.add(e.id) // en reserva: todavía no se mandaron, no se tocan
  const mine = getMyRecords()
  const keep = mine.filter((e) =>
    serverIds.has(e.id) || queued.has(e.id) || !(now - Date.parse(e.ts) > 3_600_000))
  if (keep.length !== mine.length) write(KEYS.myRecords, keep)
  return mine.length - keep.length
}

/**
 * Wipe THIS DEVICE's record history and everything derived from it, and nothing
 * else. Scoped deliberately — the four things below are the complete set of local
 * state that records feed:
 *
 *   force.myRecords     the marks themselves
 *   force.seenMedals    which medals were already celebrated (derived from marks)
 *   force.cache.records the last gym board painted on Récords
 *   outbox `record`     any mark still queued for the server
 *
 * Everything else in the register survives untouched: sessions, check-ins and
 * streaks, per-exercise notes and actuals, bodyweight history, birthday, gender,
 * the week anchor, the in-progress session and every UI preference.
 *
 * This does NOT touch the gym-wide board — that lives in the `records` tab of the
 * CONFIG spreadsheet and is cleared by running `clearRecords()` (or
 * `clearRecordsFor()` for named members) from the Apps Script editor.
 */
export function clearRecordsLocal(): { records: number; queued: number } {
  const records = getMyRecords().length
  const box = getOutbox()
  const queued = box.filter((i) => i.kind === 'record').length
  write(KEYS.myRecords, [])
  write(KEYS.seenMedals, [])
  write(KEYS.outbox, box.filter((i) => i.kind !== 'record'))
  write(KEYS.reserva, [])
  try { localStorage.removeItem('force.cache.records') } catch { /* no-op */ }
  return { records, queued }
}

// ---- bodyweight (for record categories) + birthday ------------------------
// Bodyweight is kept as a dated history so we can nudge for a monthly update and
// classify records by the weight at the time. Birthday drives the cumpleaños board.
export interface BodyweightEntry { date: string; kg: number }
export const getBodyweights = (): BodyweightEntry[] => read<BodyweightEntry[]>(KEYS.bodyweights, [])
export function addBodyweight(kg: number, date = localDate()): BodyweightEntry[] {
  const all = getBodyweights().filter((b) => b.date !== date) // one entry per day
  all.push({ date, kg: Math.round(kg * 10) / 10 })
  all.sort((a, b) => (a.date < b.date ? -1 : 1))
  write(KEYS.bodyweights, all)
  enqueue('note', { kind: 'bodyweight', kg, date })
  return all
}
export function getBodyweight(): number | null {
  const all = getBodyweights()
  return all.length ? all[all.length - 1].kg : null
}
/** Days since the last bodyweight entry, or null if none. */
export function bodyweightAgeDays(): number | null {
  const all = getBodyweights()
  if (!all.length) return null
  const last = new Date(all[all.length - 1].date + 'T00:00:00').getTime()
  return Math.floor((new Date(localDate() + 'T00:00:00').getTime() - last) / 86_400_000)
}

export const getBirthday = (): string | null => read<string | null>(KEYS.birthday, null) // 'MM-DD'
// Saved locally only. It used to also queue a `note` outbox item, which landed in
// Seguimiento as a BLANK row (logInput_ writes `p.note || p.date`, and this payload
// carried neither) — noise for the coach and no birthday board anywhere. The board
// is now a real thing: `fetchBirthdays` upserts it into the gym-wide `cumples` tab
// on the next Inicio refresh, keyed by the access token.
export function setBirthday(mmdd: string): void {
  write(KEYS.birthday, mmdd)
}
/** True if today (local) matches the stored birthday. */
export function isBirthdayToday(): boolean {
  const b = getBirthday()
  return !!b && localDate().slice(5) === b
}

// ---- per-exercise observaciones (client notes during a session) -----------
type NoteMap = Record<string, string>
export const getNote = (exerciseId: string): string => read<NoteMap>(KEYS.notes, {})[exerciseId] ?? ''
/**
 * Local-only draft save, used while the member is still typing. Keeps the text
 * safe if the phone locks and the OS kills the page mid-sentence, WITHOUT
 * queueing an outbox write per keystroke — the coach-facing sync still happens
 * once, on blur / when the app is backgrounded (`saveNote`).
 */
export function saveNoteDraft(exerciseId: string, text: string): void {
  const map = read<NoteMap>(KEYS.notes, {})
  const t = text.trim()
  if (t) map[exerciseId] = t
  else delete map[exerciseId]
  write(KEYS.notes, map)
}
export function saveNote(exerciseId: string, dayId: string, text: string, meta?: { exName?: string; dayLabel?: string }): void {
  const map = read<NoteMap>(KEYS.notes, {})
  const t = text.trim()
  if (t) map[exerciseId] = t
  else delete map[exerciseId]
  write(KEYS.notes, map)
  // exName/dayLabel ride along so the coach digest reads "Sentadilla · Día 1", not the raw id.
  enqueue('note', { exerciseId, dayId, note: t, date: localDate(), exName: meta?.exName, dayLabel: meta?.dayLabel })
}

// ---- actuals (client-edited weight/reps/series for what they really did) ----
/** What ONE series actually was. Keys are the 0-based series index, as strings
 *  (they survive a JSON round-trip; a numeric key would come back as a string
 *  anyway and silently split the map). */
export interface SetActual { kg?: number; reps?: number }
export interface Actual {
  kg?: number; reps?: number; sets?: number // exercise-level (kg = per-side as written)
  /** Per-series overrides. A big lift on "4X1+3X3" is FOUR different series with
   *  their own load and reps — one number for the whole block was a lie the member
   *  had no way to correct. Absent index = that series matched the prescription. */
  perSet?: Record<string, SetActual>
  /** Local date this was last written. Actuals are "what I did TODAY" — read
   *  through this date guard so yesterday's edited weight never resurfaces
   *  pre-filled in tomorrow's ledger (it already lives in `lastDone`'s ghost). */
  date?: string
}
type ActualMap = Record<string, Actual>
/** Only returns today's actual — a stale entry from a earlier session reads as
 *  unset, same as if nothing had ever been logged. */
export const getActual = (exerciseId: string): Actual | undefined => {
  const a = read<ActualMap>(KEYS.actuals, {})[exerciseId]
  return a?.date === localDate() ? a : undefined
}

/** What the member logged for series `i` (0-based), falling back to the
 *  exercise-level value and then to the caller's prescription. */
export function actualForSet(a: Actual | undefined, i: number): SetActual {
  const one = a?.perSet?.[String(i)]
  return { kg: one?.kg ?? a?.kg, reps: one?.reps ?? a?.reps }
}

/** The heaviest series logged (ties broken by reps) — what a record is judged on. */
export function topSet(a: Actual | undefined): SetActual | null {
  if (!a) return null
  const all: SetActual[] = Object.values(a.perSet ?? {})
  if (a.kg != null || a.reps != null) all.push({ kg: a.kg, reps: a.reps })
  const withKg = all.filter((s) => s.kg != null)
  if (!withKg.length) return all.find((s) => s.reps != null) ?? null
  return withKg.reduce((best, s) => (s.kg! > best.kg! || (s.kg === best.kg && (s.reps ?? 0) > (best.reps ?? 0)) ? s : best))
}

/** "1ª 100×4 · 2ª 105×3" — the per-series detail, for the coach's note column. */
export function setsDetail(a: Actual | undefined, count: number): string {
  if (!a?.perSet) return ''
  const n = (v: number) => v.toLocaleString('es-AR')
  const parts: string[] = []
  for (let i = 0; i < count; i++) {
    const s = a.perSet[String(i)]
    if (!s || (s.kg == null && s.reps == null)) continue
    parts.push(`${i + 1}ª ${s.kg != null ? n(s.kg) : '—'}×${s.reps != null ? n(s.reps) : '—'}`)
  }
  return parts.join(' · ')
}

export function saveActual(exerciseId: string, dayId: string, a: Actual, meta?: { exName?: string; dayLabel?: string; note?: string }): void {
  const m = read<ActualMap>(KEYS.actuals, {})
  // A stale (earlier-day) entry doesn't get merged into today's edit — otherwise
  // touching one series today would drag yesterday's numbers into the others.
  const prev = m[exerciseId]?.date === localDate() ? m[exerciseId] : undefined
  m[exerciseId] = { ...prev, ...a, date: localDate(), ...(a.perSet ? { perSet: { ...prev?.perSet, ...a.perSet } } : {}) }
  write(KEYS.actuals, m)
  // The coach's Seguimiento row is a FIXED 8 columns (see apps-script/Code.gs):
  // actualKg / actualReps carry the top series, and any per-series breakdown rides
  // in `note` — a new field would be silently dropped on append.
  const best = topSet(m[exerciseId])
  enqueue('set', {
    exerciseId, dayId,
    actualKg: best?.kg ?? m[exerciseId].kg, actualReps: best?.reps ?? m[exerciseId].reps,
    actualSets: m[exerciseId].sets, date: localDate(),
    exName: meta?.exName, dayLabel: meta?.dayLabel, ...(meta?.note ? { note: meta.note } : {}),
  })
}

/** Log ONE series of an exercise. */
export function saveSetActual(exerciseId: string, dayId: string, i: number, s: SetActual, meta?: { exName?: string; dayLabel?: string; sets?: number }): void {
  const m = read<ActualMap>(KEYS.actuals, {})
  const prev = m[exerciseId]?.date === localDate() ? m[exerciseId] : {}
  const perSet = { ...prev.perSet, [String(i)]: { ...prev.perSet?.[String(i)], ...s } }
  saveActual(exerciseId, dayId, { perSet }, {
    exName: meta?.exName, dayLabel: meta?.dayLabel,
    note: setsDetail({ ...prev, perSet }, meta?.sets ?? Object.keys(perSet).length),
  })
}

// ---- "última vez" per exercise (a light memory aid for progressive overload) ----
// Snapshotted when a working set is completed, read next session to show what the
// member did last time for this exact exercise slot. Purely local (display only).
export interface LastDone {
  kg: number | null; reps: number | null; perSide: boolean; date: string
  /** Last session's numbers for EACH series, so the ledger can show the ghost of
   *  that exact series — a member working up 100 → 105 → 107,5 needs to beat the
   *  third series' 107,5, not the exercise's average. Older records have none. */
  perSet?: Record<string, SetActual>
  /** the lift that was trained in this slot: a variation week swaps it, and a coach who
   *  inserts a row moves every id below it. Older snapshots have none. */
  n?: string
}
type LastDoneMap = Record<string, LastDone>
export const getLastDone = (exerciseId: string): LastDone | undefined =>
  read<LastDoneMap>(KEYS.lastDone, {})[exerciseId]
export function setLastDone(exerciseId: string, v: LastDone): void {
  const m = read<LastDoneMap>(KEYS.lastDone, {})
  m[exerciseId] = v
  write(KEYS.lastDone, m)
}
/** Take back a snapshot made today (its series were all unmarked). */
export function dropLastDone(exerciseId: string): void {
  const m = read<LastDoneMap>(KEYS.lastDone, {})
  if (m[exerciseId]?.date !== localDate()) return
  delete m[exerciseId]
  write(KEYS.lastDone, m)
}

// ---- in-progress session (so leaving Entrenar never wipes your progress) ----
// Everything here must survive a COLD START: iOS discards a backgrounded PWA page
// while the phone is locked, so a relaunch is a fresh boot with empty React state.
// New fields are optional — records written by older builds still read fine.
export interface SessionProgress {
  dayId: string
  date: string
  i: number
  done: Record<string, number>
  week?: number          // so the app can reopen Entrenar on the right week
  dayLabel?: string      // "DÍA 1" and its Big One: enough to log the session once
  bigOne?: string        // the plan it belongs to is gone (closeSessionOfOldPlan)
  ts?: string            // ISO of the last write — drives the 45-min resume window
  prHits?: string[]      // exercise ids that set a PR (drives the finish celebration)
  prCards?: ShareData[]  // shareable "récord" cards earned this session
  startedAt?: number     // epoch ms the session began — drives the on-screen clock
  readiness?: Readiness  // how the member said they arrived (autorregulación)
  pulses?: number[]      // kg moved by each marked set, in order — the session's firma
  marks?: SessionMark[]  // one per pulse: which step it closed, so a series can be unmarked
  adjust?: SessionAdjust // series added/cut, swaps, skips, early finish (see adjust.ts)
}

/** How the member said they turned up today. Coaches read it with the session
 *  note; it never changes the plan on its own. */
export type Readiness = 'alta' | 'media' | 'baja'
export const READINESS_LABEL: Record<Readiness, string> = {
  alta: 'Entero', media: 'Normal', baja: 'Cansado',
}
/** One marked series: the step it belongs to and the records it set. */
export interface SessionMark {
  key: string
  /** `was`: the share card this record replaced, to put it back if the series is unmarked */
  recs?: Array<{ id: string; exId: string; lift: string; was?: ShareData }>
}
export const getSessionProgress = (): SessionProgress | null => read<SessionProgress | null>(KEYS.progress, null)
export function saveSessionProgress(p: SessionProgress): void {
  // cap the cards: they're the only unbounded part of this record, and localStorage
  // has no room to spare on a phone that's been training for a year.
  write(KEYS.progress, { ...p, ts: new Date().toISOString(), prCards: p.prCards?.slice(-8) })
}
export function clearSessionProgress(): void { write(KEYS.progress, null); clearFinishDraft() }

/**
 * Close an in-progress session that was never finished — the member trained, marked
 * their sets, and then never reached the finish screen (phone died, they walked out,
 * iOS discarded the page). Until this existed the whole day evaporated: no session
 * row, no check-in, no racha, no tonnage — Matias had to open the app the next day
 * and re-do his squat day just to have it counted, which then registered on the
 * WRONG date. So the session is logged for the date it was actually trained.
 *
 * The tonnage comes from `pulses` (the kg each marked set moved, recorded live), not
 * from the day's full prescription: an abandoned session is partial by definition and
 * must not inflate the lifetime odometer with sets that were never done.
 *
 * Records are NOT swept here — they are captured per marked series during the
 * session (see `captureRecord`), so anything they hit is already on the board.
 */
export function closeAbandonedSession(
  day: { id: string; label: string; blocks: ReadonlyArray<{ tag: string; exercises: ReadonlyArray<{ name: string }> }> },
): SessionLog | null {
  const p = getSessionProgress()
  if (!p || p.dayId !== day.id) return null
  // already registered (they closed it on another device / re-did the day) — don't duplicate
  if (getSession(p.date, day.id)) { clearSessionProgress(); return null }
  const kg = Math.round((p.pulses ?? []).reduce((a, n) => a + n, 0))
  const startedAt = p.startedAt
  const endedAt = p.ts ? Date.parse(p.ts) : NaN
  const durationMin = startedAt && Number.isFinite(endedAt)
    ? Math.min(240, Math.max(1, Math.round((endedAt - startedAt) / 60_000)))
    : undefined
  const entry: SessionLog = {
    date: p.date, dayId: day.id, dayLabel: day.label,
    note: 'Sesión cerrada después (quedó sin registrar ese día).',
    ...(p.week != null ? { week: p.week } : {}),
    ...(day.blocks.find((b) => b.tag === 'big')?.exercises[0]?.name
      ? { bigOne: day.blocks.find((b) => b.tag === 'big')!.exercises[0].name } : {}),
    ...(durationMin ? { durationMin } : {}),
    ...(kg > 0 ? { kg } : {}),
  }
  logSession(entry)
  if (!getCheckins().includes(p.date)) addCheckin(p.date)
  clearSessionProgress()
  return entry
}

/**
 * The coach loaded a new plan while an earlier session was still unfinished. The reset
 * retires `progress` with the rest of the old plan, so the "¿Cerramos el Día 3?" card
 * would have nothing left to register: that day of training was lost. It is logged for
 * its own date first, before the old plan goes. Ticking only the warm-up is not a session.
 */
export function closeSessionOfOldPlan(): SessionLog | null {
  const p = getSessionProgress()
  if (!p || p.date === localDate()) return null
  if (!Object.entries(p.done ?? {}).some(([k, n]) => k !== 'warmup' && n > 0)) return null
  const n = /^d(\d+)/.exec(p.dayId)?.[1]
  return closeAbandonedSession({
    id: p.dayId, label: p.dayLabel ?? (n ? `DÍA ${n}` : 'Sesión'),
    blocks: p.bigOne ? [{ tag: 'big', exercises: [{ name: p.bigOne }] }] : [],
  })
}

/** Minutes since the in-progress session was last touched (Infinity if none). */
export function sessionIdleMin(p: SessionProgress | null = getSessionProgress()): number {
  const t = p?.ts ? Date.parse(p.ts) : NaN
  return Number.isFinite(t) ? (Date.now() - t) / 60_000 : Infinity
}

// ---- finish-screen draft (session RPE + note typed before the app was killed) --
export interface FinishDraft { rpe?: number; note?: string }
export const getFinishDraft = (): FinishDraft => read<FinishDraft>(KEYS.finishDraft, {})
export const saveFinishDraft = (d: FinishDraft): void => write(KEYS.finishDraft, d)
export const clearFinishDraft = (): void => write(KEYS.finishDraft, {})

// ---- appearance preferences (font scale, theme, simple mode) ----------------
// Members told us the app is hard to READ and, for some, hard to follow. These
// three are the whole of that answer; everything else is applied from them in
// `uiPrefs.ts`. A corrupted value must never brick the layout — hence the clamps.
export const FONT_SCALES = [0.9, 1, 1.15, 1.3, 1.45] as const
export type ThemePref = 'auto' | 'dark' | 'light'

export const getFontScale = (): number => {
  const n = read<number>(KEYS.fontScale, 1)
  return (FONT_SCALES as readonly number[]).includes(n) ? n : 1
}
export const setFontScale = (s: number): void =>
  write(KEYS.fontScale, (FONT_SCALES as readonly number[]).includes(s) ? s : 1)

export const getThemePref = (): ThemePref => {
  const v = read<ThemePref>(KEYS.theme, 'auto')
  return v === 'dark' || v === 'light' || v === 'auto' ? v : 'auto'
}
export const setThemePref = (t: ThemePref): void =>
  write(KEYS.theme, t === 'dark' || t === 'light' ? t : 'auto')

// Simple mode is STRICTLY opt-in: default false, never inferred from anything.
export const getSimpleMode = (): boolean => read<boolean>(KEYS.simple, false) === true
export const setSimpleMode = (v: boolean): void => write(KEYS.simple, v === true)

// ---- screen-awake preference (seconds of inactivity before we let the phone sleep)
// 0 = never release (the old always-on behaviour). Default 30 s.
const AWAKE_IDLE_OPTIONS = [30, 120, 0]
export const getAwakeIdleSec = (): number => {
  const n = read<number>(KEYS.awakeIdle, 30)
  return AWAKE_IDLE_OPTIONS.includes(n) ? n : 30
}
export const setAwakeIdleSec = (sec: number): void =>
  write(KEYS.awakeIdle, AWAKE_IDLE_OPTIONS.includes(sec) ? sec : 30)

// ---- monthly recap (the "tu mes en FORCE" story, shown once per month) ----
export const getRecapSeen = (): string => read<string>(KEYS.recapSeen, '')
export const setRecapSeen = (ym: string): void => write(KEYS.recapSeen, ym)
// yearly recap banner dismissed for this year (the Panel card stays available)
export const getYearRecapSeen = (): number => read<number>('force.yearRecapSeen', 0)
export const setYearRecapSeen = (y: number): void => write('force.yearRecapSeen', y)

// ---- medals already celebrated (so a new one triggers the unlock card once) ----
export const getSeenMedals = (): string[] => read<string[]>(KEYS.seenMedals, [])
export function markMedalsSeen(ids: string[]): void {
  if (!ids.length) return
  write(KEYS.seenMedals, [...new Set([...getSeenMedals(), ...ids])])
}

// ---- routine sheet writeback (overwrite prescription cells) ---------------
// The client's edits overwrite the matching cell in their routine sheet. Each
// write is queued in the outbox (offline-safe) and flushed to the `updateCells`
// backend endpoint. No-op in demo (no token) — items just stay queued.
// Which sheet the plan on this phone came from (`planId`, sent by getRoutine). Stamped on
// every queued edit: one made offline must not land on the NEXT month's sheet.
export const setPlanKey = (id: string): void => write('force.planKey', id)
function withPlan<T extends object>(o: T): T & { plan?: string } {
  const plan = read<string>('force.planKey', '')
  return plan ? { ...o, plan } : o
}
export interface CellWrite { row: number; col: number; value: string }
export function queueCellWrites(writes: CellWrite[]): void {
  for (const w of writes) enqueue('cell', withPlan(w))
}
/** A "lo que hizo" note for the exercise's name cell (flushed to `annotateCells`).
 *  The backend merges by week, so a second save of the same week just updates it.
 *  (No in-outbox dedupe: rewriting a queued item while a flush is in flight would
 *  let clearOutbox drop the newer payload.) */
export interface CellNote { row: number; col: number; prev: string; entry: { week: number } & Record<string, unknown> }
export function queueCellNote(note: CellNote): void { enqueue('cellnote', withPlan(note)) }

// ---- offline outbox -------------------------------------------------------
export const getOutbox = (): OutboxItem[] => read<OutboxItem[]>(KEYS.outbox, [])
export function enqueue(kind: OutboxItem['kind'], payload: unknown, holdMs = 0): void {
  const box = getOutbox()
  box.push({ id: rid(), kind, payload, ts: new Date().toISOString(), ...(holdMs > 0 ? { holdUntil: Date.now() + holdMs } : {}) })
  write(KEYS.outbox, box)
}
/** What may be sent right now (everything except records inside their undo window). */
export const sendable = (now = Date.now()): OutboxItem[] =>
  getOutbox().filter((i) => !i.holdUntil || i.holdUntil <= now)
export function clearOutbox(ids: string[]): void {
  const done = new Set(ids)
  write(KEYS.outbox, getOutbox().filter((i) => !done.has(i.id)))
}

// ---- Sumar de otro día: today's plan (see pull.ts) ---------------------------
// One plan, for today only: yesterday's leftovers never ride into a new session.
const PULL_EVENT = 'force:pull'
export function getPullPlan(dayId?: string): PullPlan | null {
  const p = read<PullPlan | null>(KEYS.pull, null)
  if (!p || p.date !== localDate()) return null
  return dayId && p.dayId !== dayId ? null : p
}
export function setPullPlan(p: PullPlan | null): void {
  write(KEYS.pull, p && p.picks.length ? p : null)
  try { window.dispatchEvent(new Event(PULL_EVENT)) } catch { /* no window (tests) */ }
}
export function onPullPlan(f: () => void): () => void {
  window.addEventListener(PULL_EVENT, f)
  return () => window.removeEventListener(PULL_EVENT, f)
}
/** "Ahora no" on the Inicio nudge: quiet for the rest of the day. */
export const pullNudgeOff = (): boolean => read<string | null>(KEYS.pullNudge, null) === localDate()
export const setPullNudgeOff = (): void => write(KEYS.pullNudge, localDate())
