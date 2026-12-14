import { useEffect, useSyncExternalStore } from 'react'
import { isDemo } from './api'
import { desdeNivel, friccion, HORAS_AVISO, iguales, periodoAnterior, puedeAvisar, recordar, type Friccion, type Nivel } from './friccion'
import { formatARS, mesDe, type PagoConfig } from './pagos'
import { getFriccionMem, getRoutineId, isBirthdayToday, setFriccionMem } from './store'
import { useCuenta } from './useCuenta'

// La escalera de cuota leída desde cualquier pantalla. Sale de la cuenta compartida
// (useCuenta) + lo que este teléfono recuerda (store: force.friccion). Un cambio de
// memoria ("Ya pagué") avisa a todas las pantallas a la vez.
//
// QA: en demo (`npm run dev`), `?friccion=0..4` fuerza un nivel.

const subs = new Set<() => void>()
let rev = 0
const emit = () => { rev++; subs.forEach((f) => f()) }
function subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f) } }

function demoNivel(): Nivel | null {
  if (!isDemo()) return null
  const v = new URLSearchParams(location.search).get('friccion')
  if (v == null) return null
  const n = Number(v)
  return n >= 0 && n <= 4 ? (Math.round(n) as Nivel) : null
}

export interface FriccionView extends Friccion {
  config: PagoConfig
  /** "diciembre" */
  mes: string | null
  monto: string | null
  /** recargo acumulado, ya formateado */
  recargo: string | null
  /** al día de verdad (este mes cargado y nada pendiente del anterior): libera la reserva */
  pagado: boolean
  /** el mes que figura pagado, para "vuelve el oro" */
  mesPagado: string | null
  /** ¿todavía puede pedir la pausa de 72 h este mes? */
  puedeAvisar: boolean
  /** "Ya pagué": pausa 72 h (si le toca) y devuelve el link de WhatsApp para avisar */
  avisarPago: () => string
}

export function useFriccion(): FriccionView {
  useSyncExternalStore(subscribe, () => rev, () => rev)
  const { pago, config } = useCuenta()
  const rutina = getRoutineId()
  const mem = getFriccionMem()

  // anota lo que se ve hoy (período vencido + rutina de ese momento)
  useEffect(() => {
    if (isDemo()) return
    const next = recordar(mem, pago, rutina)
    if (!iguales(next, mem)) { setFriccionMem(next); emit() }
  }, [pago, rutina]) // eslint-disable-line react-hooks/exhaustive-deps

  const demo = demoNivel()
  const memHoy = recordar(mem, pago, rutina)
  const f: Friccion = demo != null
    ? desdeNivel(demo, demo === 0 ? 0 : [0, 5, 11, 18, 25][demo], pago?.periodo ?? null)
    : friccion({ pago, config, ahora: new Date(), rutina, memoria: memHoy, cumple: isBirthdayToday() })
  const debeAnterior = !!pago && !!memHoy.deudas[periodoAnterior(pago.periodo)] && pago.pagoMesAnterior === false
  const pagado = demo != null ? demo === 0 : (pago?.estado === 'al_dia' && !debeAnterior)

  const mes = f.periodo ? mesDe(f.periodo) : null
  const semanas = Math.max(1, Math.ceil(f.diasAtraso / 7))
  const recargo = config.recargoSemanal && f.nivel ? formatARS(Math.min(semanas, 4) * config.recargoSemanal) : null
  const monto = pago?.monto != null ? formatARS(pago.monto) : null

  return {
    ...f,
    config,
    mes,
    monto,
    recargo,
    pagado,
    mesPagado: pago ? mesDe(pago.periodo) : null,
    puedeAvisar: puedeAvisar(mem, f.periodo),
    avisarPago: () => {
      const m = getFriccionMem()
      if (f.periodo && puedeAvisar(m, f.periodo)) {
        setFriccionMem({ ...m, aviso: { periodo: f.periodo, hasta: Date.now() + HORAS_AVISO * 3600_000 } })
        emit()
      }
      const txt = `¡Hola! Ya aboné la cuota de ${mes ?? 'este mes'}. Les aviso para que lo registren.`
      return `https://wa.me/${config.whatsapp ?? ''}?text=${encodeURIComponent(txt)}`
    },
  }
}
