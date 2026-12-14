// La escalera de cuota: cuánta fricción pone la app cuando la cuota quedó pendiente.
//
// Diseño aprobado por Matías, dic 2026 (canvas "FORCE · Escalera de cuota"). La idea:
// NUNCA se bloquea entrenar. Lo de hoy siempre abre. Lo que se apaga es el brillo:
// compartir, la tabla de récords, las semanas que vienen. Al pagar, vuelve todo junto.
//
//   0 calma        al día, o todavía en plazo (1 al 10): nada cambia
//   1 aviso        semana 1 de atraso: tarjeta antes de Entrenar, una vez por día
//   2 pausa        semana 2: la tarjeta en cada sesión, Entrenar se mantiene 2 s,
//                  los récords quedan "en reserva", compartir y medallas en pausa
//   3 sin brillo   semana 3+: el dorado baja a gris, Plan muestra solo esta semana,
//                  los gráficos de Panel se desenfocan, Entrenar se mantiene 3 s
//   4 sellada      llegó una rutina nueva con la cuota impaga (o se debe el mes
//                  pasado y la rutina cambió): el ciclo se ve sellado, un pase por día
//
// Redes de seguridad, porque la planilla se carga a mano y puede estar atrasada:
//  - "Ya pagué" apaga todo 72 h (una vez por mes) mientras lo chequean.
//  - Planilla vieja (último pago cargado hace más de 3 días): tope nivel 1.
//  - Cumpleaños: nivel 0. FORCE no le cobra a nadie el día que cumple años.
//  - A quien le pagan la cuota (grupo familiar) nunca le llega nada.
//  - `friccion = no` en `pagos_config` la apaga para todos sin publicar.
//
// Puro y testeable: todo entra por parámetro.

import { diasVencida, type PagoConfig, type PagoInfo } from './pagos'

export type Nivel = 0 | 1 | 2 | 3 | 4

export interface Friccion {
  nivel: Nivel
  /** la tarjeta antes de Entrenar: nunca, una vez por día, o en cada sesión */
  puerta: 'off' | 'diaria' | 'siempre'
  /** cuánto hay que mantener apretado Arrancar (0 = un toque) */
  holdMs: number
  /** récords nuevos: se guardan pero no van a la tabla de FORCE hasta pagar */
  recordsReserva: boolean
  /** compartir y medallas nuevas en pausa */
  brilloPausa: boolean
  /** el dorado baja a gris */
  sinBrillo: boolean
  /** Plan muestra solo la semana actual; Panel desenfoca los gráficos */
  soloEstaSemana: boolean
  /** el ciclo nuevo se ve sellado: un pase por día */
  sellada: boolean
  /** días de atraso del mes que se debe (para los textos) */
  diasAtraso: number
  /** el período que se debe, 'YYYY-MM' */
  periodo: string | null
}

const CALMA: Friccion = {
  nivel: 0, puerta: 'off', holdMs: 0, recordsReserva: false, brilloPausa: false,
  sinBrillo: false, soloEstaSemana: false, sellada: false, diasAtraso: 0, periodo: null,
}

/** Lo que este teléfono recuerda entre aperturas (vive en `store.ts`). */
export interface FriccionMemoria {
  /** períodos que este teléfono vio vencidos → la rutina que había ese día */
  deudas: Record<string, { rutina: string | null }>
  /** "Ya pagué": hasta cuándo (ms) y de qué período. Una vez por período. */
  aviso?: { periodo: string; hasta: number } | null
}

export interface FriccionInput {
  pago: PagoInfo | null
  config: PagoConfig
  ahora: Date
  /** huella de la rutina que se ve hoy (`routineFingerprint`) */
  rutina: string | null
  memoria: FriccionMemoria
  cumple?: boolean
}

export const HORAS_AVISO = 72
const DIAS_PLANILLA_VIEJA = 3

