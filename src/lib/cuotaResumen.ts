// La cuota resumida para Inicio: cuánto, si está paga y cuánto falta para el recargo.
//
// Inicio ahora muestra la cuota SIEMPRE (pedido de Matías, dic 2026), pero con un
// peso que sigue al calendario: al día es un tilde tranquilo, los primeros días es
// una cuenta regresiva en voz baja, y solo se pone urgente cerca del límite o
// vencida. Nunca acusa: la planilla se carga a mano (ver `pagos.ts`).
//
// Puro y testeable: la fecha entra por parámetro.

import { diasDelMes, diaLimite } from './cuenta'
import { diasVencida, formatARS, mesDe, semanasDeAtraso, type PagoConfig, type PagoInfo } from './pagos'

export type CuotaTono =
  | 'ok'       // pagada
  | 'calma'    // faltan más de 3 días para el límite
  | 'pronto'   // faltan 1 a 3 días
  | 'hoy'      // último día sin recargo
  | 'vencida'  // pasó el límite sin pago cargado
  | 'neutro'   // la paga otra persona del grupo

export interface CuotaResumen {
  mes: string
  tono: CuotaTono
  /** lo grande: "3 días", "Pagada", "Vence hoy", "Pendiente", "Beatriz" */
  titular: string
  /** la línea de abajo, en voz baja */
  sub: string
  /** número que manda en el widget (días que faltan o de atraso); null = no hay número */
  numero: number | null
  monto: string | null
  montoN: number | null
  limite: number
  diasMes: number
  hoy: number
  pagadoDia: number | null
  /** qué pasa después: el próximo recargo y cuándo cae. null sin recargo configurado o ya paga */
  recargo: { enDias: number; monto: number; acumulado: number } | null
  /** frase corta del próximo recargo, lista para mostrar */
  siguiente: string | null
  /** ¿puede pagar desde acá? (no a quien se la pagan) */
  puedePagar: boolean
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** `null` = no va en Inicio (sin datos, o ya no entrena). */
export function resumenCuota(pago: PagoInfo | null, config: PagoConfig, ahora = new Date()): CuotaResumen | null {
  if (!pago) return null
  if (pago.activo === false) return null
  const lim = diaLimite(config)
  const hoy = ahora.getDate()
  const g = pago.grupo
  const meLaPagan = !!g && !g.soyPagador
  const pagada = pago.estado === 'al_dia'
  const pagadoDia = pago.pagadoEl && pago.pagadoEl.slice(0, 7) === pago.periodo ? Number(pago.pagadoEl.slice(8)) : null
  const base = {
    mes: mesDe(pago.periodo),
    monto: !meLaPagan && pago.monto != null ? formatARS(pago.monto) : null,
    montoN: !meLaPagan ? pago.monto : null,
    limite: lim,
    diasMes: diasDelMes(pago.periodo),
    hoy,
    pagadoDia,
    puedePagar: !meLaPagan && !pagada,
  }

  if (meLaPagan) {
    return {
      ...base, tono: 'neutro', titular: g!.pagador, numero: null, recargo: null, siguiente: null,
      sub: pagada ? 'pagó tu cuota · al día' : 'paga tu cuota este mes',
    }
  }
  if (pagada) {
    const cuotas = g?.soyPagador ? `Las ${g.cuotasTotales} cuotas` : null
    return {
      ...base, tono: 'ok', titular: cuotas ? 'Pagadas' : 'Pagada', numero: null, recargo: null, siguiente: null,
      sub: pagadoDia ? `el ${pagadoDia} de ${base.mes}${pago.medio ? ` · ${pago.medio.toLowerCase()}` : ''}` : 'ya figura registrada',
    }
  }

  const r = config.recargoSemanal ?? 0
  if (pago.estado === 'vencida') {
    // the sheet can say "vencida" a few hours before the phone's calendar does: count at least one day
    const d = Math.max(1, diasVencida(ahora, lim))
    const semanas = Math.max(1, semanasDeAtraso(ahora, lim))
    const enDias = semanas * 7 + 1 - d
    const recargo = r ? { enDias, monto: r, acumulado: semanas * r } : null
    return {
      ...base, tono: 'vencida', titular: 'Pendiente', numero: d,
      sub: `${plural(d, 'día', 'días')} de atraso${recargo ? ` · recargo ${formatARS(recargo.acumulado)}` : ''}`,
      recargo,
      siguiente: recargo ? (enDias === 1 ? `Mañana se suman ${formatARS(r)} más` : `En ${enDias} días se suman ${formatARS(r)} más`) : null,
    }
  }

  const faltan = Math.max(0, lim - hoy)
  const recargo = r ? { enDias: faltan + 1, monto: r, acumulado: 0 } : null
  const siguiente = recargo ? `Desde el ${lim + 1} se suman ${formatARS(r)} por semana` : null
  if (pago.estado === 'ultimo_dia' || faltan === 0) {
    return { ...base, tono: 'hoy', titular: 'Vence hoy', numero: 0, sub: 'último día sin recargo', recargo, siguiente }
  }
  return {
    ...base, tono: faltan <= 3 ? 'pronto' : 'calma', titular: plural(faltan, 'día', 'días'), numero: faltan,
    sub: `para pagar · vence el ${lim}`, recargo, siguiente,
  }
}

/** The next recargo in a few words, for tight spots: "Recargo desde el 11" / "+$ 5.000 en 3 días". */
export function recargoCorto(c: CuotaResumen): string | null {
  if (!c.recargo) return null
  if (c.tono === 'vencida') return `+${formatARS(c.recargo.monto)} ${c.recargo.enDias === 1 ? 'mañana' : `en ${c.recargo.enDias} días`}`
  return `Recargo desde el ${c.limite + 1}`
}
