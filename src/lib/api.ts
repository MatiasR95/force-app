import type { Routine } from './types'
import type { RecordEntry, StreakEntry } from './records'
import { estadoDePago, type PagoInfo } from './pagos'
import type { Cuenta, Turnos } from './cuenta'
import { parseRoutine } from './parser'
import { ENERO_2026 } from '../data/fixtureEnero2026'
import { sendable, clearOutbox, getMyRecords, reconcileMyRecords, getClientName, setClientName, setPlanKey, localDate } from './store'
import { settleCellMemory } from './sheetWrite'
import type { FeriadoDias, Resultado } from './feriadoTurnos'

// The Apps Script Web App URL (gym account). Empty in demo → use local fixture.
// Set via Vite env: VITE_FORCE_API=https://script.google.com/macros/s/XXXX/exec
const API_BASE = import.meta.env.VITE_FORCE_API ?? ''

interface RawRoutine { title: string; values: string[][]; nombre?: string; notes?: Array<[number, number, string]>; planId?: string }

export const isDemo = (): boolean => !API_BASE

async function call<T>(action: string, params: Record<string, string> = {}, timeoutMs = 25_000): Promise<T> {
  const url = new URL(API_BASE)
  url.searchParams.set('action', action)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  // never hang forever: a slow/unreachable Apps Script must fail into the
  // recovery UI (with Reintentar), not leave the app stuck on "Cargando…".
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url.toString(), { signal: ctrl.signal })
    if (!res.ok) throw new Error(`API ${action} → ${res.status}`)
    return await (res.json() as Promise<T>)
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error(`La conexión con el servidor tardó demasiado (${action}). Revisá tu conexión y probá de nuevo.`)
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/** Every write to the gym backend. The clock covers the answer's body too, not just its
 *  headers: a POST that stalls on gym wifi must end, because the outbox sends one batch
 *  at a time and a request that never ends holds back everything queued behind it. */
async function post(action: string, body: object, timeoutMs = 45_000): Promise<void> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(new URL(API_BASE).toString(), {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // avoid CORS preflight w/ Apps Script
      body: JSON.stringify({ action, ...body }),
    })
    // Apps Script answers 200 with `{ error: '…' }` on a rejected write, so an
    // un-inspected response looks like success: a rejected PR must stay queued in the
    // outbox, never be celebrated on screen and then quietly dropped.
    if (!res.ok) throw new Error(`${action} → ${res.status}`)
    const out = await res.json().catch((e) => { if (ctrl.signal.aborted) throw e; return null }) as { error?: string } | null
    if (out?.error) throw new Error(`${action} → ${out.error}`)
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error(`${action} → sin respuesta`)
    throw e
  } finally {
    clearTimeout(timer)
  }
}

// ---- the routine kept on this phone --------------------------------------------
// A cold Apps Script takes seconds and FORCE's signal is not great: the last good copy
// paints at once and the fresh one replaces it when it lands. Raw, not parsed, so a new
// build always reads it with its own parser.
const ROUTINE_KEY = 'force.cache.routine'
interface RoutineCache { t: string; raw: RawRoutine; at: number }

/** The coach's link was refused (removed member, link replaced): the saved routine must
 *  not keep opening the app. Any other failure is weather, and the saved copy stands. */
export class AccessError extends Error {}
const refused = (msg: string): boolean => /token no reconocido|missing token/i.test(msg)

// same sheet, same object: the 5-minute poll must not re-render every screen for nothing
let lastRoutine: { json: string; routine: Routine } | null = null
const source = new WeakMap<Routine, { t: string; raw: RawRoutine }>()
function toRoutine(raw: RawRoutine, token: string): Routine {
  const json = JSON.stringify([raw.planId ?? '', raw.title, raw.values, raw.notes ?? null])
  if (lastRoutine?.json === json) return lastRoutine.routine
  const routine = parseRoutine(raw.values, raw.title, Array.isArray(raw.notes) ? raw.notes : undefined)
  source.set(routine, { t: token, raw })
  lastRoutine = { json, routine }
  return routine
}

/** This routine is now the one on screen. Everything that must agree with the screen moves
 *  here, and only here: the plan stamped on every cell write, the memory of our own edits,
 *  and the copy kept for the next open. Doing it at fetch time stamped the NEW plan on
 *  edits typed over the old one whenever the swap was waiting for a session to end. */
