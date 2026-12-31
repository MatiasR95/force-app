// El estado del aviso del reglamento en este teléfono, y su fila en Seguimiento.
// Reglas en reglamento.ts. La fila viaja por el outbox de siempre (logInput guarda
// cualquier `kind`), así que no hizo falta tocar el Apps Script.
import { aceptar, avisoDeHoy, AVISO_KEY, contarAviso, EDICION, LEIDO_KEY, leerEstado, notaSeguimiento, type Como, type EstadoAviso } from './reglamento'
import { syncOutbox } from './api'
import { enqueue, getToken, localDate } from './store'

const leer = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
export const estadoReglamento = (): EstadoAviso => leerEstado(leer(AVISO_KEY))
export const reglamentoAceptado = (): boolean => !!estadoReglamento().como || leer(LEIDO_KEY) === EDICION

function guardar(antes: EstadoAviso, e: EstadoAviso) {
  if (e === antes) return
  try { localStorage.setItem(AVISO_KEY, JSON.stringify(e)) } catch { return } // sin lugar: no se registra algo que mañana se repetiría
  if (!e.como || antes.como) return
  enqueue('reglamento', { note: notaSeguimiento(e), date: e.fecha })
  syncOutbox(getToken()).catch(() => { /* queda en el outbox */ })
}

/** El aviso que toca hoy (0 = ninguno). Si ya lo cerró en la página, lo registra. */
export function avisoPendiente(hoy = localDate()): number {
  const e = estadoReglamento()
  if (!e.como && leer(LEIDO_KEY) === EDICION) { guardar(e, aceptar(e, 'pagina', hoy)); return 0 }
  return avisoDeHoy(e, hoy)
}
export function avisoVisto(hoy = localDate()): void { const e = estadoReglamento(); guardar(e, contarAviso(e, hoy)) }
export function aceptarReglamento(como: Como, hoy = localDate()): void {
  const e = estadoReglamento()
  guardar(e, aceptar(e, como, hoy))
  try { localStorage.setItem(LEIDO_KEY, EDICION) } catch { /* private mode */ } // la página lo muestra cerrado
}

/** Fila de Cuenta / Modo Simple y botón del aviso: misma página, misma vuelta. */
export const REGLAMENTO_URL = `${import.meta.env.BASE_URL}reglamento/?desde=app`
