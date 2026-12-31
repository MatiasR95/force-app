// El aviso del reglamento interno ("La traba", ene 2027). Puro y testeable: lo que
// está guardado entra y sale por parámetro.
//
// Reglas (Matías, dic 2026):
//  - Desde el 1 de enero de la edición, hasta 3 avisos, uno por día como máximo.
//  - Un aviso cuenta solo si estuvo en pantalla.
//  - Se acepta tocando "Acepto", corriendo la traba, o cerrándola al final de la página
//    del reglamento. Aceptar corta los avisos.
//  - El tercer aviso queda aceptado solo, y lo dice. El motivo es pagar la cuota y usar
//    la app, nunca "no contestaste".
// Temporada nueva: cambiar EDICION (y lo que lista CLAUDE.md). Todo arranca de cero.

export const EDICION = '2027'
export const MAX_AVISOS = 3
/** La página del reglamento escribe esta clave (= EDICION) cuando cierran la traba ahí. */
export const LEIDO_KEY = 'force.reglamento'
export const AVISO_KEY = 'force.reglamento.aviso'

export type Como = 'traba' | 'boton' | 'pagina' | 'auto'
export interface EstadoAviso {
  ed: string
  /** días (YYYY-MM-DD) en que el aviso estuvo en pantalla */
  dias: string[]
  como?: Como
  /** día en que quedó aceptado */
  fecha?: string
}

const nuevo = (): EstadoAviso => ({ ed: EDICION, dias: [] })

/** Lo guardado, o un estado limpio si falta, está roto o es de otra temporada. */
export function leerEstado(raw: string | null): EstadoAviso {
  try {
    const v = JSON.parse(raw || 'null')
    if (!v || v.ed !== EDICION || !Array.isArray(v.dias)) return nuevo()
    return { ...v, dias: v.dias.filter((d: unknown) => typeof d === 'string') }
  } catch { return nuevo() }
}

/** Qué aviso toca hoy: 1, 2 o 3. 0 = ninguno. */
export function avisoDeHoy(e: EstadoAviso, hoy: string): number {
  if (hoy.slice(0, 4) !== EDICION || e.como || e.dias.includes(hoy) || e.dias.length >= MAX_AVISOS) return 0
  return e.dias.length + 1
}

/** El aviso estuvo en pantalla. El tercero queda aceptado en el mismo paso, así que
 *  cerrar la app justo ahí no deja a nadie a mitad de camino. */
export function contarAviso(e: EstadoAviso, hoy: string): EstadoAviso {
  if (e.como || e.dias.includes(hoy)) return e
  const dias = [...e.dias, hoy]
  return dias.length >= MAX_AVISOS ? { ...e, dias, como: 'auto', fecha: hoy } : { ...e, dias }
}

export function aceptar(e: EstadoAviso, como: Como, hoy: string): EstadoAviso {
  return e.como ? e : { ...e, como, fecha: hoy }
}

const TEXTO: Record<Como, string> = {
  traba: 'aceptado en la app (cerró la traba)',
  boton: 'aceptado en la app (tocó Acepto)',
  pagina: 'leído y aceptado en la página del reglamento',
  auto: `aceptado automáticamente en el aviso ${MAX_AVISOS} de ${MAX_AVISOS}`,
}
/** La fila que queda en el Seguimiento del socio. */
export function notaSeguimiento(e: EstadoAviso): string {
  if (!e.como) return ''
  const vistos = e.como === 'auto' || !e.dias.length ? '' : `, después de ${e.dias.length} ${e.dias.length === 1 ? 'aviso' : 'avisos'}`
  return `Reglamento ${e.ed}: ${TEXTO[e.como]}${vistos}`
}