export function adoptRoutine(routine: Routine): void {
  const src = source.get(routine)
  if (!src) return // demo
  const { t, raw } = src
  setPlanKey(raw.planId ?? '')
  settleCellMemory(raw.values)
  if (!routine.days.length) return // a coach mid-edit: keep the last good copy
  const keep: RoutineCache = { t, raw: { title: raw.title, values: raw.values, notes: raw.notes, planId: raw.planId }, at: Date.now() }
  try { localStorage.setItem(ROUTINE_KEY, JSON.stringify(keep)) } catch { /* quota: next open waits for the network, as before */ }
}

/** The last routine this phone read with this same link, or null. */
export function cachedRoutine(token: string | null): { routine: Routine; at: number } | null {
  if (isDemo() || !token) return null
  try {
    const c = JSON.parse(localStorage.getItem(ROUTINE_KEY) ?? 'null') as RoutineCache | null
    if (!c || c.t !== token || !Array.isArray(c.raw?.values)) return null
    const routine = toRoutine(c.raw, token)
    return routine.days.length ? { routine, at: c.at } : null
  } catch { return null }
}

/** Current routine for the signed-in client. */
export async function fetchRoutine(token: string | null): Promise<Routine> {
  // demo build (no backend configured): show the bundled sample routine.
  if (isDemo()) return parseRoutine(ENERO_2026, 'Mi Rutina · Demo')
  // live build but no token (e.g. iOS home-screen app opened without the link):
  // never silently show the demo — surface a clear, actionable error.
  if (!token) throw new Error('Abrí tu link de acceso de FORCE (el que te pasó tu coach) para ver tu rutina.')
  const raw = await call<RawRoutine & { error?: string }>('getRoutine', { token })
  if (raw?.error) {
    if (!refused(raw.error)) throw new Error(raw.error)
    try { localStorage.removeItem(ROUTINE_KEY) } catch { /* no-op */ }
    throw new AccessError(raw.error)
  }
  if (!raw || !Array.isArray(raw.values)) throw new Error('La rutina llegó vacía o con un formato inesperado.')
  // adopt the canonical name from the backend so the greeting + records show the
  // real client (not the "Vos" fallback). Only overwrite when it actually changed.
  const nombre = raw.nombre?.trim()
  if (nombre && nombre !== getClientName()) setClientName(nombre)
  return toRoutine(raw, token)
}

export interface NewsItem { titulo: string; mensaje: string; tipo: string; desde?: string; hasta?: string }

/** Gym news / announcements (holiday hours, closures). `null` = could not read them, which
 *  is not the same as "there are none": the caller keeps what it already had. */
export async function fetchNews(token: string | null): Promise<NewsItem[] | null> {
  if (isDemo() || !token) {
    // demo: a friendly sample so the section isn't blank in previews
    // (undated on purpose: a dated sample — "Feriado 9 de Julio" — read as a live
    // announcement in October)
    return [{ titulo: 'Horario especial en feriados', mensaje: 'Abrimos de 7 a 12. El resto de la semana, horario de siempre.', tipo: 'horario' }]
  }
  try {
    const items = await call<NewsItem[]>('getNews', { token })
    return Array.isArray(items) ? items : null
  } catch { return null } // news is non-critical: never block the home screen
}

/** Cuota + turnos en un solo viaje (`getCuenta`). Pinta al instante desde la última
 *  respuesta buena guardada en el teléfono y la refresca por detrás.
 *
 *  Con un backend todavía sin `getCuenta` (Apps Script sin republicar) contesta
 *  `unknown action`: se cae a `getPago` y los turnos simplemente no salen. */
export async function fetchCuenta(token: string | null): Promise<Cuenta | null> {
  if (isDemo() || !token) return null
  type Raw = { pago?: PagoInfo & { sinDatos?: boolean }; turnos?: Turnos | null; contacto?: { whatsapp?: string }; parcial?: boolean; error?: string }
  let raw: Raw
  try {
    raw = await call<Raw>('getCuenta', { token })
    if (raw?.error && /unknown action/i.test(raw.error)) {
      raw = { pago: await call<PagoInfo & { sinDatos?: boolean }>('getPago', { token }), turnos: null }
    }
  } catch { return null }
  if (!raw || raw.error) return null
  const p = raw.pago
  const pago = p && !p.sinDatos && p.periodo
    ? { ...p, estado: estadoDePago(p.estado === 'al_dia', new Date(), p.config?.diaLimite) }
    : null
  const turnos = raw.turnos && Array.isArray(raw.turnos.fijos)
    ? { fijos: raw.turnos.fijos, recuperos: raw.turnos.recuperos ?? [] }
    : null
  const whatsapp = raw.contacto?.whatsapp || p?.config?.whatsapp || ''
  const out: Cuenta = { pago, turnos, ...(whatsapp ? { whatsapp } : {}), leidoEl: Date.now() }
  // `parcial`: the server could not read one of the two sheets. Never let that replace
  // the last good answer on this phone.
  if (raw.parcial) return cachedCuenta() ?? out
  try { localStorage.setItem(CUENTA_KEY, JSON.stringify(out)) } catch { /* quota */ }
  return out
}

