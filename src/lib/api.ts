import type { Routine } from './types'
import type { RecordEntry, StreakEntry } from './records'
import { estadoDePago, type PagoInfo } from './pagos'
import type { Cuenta, Turnos } from './cuenta'
import { parseRoutine } from './parser'
import { ENERO_2026 } from '../data/fixtureEnero2026'
import { getOutbox, clearOutbox, getMyRecords, reconcileMyRecords, getClientName, setClientName, setPlanKey } from './store'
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

/** Current routine for the signed-in client. */
export async function fetchRoutine(token: string | null): Promise<Routine> {
  // demo build (no backend configured): show the bundled sample routine.
  if (isDemo()) return parseRoutine(ENERO_2026, 'Mi Rutina · Demo')
  // live build but no token (e.g. iOS home-screen app opened without the link):
  // never silently show the demo — surface a clear, actionable error.
  if (!token) throw new Error('Abrí tu link de acceso de FORCE (el que te pasó tu coach) para ver tu rutina.')
  const raw = await call<RawRoutine & { error?: string }>('getRoutine', { token })
  if (raw?.error) throw new Error(raw.error)
  if (!raw || !Array.isArray(raw.values)) throw new Error('La rutina llegó vacía o con un formato inesperado.')
  // adopt the canonical name from the backend so the greeting + records show the
  // real client (not the "Vos" fallback). Only overwrite when it actually changed.
  const nombre = raw.nombre?.trim()
  if (nombre && nombre !== getClientName()) setClientName(nombre)
  setPlanKey(raw.planId ?? '')
  return parseRoutine(raw.values, raw.title, Array.isArray(raw.notes) ? raw.notes : undefined)
}

export interface NewsItem { titulo: string; mensaje: string; tipo: string; desde?: string; hasta?: string }

/** Gym news / announcements (holiday hours, closures). Empty in demo. */
export async function fetchNews(token: string | null): Promise<NewsItem[]> {
  if (isDemo() || !token) {
    // demo: a friendly sample so the section isn't blank in previews
    // (undated on purpose: a dated sample — "Feriado 9 de Julio" — read as a live
    // announcement in October)
    return [{ titulo: 'Horario especial en feriados', mensaje: 'Abrimos de 7 a 12. El resto de la semana, horario de siempre.', tipo: 'horario' }]
  }
  try {
    const items = await call<NewsItem[]>('getNews', { token })
    return Array.isArray(items) ? items : []
  } catch { return [] } // news is non-critical: never block the home screen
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
  if (mine?.mmdd) {
    fetch(new URL(API_BASE).toString(), {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'postBirthday', token, mmdd: mine.mmdd }),
    }).catch(() => {})
  }
  const list = await callList<BirthdayEntry>('getBirthdays', token)
  // the server list can predate our own upsert (10-min cache), so fold in mine
  const out = mine?.mmdd
    ? [...list.filter((b) => b.client !== mine.client), mine]
    : list
  cacheSet('force.cache.cumples', out)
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

/** Apps Script answers 200 with `{ error: '…' }` on a rejected write, so an
 *  un-inspected response looks like success. Every record write goes through here:
 *  a rejected PR must fail loudly enough to stay queued in the outbox, never be
 *  celebrated on screen and then quietly dropped. */
async function assertWritten(res: Response, what: string): Promise<void> {
  if (!res.ok) throw new Error(`${what} → ${res.status}`)
  const body = await res.json().catch(() => null) as { error?: string } | null
  if (body?.error) throw new Error(`${what} → ${body.error}`)
}

/** Submit a record the member just hit. Demo persists locally only. */
export async function submitRecord(token: string | null, entry: RecordEntry): Promise<void> {
  if (isDemo() || !token) return
  const res = await fetch(new URL(API_BASE).toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'postRecord', token, entry }),
  })
  await assertWritten(res, 'postRecord')
}

/** Gym-wide streak board. Submits the member's own streak and returns everyone's
 *  (so it stays "live"). Demo = just the member's own entry. */
export async function syncStreak(token: string | null, mine: StreakEntry): Promise<StreakEntry[]> {
  if (isDemo() || !token) return mine.weeks > 0 || mine.max > 0 ? [mine] : []
  // fire the upsert and the read TOGETHER (was two sequential round trips — the
  // main reason Rachas felt slow). The list may predate our own post (server-side
  // cache), so merge `mine` locally: the member always sees their fresh numbers.
  const post = fetch(new URL(API_BASE).toString(), {
    method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'postStreak', token, entry: mine }),
  }).catch(() => {})
  const list = await callList<StreakEntry>('getStreaks', token)
  void post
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
  const box = getOutbox()
  if (!box.length) return 0
  if (isDemo() || !token) {
    // demo keeps items local so the UI can show "pendiente de sincronizar"
    return 0
  }
  const url = new URL(API_BASE).toString()
  const post = (body: object) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // avoid CORS preflight w/ Apps Script
    body: JSON.stringify(body),
  })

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
  // The backend dedupes by the entry's client-generated id, so replaying one that
  // already made it through the direct submitRecord() path is harmless.
  for (const r of records) {
    try {
      await assertWritten(await post({ action: 'postRecord', token, entry: r.payload }), 'postRecord')
      sent.push(r.id)
    } catch (e) { failure = e } // one bad mark must not block the others
  }
  if (logs.length) {
    // assertWritten, not res.ok: Apps Script can't send error statuses, so a
    // rejected batch (token hiccup, Drive timeout) used to look like a 200 and the
    // whole session's logs were cleared from the phone without ever being written.
    try {
      await assertWritten(await post({ action: 'logInput', token, items: logs }), 'logInput')
      for (const l of logs) sent.push(l.id)
    } catch (e) { failure = e }
  }
  if (cells.length) {
    try {
      await assertWritten(await post({ action: 'updateCells', token, cells: cells.map((i) => i.payload) }), 'updateCells')
      for (const c of cells) sent.push(c.id)
    } catch (e) { failure = e }
  }
  // "lo que hizo" notes on the coach's sheet. After the numbers, so a note never
  // describes a value the cell doesn't hold yet. An older backend answers
  // "unknown action" → assertWritten throws → the notes wait in the outbox.
  if (cellNotes.length) {
    try {
      await assertWritten(await post({ action: 'annotateCells', token, notes: cellNotes.map((i) => i.payload) }), 'annotateCells')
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
