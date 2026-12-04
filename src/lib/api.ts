import type { Routine } from './types'
import type { RecordEntry, StreakEntry } from './records'
import { estadoDePago, type PagoInfo } from './pagos'
import { parseRoutine } from './parser'
import { ENERO_2026 } from '../data/fixtureEnero2026'
import { getOutbox, clearOutbox, getMyRecords, reconcileMyRecords, getClientName, setClientName } from './store'

// The Apps Script Web App URL (gym account). Empty in demo → use local fixture.
// Set via Vite env: VITE_FORCE_API=https://script.google.com/macros/s/XXXX/exec
const API_BASE = import.meta.env.VITE_FORCE_API ?? ''

interface RawRoutine { title: string; values: string[][]; nombre?: string }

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
  return parseRoutine(raw.values, raw.title)
}

export interface NewsItem { titulo: string; mensaje: string; tipo: string; desde?: string; hasta?: string }

/** Gym news / announcements (holiday hours, closures). Empty in demo. */
export async function fetchNews(token: string | null): Promise<NewsItem[]> {
  if (isDemo() || !token) {
    // demo: a friendly sample so the section isn't blank in previews
    // (undated on purpose: a dated sample — "Feriado 9 de Julio" — read as a live
    // announcement in October)
    return [{ titulo: 'Horario especial en feriados', mensaje: 'Abrimos de 8 a 13. El resto de la semana, horario de siempre.', tipo: 'horario' }]
  }
  try {
    const items = await call<NewsItem[]>('getNews', { token })
    return Array.isArray(items) ? items : []
  } catch { return [] } // news is non-critical: never block the home screen
}

/** Estado de cuota del socio. `null` = no hay nada que mostrar: modo demo, sin token,
 *  socio sin `clientid` cargado, o la lectura falló. Nunca se inventa un estado: una
 *  tarjeta de deuda por un error de lectura es peor que no mostrar nada. */
export async function fetchPago(token: string | null): Promise<PagoInfo | null> {
  if (isDemo() || !token) return null
  try {
    const raw = await call<(PagoInfo & { sinDatos?: boolean; error?: string })>('getPago', { token })
    if (!raw || raw.sinDatos || raw.error || !raw.periodo) return null
    // El backend cachea 10 minutos, así que su `estado` puede haber quedado del otro
    // lado del día 10. Acá manda el reloj del teléfono: el socio ve SU día.
    return { ...raw, estado: estadoDePago(raw.estado === 'al_dia') }
  } catch { return null } // la cuota no bloquea Inicio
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
function cacheGet<T>(key: string): T | null {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : null } catch { return null }
}
function cacheSet(key: string, val: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(val)) } catch { /* quota */ }
}
export const cachedRecords = (): RecordEntry[] | null => cacheGet<RecordEntry[]>('force.cache.records')
export const cachedStreaks = (): StreakEntry[] | null => cacheGet<StreakEntry[]>('force.cache.streaks')

export interface BirthdayEntry { client: string; mmdd: string } // 'MM-DD' — never a year
export const cachedBirthdays = (): BirthdayEntry[] | null => cacheGet<BirthdayEntry[]>('force.cache.cumples')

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
  const list = await call<BirthdayEntry[]>('getBirthdays', { token })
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
  const list = await call<RecordEntry[]>('getRecords', { token })
  cacheSet('force.cache.records', list)
  // a mark staff removed from the board must leave this phone too
  if (Array.isArray(list)) reconcileMyRecords(new Set(list.map((e) => String(e.id))))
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
  const list = await call<StreakEntry[] | { error?: string }>('getStreaks', { token })
  if (!Array.isArray(list)) throw new Error(`getStreaks → ${list?.error ?? 'respuesta inesperada'}`)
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
  const list = await call<StreakEntry[]>('getStreaks', { token })
  void post
  const others = list.filter((s) => s.client !== mine.client)
  const prev = list.find((s) => s.client === mine.client)
  const out = mine.weeks > 0 || mine.max > 0 || prev
    ? [...others, { client: mine.client, weeks: mine.weeks, max: Math.max(mine.max, prev?.max ?? 0) }]
    : others
  cacheSet('force.cache.streaks', out)
  return out
}

/** Flush the offline outbox. Log items → Seguimiento; `cell` items → overwrite
 *  the matching cell in the routine sheet. No-op in demo. */
export async function syncOutbox(token: string | null): Promise<number> {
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
  const records = box.filter((i) => i.kind === 'record')
  const logs = box.filter((i) => i.kind !== 'cell' && i.kind !== 'record')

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
    try {
      const res = await post({ action: 'logInput', token, items: logs })
      if (!res.ok) throw new Error(`sync → ${res.status}`)
      for (const l of logs) sent.push(l.id)
    } catch (e) { failure = e }
  }
  if (cells.length) {
    try {
      const res = await post({ action: 'updateCells', token, cells: cells.map((i) => i.payload) })
      if (!res.ok) throw new Error(`updateCells → ${res.status}`)
      for (const c of cells) sent.push(c.id)
    } catch (e) { failure = e }
  }
  clearOutbox(sent)
  if (failure) throw failure // callers retry later; what landed is already cleared
  return sent.length
}
