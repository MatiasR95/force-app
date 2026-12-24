import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { fetchFeriado, isDemo, postFeriado } from './api'
import { getToken } from './store'
import { INSCRIPCION_EN_APP } from './feriadoSwitch'
import {
  demoAsignar, demoBaja, demoDias, demoOtroSeAnota, elegirDia, faseDe,
  type FeriadoDias, type FeriadoEstado, type Resultado,
} from './feriadoTurnos'

// One shared read of the holiday sign-up for Inicio, Cuenta and the Feriado screen.
// Paints from this phone's last answer, then asks the server. The clock that runs the
// countdown is the SERVER's (offset measured on every answer), so a phone set two
// minutes fast doesn't see "abierta" before the server agrees.

const CACHE = 'force.cache.feriado'
let datos: FeriadoDias | null = null
let offset = 0 // server − phone, ms
let pedidoEl = 0 // last time we asked, whether or not it answered
let inflight: Promise<void> | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }

const demoPedido = () => {
  try { return new URLSearchParams(location.search).get('feriado') } catch { return null }
}

/** Off for members (feriadoSwitch); a demo that asks for it by URL still shows it. */
const apagada = () => !INSCRIPCION_EN_APP && !(isDemo() && demoPedido())

function set(next: FeriadoDias, t0?: number) {
  if (t0 != null) { const t1 = Date.now(); offset = next.ahora - (t0 + t1) / 2 }
  datos = next
  if (!isDemo()) try { localStorage.setItem(CACHE, JSON.stringify(next)) } catch { /* no-op */ }
  emit()
}

function boot() {
  if (datos || apagada()) return
  if (isDemo()) { datos = demoDias(Date.now(), demoPedido() || 'abierta'); return }
  try {
    const c = JSON.parse(localStorage.getItem(CACHE) || 'null') as FeriadoDias | null
    // the cached `ahora` is old: never let it drive the clock
    if (c && Array.isArray(c.dias)) datos = { ...c, ahora: Date.now() }
  } catch { /* no-op */ }
}

export const ahoraServidor = () => Date.now() + offset

export function refreshFeriado(): Promise<void> {
  if (apagada() || isDemo()) return Promise.resolve()
  const token = getToken()
  if (!token) return Promise.resolve()
  if (inflight) return inflight
  const t0 = Date.now()
  pedidoEl = t0
  inflight = fetchFeriado(token)
    .then((s) => { if (s && Array.isArray(s.dias)) set(s, t0) })
    .catch(() => {})
    .finally(() => { inflight = null })
  return inflight
}

/**
 * Ask only if it's been a while: a minute with a holiday ahead, ten with none (most of the
 * year). Counts failed asks too, so a server without the sign-up isn't asked on every visit.
 */
const refrescarSiHaceFalta = () => {
  if (Date.now() - pedidoEl > (datos?.dias.length ? 60_000 : 600_000)) refreshFeriado()
}

const pedidoId = () => {
  try { return crypto.randomUUID().slice(0, 18) } catch { return Math.random().toString(36).slice(2) + Date.now().toString(36) }
}

/** Demo: run a one-day rule on its day and put the result back in the list. */
const vistaDemo = (fecha: string): FeriadoEstado => {
  const d = datos!.dias.find((x) => x.evento.fecha === fecha)!
  return { ahora: Date.now(), ...d }
}
const conDia = (s: FeriadoEstado): FeriadoDias => ({
  ahora: s.ahora, dias: datos!.dias.map((x) => (x.evento.fecha === s.evento!.fecha ? { evento: s.evento!, mio: s.mio } : x)),
})

export async function inscribirme(fecha: string, hora: string, planB: boolean): Promise<Resultado> {
  if (apagada()) throw new Error('inscripción apagada')
  if (isDemo()) {
    await new Promise((r) => setTimeout(r, 900)) // the honest feel of a server round trip
    const r = demoAsignar(vistaDemo(fecha), hora, planB)
    const estado = conDia(r.estado)
    set(estado)
    return { ...r, estado }
  }
  const token = getToken()
  if (!token) throw new Error('sin sesión')
  const t0 = Date.now()
  const r = await postFeriado('inscribirFeriado', token, { fecha, hora, planB, pedido: pedidoId() }) as Resultado
  if (r.estado) set(r.estado, t0)
  return r
}

export async function liberarLugar(fecha: string): Promise<void> {
  if (isDemo()) { await new Promise((r) => setTimeout(r, 600)); set(conDia(demoBaja(vistaDemo(fecha)))); return }
  const token = getToken()
  if (!token) return
  const t0 = Date.now()
  const r = await postFeriado('bajaFeriado', token, { fecha })
  if (r.estado) set(r.estado, t0)
}

/**
 * The sign-up state + a server-synced clock.
 * `tick` — how often `ahora` moves (1 s on the screen; Inicio can go slower).
 * `fecha` — the day to look at; without it, the one that matters most now (elegirDia).
 * `live` — while true and the sign-up is open, re-read every ~10 s (seats fill live).
 */
export function useFeriado({ tick = 1000, live = false, fecha = null }: { tick?: number; live?: boolean; fecha?: string | null } = {}) {
  boot()
  const todos = useSyncExternalStore(subscribe, () => datos, () => null)
  const [ahora, setAhora] = useState(ahoraServidor)
  const dia = todos ? elegirDia(todos.dias, ahora, fecha) : null
  const s = useMemo<FeriadoEstado | null>(
    () => (todos ? { ahora: todos.ahora, evento: dia?.evento ?? null, mio: dia?.mio ?? null } : null), [todos, dia])

  useEffect(() => {
    refrescarSiHaceFalta()
    const vis = () => { if (!document.hidden) refrescarSiHaceFalta() }
    document.addEventListener('visibilitychange', vis)
    return () => document.removeEventListener('visibilitychange', vis)
  }, [])

  // no holiday ahead = no clock: Inicio must not redraw all year for nothing
  const hay = !!todos?.dias.length
  useEffect(() => {
    if (!hay) return
    setAhora(ahoraServidor())
    const id = window.setInterval(() => setAhora(ahoraServidor()), tick)
    return () => window.clearInterval(id)
  }, [tick, hay])

  // the opening moment: re-read right after it (jittered so 150 phones don't land on
  // the same millisecond) — the counts before it were all zero anyway
  const apertura = todos?.dias.filter((d) => !d.evento.cerrado && (d.evento.apertura ?? 0) > ahora)
    .reduce<number | null>((m, d) => Math.min(m ?? Infinity, d.evento.apertura!), null) ?? null
  useEffect(() => {
    if (apertura == null) return
    const falta = apertura - ahoraServidor()
    if (falta <= 0 || falta > 2 ** 31 - 1) return
    const id = window.setTimeout(() => { setAhora(ahoraServidor()); refreshFeriado() }, falta + 250 + Math.random() * 1500)
    return () => window.clearTimeout(id)
  }, [apertura])

  const fase = s?.evento ? faseDe(s.evento, ahora) : null
  const viendo = s?.evento?.fecha ?? ''
  useEffect(() => {
    if (!live || fase !== 'abierta') return
    if (isDemo()) {
      const id = window.setInterval(() => { if (datos && viendo) set(conDia(demoOtroSeAnota(vistaDemo(viendo)))) }, 3200)
      return () => window.clearInterval(id)
    }
    const id = window.setInterval(() => { if (!document.hidden) refreshFeriado() }, 9000 + Math.random() * 3000)
    return () => window.clearInterval(id)
  }, [live, fase, viendo])

  return { estado: s, dias: todos?.dias ?? [], ahora, fase }
}