const CUENTA_KEY = 'force.cache.cuenta'

/** La última cuenta leída en ESTE teléfono (es del socio, no de un tablero). El
 *  estado de la cuota se recalcula con la fecha de hoy: un "por vencer" guardado
 *  el día 9 no puede seguir diciendo eso el 12. Una respuesta de otro mes no sirve. */
export function cachedCuenta(): Cuenta | null {
  try {
    const c = JSON.parse(localStorage.getItem(CUENTA_KEY) ?? 'null') as Cuenta | null
    if (!c || typeof c.leidoEl !== 'number') return null
    const hoy = new Date()
    const periodo = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`
    const pago = c.pago && c.pago.periodo === periodo
      ? { ...c.pago, estado: estadoDePago(c.pago.estado === 'al_dia', hoy, c.pago.config?.diaLimite) }
      : null
    return { ...c, pago }
  } catch { return null }
}

/** History list (past cycles in Historial/). */
export async function fetchHistory(token: string | null): Promise<Array<{ id: string; title: string }>> {
  if (isDemo() || !token) {
    return [
      { id: 'demo-dic', title: 'Diciembre 2025' },
      { id: 'demo-nov', title: 'Noviembre 2025' },
    ]
  }
  return call('getHistory', { token })
}

// Stale-while-revalidate for the gym boards: the last good server response is
// kept locally so the screen paints INSTANTLY on the next visit, while the fresh
// fetch updates it in the background. Boards are gym-wide (no per-member data
// risk) and short-lived staleness is invisible in practice.
// Boards are LISTS: anything else (an `{ error }` body from an older build's cache)
// would crash the screen that seeds its state from here, so it reads as "no cache".
function cacheGet<T>(key: string): T[] | null {
  try {
    const raw = localStorage.getItem(key)
    const val = raw ? JSON.parse(raw) : null
    return Array.isArray(val) ? (val as T[]) : null
  } catch { return null }
}
function cacheSet(key: string, val: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(val)) } catch { /* quota */ }
}

/** A board read. Apps Script answers 200 with `{ error }` when it rejects one (bad
 *  token, quota), so a non-list must throw — never be cached, filtered or rendered. */
async function callList<T>(action: string, token: string): Promise<T[]> {
  const res = await call<T[] | { error?: string }>(action, { token })
  if (!Array.isArray(res)) throw new Error(`${action} → ${(res as { error?: string })?.error ?? 'respuesta inesperada'}`)
  return res
}
export const cachedRecords = (): RecordEntry[] | null => cacheGet<RecordEntry>('force.cache.records')
export const cachedStreaks = (): StreakEntry[] | null => cacheGet<StreakEntry>('force.cache.streaks')

export interface BirthdayEntry { client: string; mmdd: string } // 'MM-DD' — never a year
export const cachedBirthdays = (): BirthdayEntry[] | null => cacheGet<BirthdayEntry>('force.cache.cumples')

// Inicio asks for the birthdays every time it opens. The board changes when someone edits
// their profile, so one read per half hour is plenty, and our own date only travels when it
// changed (it used to be re-posted on every visit, each time under the gym-wide lock).
const BDAY_SENT = 'force.cumple.sent'
const BDAY_TTL = 30 * 60_000
let bdaysRead: { at: number; day: string; mmdd: string } | null = null

/** Today's cumpleaños in the room. Reads the gym board and, when the member has
 *  their own date saved, upserts it in the same round trip (same shape as the
 *  streak board). Demo shows only the member's own. */
export async function fetchBirthdays(token: string | null, mine?: { client: string; mmdd: string } | null): Promise<BirthdayEntry[]> {
  if (isDemo() || !token) {
    // no backend to ask: keep whatever board was last seen and fold in the member's
    // own date, so demo and a token-less launch never blank the card out
    const seen = (cachedBirthdays() ?? []).filter((b) => !mine || b.client !== mine.client)
    return mine ? [...seen, mine] : seen
  }
  const day = localDate()
  const mmdd = mine?.mmdd ?? ''
  const seen = cachedBirthdays()
  if (seen && bdaysRead && bdaysRead.day === day && bdaysRead.mmdd === mmdd && Date.now() - bdaysRead.at < BDAY_TTL) return seen
  if (mine?.mmdd) {
    const mark = `${mine.client}|${mine.mmdd}|${day.slice(0, 7)}` // once a month re-asserts it, in case the row was lost
    let sent: string | null = null
    try { sent = localStorage.getItem(BDAY_SENT) } catch { /* no-op */ }
    if (sent !== mark) {
      post('postBirthday', { token, mmdd: mine.mmdd })
        .then(() => { try { localStorage.setItem(BDAY_SENT, mark) } catch { /* no-op */ } })
        .catch(() => {})
    }
  }
  const list = await callList<BirthdayEntry>('getBirthdays', token)
  // the server list can predate our own upsert (10-min cache), so fold in mine
  const out = mine?.mmdd
    ? [...list.filter((b) => b.client !== mine.client), mine]
    : list
  cacheSet('force.cache.cumples', out)
  bdaysRead = { at: Date.now(), day, mmdd }
  return out
}

/** Gym-wide records. Demo = the member's own auto-captured marks (no seed). */
export async function fetchRecords(token: string | null): Promise<RecordEntry[]> {
  if (isDemo() || !token) {
    return [...getMyRecords()]
  }
  const list = await callList<RecordEntry>('getRecords', token)
  cacheSet('force.cache.records', list)
  // a mark staff removed from the board must leave this phone too
  reconcileMyRecords(new Set(list.map((e) => String(e.id))))
  return list
}

/** One Seguimiento row as `getMyLog` serves it: [timestamp, tipo, dia, rpe, nota]. */
export type MyLogRow = [string, string, string, number | '', string]

/** The member's own check-ins + sessions from their Seguimiento log (new-phone
 *  restore). A rejected read throws — a restore must never "succeed" empty. */
export async function fetchMyLog(token: string): Promise<{ genero: '' | 'M' | 'F'; rows: MyLogRow[] }> {
  const res = await call<{ genero?: string; rows?: MyLogRow[]; error?: string }>('getMyLog', { token })
  if (!res || res.error || !Array.isArray(res.rows)) throw new Error(`getMyLog → ${res?.error ?? 'respuesta inesperada'}`)
  const g = res.genero === 'M' || res.genero === 'F' ? res.genero : ''
  return { genero: g, rows: res.rows }
}

/** Streak board, read-only (no upsert): a restore must not post this device's
 *  empty streak before the history is back. */
export async function fetchStreaks(token: string): Promise<StreakEntry[]> {
  const list = await callList<StreakEntry>('getStreaks', token)
  cacheSet('force.cache.streaks', list)
  return list
}

const STREAK_SENT = 'force.racha.sent'
/** Gym-wide streak board. Submits the member's own streak and returns everyone's
 *  (so it stays "live"). Demo = just the member's own entry. */
export async function syncStreak(token: string | null, mine: StreakEntry): Promise<StreakEntry[]> {
  if (isDemo() || !token) return mine.weeks > 0 || mine.max > 0 ? [mine] : []
  // fire the upsert and the read TOGETHER (was two sequential round trips — the
  // main reason Rachas felt slow). The list may predate our own post (server-side
  // cache), so merge `mine` locally: the member always sees their fresh numbers.
  // Only a streak the server hasn't heard today travels: opening Rachas ten times in a
  // row used to be ten writes, each one throwing away the board everyone else reads.
  const mark = `${mine.weeks}|${mine.max}|${localDate()}`
  let sent: string | null = null
  try { sent = localStorage.getItem(STREAK_SENT) } catch { /* no-op */ }
  if (sent !== mark) {
    post('postStreak', { token, entry: mine })
      .then(() => { try { localStorage.setItem(STREAK_SENT, mark) } catch { /* no-op */ } })
      .catch(() => {})
  }
  const list = await callList<StreakEntry>('getStreaks', token)
  const others = list.filter((s) => s.client !== mine.client)
  const prev = list.find((s) => s.client === mine.client)
  const out = mine.weeks > 0 || mine.max > 0 || prev
    ? [...others, { client: mine.client, weeks: mine.weeks, max: Math.max(mine.max, prev?.max ?? 0) }]
    : others
  cacheSet('force.cache.streaks', out)
  return out
}

// One flush at a time. Opening the app fires load() AND visibilitychange together
// (plus `online`, the 5-min poll, a pull-to-refresh, the end of a session): two
// overlapping flushes read the same outbox and post every item twice.
// A call that arrives mid-flush (Entrenar just queued cell writes) runs one more
// pass afterwards, so what it queued isn't left waiting for the next trigger.
let flushing: Promise<number> | null = null
let rerun = false

/** Flush the offline outbox. Log items → Seguimiento; `cell` items → overwrite
 *  the matching cell in the routine sheet. No-op in demo. */
export function syncOutbox(token: string | null): Promise<number> {
  if (flushing) { rerun = true; return flushing }
  flushing = (async () => {
    try {
      let n = await flushOutbox(token)
      while (rerun) { rerun = false; n += await flushOutbox(token) }
      return n
    } finally { flushing = null; rerun = false }
  })()
  return flushing
}

async function flushOutbox(token: string | null): Promise<number> {
  const box = sendable()
  if (!box.length) return 0
  if (isDemo() || !token) {
    // demo keeps items local so the UI can show "pendiente de sincronizar"
    return 0
  }
  const cells = box.filter((i) => i.kind === 'cell')
  const cellNotes = box.filter((i) => i.kind === 'cellnote')
  const records = box.filter((i) => i.kind === 'record')
  const logs = box.filter((i) => i.kind !== 'cell' && i.kind !== 'cellnote' && i.kind !== 'record')

  // Each group flushes INDEPENDENTLY and only what actually landed is cleared.
  // This used to be one all-or-nothing chain with the Seguimiento logs FIRST: a
  // single failing log write threw before the record loop ever ran, so a captured
  // PR could sit in the outbox for weeks and never reach the gym board — the
  // member saw the celebration and then never appeared on Récords.
  const sent: string[] = []
  let failure: unknown = null

  // Records go first: a missing PR is the one thing a member actually notices.
  // The backend dedupes by the entry's client-generated id, so replaying one whose
  // answer never came back is harmless.
  for (const r of records) {
    try {
      await post('postRecord', { token, entry: r.payload })
      sent.push(r.id)
    } catch (e) { failure = e } // one bad mark must not block the others
  }
  if (logs.length) {
    try {
      await post('logInput', { token, items: logs })
      for (const l of logs) sent.push(l.id)
    } catch (e) { failure = e }
  }
  if (cells.length) {
    try {
      await post('updateCells', { token, cells: cells.map((i) => i.payload) })
      for (const c of cells) sent.push(c.id)
    } catch (e) { failure = e }
  }
  // "lo que hizo" notes on the coach's sheet. After the numbers, so a note never
  // describes a value the cell doesn't hold yet. An older backend answers
  // "unknown action" → `post` throws → the notes wait in the outbox.
  if (cellNotes.length) {
    try {
      await post('annotateCells', { token, notes: cellNotes.map((i) => i.payload) })
      for (const c of cellNotes) sent.push(c.id)
    } catch (e) { failure = e }
  }
  clearOutbox(sent)
  if (failure) throw failure // callers retry later; what landed is already cleared
  return sent.length
}

// ---- turnos de feriado ----------------------------------------------------------
// Reads are cheap (cached gym-wide on the server). Writes decide a seat under the
// server lock; at the opening dozens land at once, so a busy/failed answer is retried
// with the SAME `pedido` id — the server answers a repeat with what it already gave.

export async function fetchFeriado(token: string): Promise<FeriadoDias> {
  return call<FeriadoDias>('getFeriado', { token }, 15_000)
}

export async function postFeriado(
  action: 'inscribirFeriado' | 'bajaFeriado', token: string, body: Record<string, unknown>,
): Promise<Resultado | { ok: true; estado: FeriadoDias }> {
  let last: unknown = null
  for (let i = 0; i < 6; i++) {
    if (i) await new Promise((r) => setTimeout(r, Math.min(6000, 700 * 2 ** (i - 1)) + Math.random() * 600))
    try {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 35_000)
      const res = await fetch(new URL(API_BASE).toString(), {
        method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, token, ...body }),
      }).finally(() => clearTimeout(timer))
      const j = await res.json() as { error?: string } & Record<string, unknown>
      if (j.error) { last = new Error(j.error); continue }
      return j as unknown as Resultado
    } catch (e) { last = e }
  }
  throw last ?? new Error('sin respuesta')
}
