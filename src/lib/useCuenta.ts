import { useEffect, useState, useSyncExternalStore } from 'react'
import { cachedCuenta, fetchCuenta, isDemo } from './api'
import { getToken } from './store'
import { DEMO_CONFIG, demoPago, estadoDePago, type DemoRol, type PagoConfig, type PagoEstado, type PagoInfo } from './pagos'
import { DEMO_TURNOS, type Turnos } from './cuenta'

// One read of the member's cuenta (cuota + turnos) shared by every screen that shows
// a piece of it: Inicio (alert, next turno), Cuenta (the pass) and Perfil.
// Paints from the last good answer saved on this phone, then refreshes in the background
// whenever that answer is older than STALE_MS. Never blocks a screen: a failed read is `null`.
//
// It used to read once per app launch. An installed app is rarely launched: it sits
// suspended for days, so a member who had paid kept seeing the cuota gate, and a turno
// moved by the coach stayed on its old day, until they happened to kill the app.

const STALE_MS = 10 * 60_000
let inflight: Promise<unknown> | null = null
let readAt = 0
let live: { pago: PagoInfo | null; turnos: Turnos | null; whatsapp?: string; leidoEl: number } | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

// ---- demo: the sample states are switchable from the Cuenta screen -------------
let demo: { estado: PagoEstado; rol: DemoRol } = { estado: estadoDePago(false), rol: 'sola' }
export function setDemoCuenta(next: Partial<typeof demo>) { demo = { ...demo, ...next }; emit() }
export function getDemoCuenta() { return demo }

function subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f) } }

export interface CuentaView {
  pago: PagoInfo | null
  turnos: Turnos | null
  config: PagoConfig
  leidoEl: number | null
  /** true until the first network answer lands (only matters with no cache) */
  cargando: boolean
}

export function refreshCuenta(): Promise<unknown> {
  if (isDemo()) return Promise.resolve()
  readAt = Date.now()
  inflight = fetchCuenta(getToken())
    .then((c) => { if (c) { live = c; emit() } else readAt = 0 }) // no answer: ask again next time
    .catch(() => { readAt = 0 })
  return inflight
}
/** The app came back to the front: re-read only if what we have is old. */
export function refreshCuentaIfStale(maxAge = STALE_MS): Promise<unknown> {
  return Date.now() - readAt < maxAge ? inflight ?? Promise.resolve() : refreshCuenta()
}

export function useCuenta(): CuentaView {
  // re-render on demo switches and on the background refresh
  useSyncExternalStore(subscribe, () => (isDemo() ? demo : live), () => null)
  const [cargando, setCargando] = useState(() => !isDemo() && !live && !cachedCuenta())
  useEffect(() => {
    if (isDemo()) return
    if (!live) live = cachedCuenta()
    refreshCuentaIfStale().finally(() => setCargando(false))
  }, [])

  if (isDemo()) {
    const pago = demoPago(demo.estado, demo.rol)
    return { pago, turnos: DEMO_TURNOS, config: pago.config ?? DEMO_CONFIG, leidoEl: Date.now(), cargando: false }
  }
  const c = live ?? cachedCuenta()
  return {
    pago: c?.pago ?? null,
    turnos: c?.turnos ?? null,
    // never the demo config here: its phone and alias are made up
    config: c?.pago?.config ?? { alias: '', whatsapp: c?.whatsapp },
    leidoEl: c?.leidoEl ?? null,
    cargando,
  }
}