/** 'YYYY-MM' del mes anterior. */
export function periodoAnterior(p: string): string {
  const y = Number(p.slice(0, 4)), m = Number(p.slice(5, 7))
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

/** Nivel por días de atraso: 1–7 → 1, 8–14 → 2, 15+ → 3. */
export function nivelPorDias(d: number): Nivel {
  if (d <= 0) return 0
  if (d <= 7) return 1
  if (d <= 14) return 2
  return 3
}

export function desdeNivel(nivel: Nivel, diasAtraso: number, periodo: string | null): Friccion {
  if (nivel === 0) return CALMA
  return {
    nivel,
    puerta: nivel === 1 ? 'diaria' : 'siempre',
    holdMs: nivel >= 3 ? 3000 : nivel === 2 ? 2000 : 0,
    recordsReserva: nivel >= 2,
    brilloPausa: nivel >= 2,
    sinBrillo: nivel >= 3,
    soloEstaSemana: nivel >= 3,
    sellada: nivel === 4,
    diasAtraso,
    periodo,
  }
}

function diasEntre(isoA: string, b: Date): number {
  const [y, m, d] = isoA.split('-').map(Number)
  if (!y || !m || !d) return 0
  const a = new Date(y, m - 1, d).getTime()
  const bb = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime()
  return Math.round((bb - a) / 86_400_000)
}

/** ¿Se puede pedir "Ya pagué" con pausa? Una vez por período. */
export function puedeAvisar(m: FriccionMemoria, periodo: string | null): boolean {
  return !!periodo && m.aviso?.periodo !== periodo
}

export function friccion(i: FriccionInput): Friccion {
  const { pago, config, ahora, memoria } = i
  if (!pago || config.friccion === false) return CALMA
  if (pago.activo === false) return CALMA
  if (pago.grupo && !pago.grupo.soyPagador) return CALMA
  if (i.cumple) return CALMA

  const lim = config.diaLimite ?? 10
  const anterior = periodoAnterior(pago.periodo)
  // el mes pasado: este teléfono lo vio vencido Y la planilla todavía no tiene la fila
  const debeAnterior = !!memoria.deudas[anterior] && pago.pagoMesAnterior === false

  let periodo: string | null = null
  let dias = 0
  let nivel: Nivel = 0
  if (debeAnterior) {
    // se debe un mes entero: como mínimo, sin brillo
    periodo = anterior
    dias = diasVencida(ahora, lim) + 20
    nivel = 3
  } else if (pago.estado === 'vencida') {
    periodo = pago.periodo
    dias = Math.max(1, diasVencida(ahora, lim))
    nivel = nivelPorDias(dias)
  }
  if (nivel === 0 || !periodo) return CALMA

  // "Ya pagué": 72 h sin nada mientras lo chequean
  if (memoria.aviso && memoria.aviso.periodo === periodo && ahora.getTime() < memoria.aviso.hasta) return CALMA

  // ¿Rutina nueva desde que se empezó a deber? → sellada
  const deuda = memoria.deudas[periodo]
  if (deuda && i.rutina && deuda.rutina && deuda.rutina !== i.rutina) nivel = 4

  // planilla vieja: puede que el pago esté y nadie lo cargó todavía
  if (pago.actualizadoAl && diasEntre(pago.actualizadoAl, ahora) > DIAS_PLANILLA_VIEJA) nivel = Math.min(nivel, 1) as Nivel

  return desdeNivel(nivel, dias, periodo)
}

/**
 * La memoria actualizada con lo que se ve hoy: anota el período vencido (con la rutina
 * de ese momento, la primera vez) y olvida lo que ya se pagó o es muy viejo.
 */
export function recordar(m: FriccionMemoria, pago: PagoInfo | null, rutina: string | null): FriccionMemoria {
  if (!pago) return m
  const deudas: FriccionMemoria['deudas'] = {}
  const anterior = periodoAnterior(pago.periodo)
  for (const [p, v] of Object.entries(m.deudas)) {
    if (p === pago.periodo && pago.estado === 'al_dia') continue          // pagó este mes
    if (p === anterior && pago.pagoMesAnterior === true) continue         // pagó el mes pasado
    if (p !== pago.periodo && p !== anterior) continue                    // más viejo: se olvida
    deudas[p] = v
  }
  if (pago.estado === 'vencida' && !deudas[pago.periodo]) deudas[pago.periodo] = { rutina }
  const aviso = m.aviso && (m.aviso.periodo === pago.periodo || m.aviso.periodo === anterior) ? m.aviso : null
  return { deudas, aviso }
}

export function iguales(a: FriccionMemoria, b: FriccionMemoria): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}
