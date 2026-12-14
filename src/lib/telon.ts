// El Telón: cómo Inicio da una noticia.
//
// Al entrar, lo que el socio todavía no vio baja como un telón sobre medio Inicio
// (avisos del gimnasio de la pestaña `novedades`, y la cuota vencida). Cuando lo
// leyó, o pasa el tiempo, se pliega en una cápsula bajo el saludo que sigue rotando
// los avisos hasta que vencen. Pedido de Matías, dic 2026 (elegido entre Telón,
// Isla y Mazo en /novedades-lab.html).
//
// Reglas:
//  - La cuota va primero y solo baja el telón si está vencida o vence hoy. Una vez
//    por día: notoria, pero no un portazo en cada apertura. La cápsula sí queda
//    siempre hasta que se cargue el pago.
//  - El día de tu cumpleaños la cuota no baja el telón (FORCE no le cobra a nadie
//    el día que cumple años, ver homeAlerts.ts); queda solo en la cápsula.
//  - Cada aviso del gimnasio baja una sola vez. Después vive en la cápsula hasta
//    su `hasta` (el backend ya filtra por fechas).
//
// Puro y testeable: el estado "visto" entra y sale por parámetro.

import type { NewsItem } from './api'
import type { CuotaResumen } from './cuotaResumen'
import { formatARS } from './pagos'

export type TelonKind = 'cuota' | 'cerrado' | 'horario' | 'info'

export interface TelonItem {
  /** estable entre aperturas: decide si ya se vio */
  id: string
  kind: TelonKind
  /** la línea chica de arriba */
  kicker: string
  titulo: string
  mensaje: string
  /** a mano (Caveat), un guiño del equipo. Nunca en la cuota. */
  nota?: string
  /** la versión de una línea para la cápsula */
  corto: string
  /** solo en la cuota */
  cuota?: { monto: number | null; dias: number | null; recargo: string | null; tono: CuotaResumen['tono'] }
}

const KIND: Record<string, TelonKind> = { cerrado: 'cerrado', horario: 'horario' }

/** Un id corto y estable a partir del texto del aviso (si lo editan, vuelve a bajar). */
export function newsId(n: NewsItem): string {
  const s = `${n.tipo}|${n.titulo}|${n.mensaje}|${n.desde ?? ''}`
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return `n${(h >>> 0).toString(36)}`
}

const NOTAS: Record<TelonKind, string | undefined> = {
  cerrado: '¡nos vemos a la vuelta!',
  horario: 'organizate con tiempo',
  info: undefined,
  cuota: undefined,
}

/** Lo que el telón puede contar hoy, en orden. `periodo` = 'YYYY-MM' de la cuota. */
export function telonItems(news: NewsItem[], cuota: CuotaResumen | null, periodo?: string): TelonItem[] {
  const out: TelonItem[] = []
  if (cuota && cuota.puedePagar && (cuota.tono === 'vencida' || cuota.tono === 'hoy')) {
    const vencida = cuota.tono === 'vencida'
    const d = cuota.numero ?? 0
    out.push({
      id: `cuota:${periodo ?? cuota.mes}`,
      kind: 'cuota',
      kicker: `Cuota de ${cuota.mes}`,
      titulo: vencida ? 'Tu cuota quedó pendiente' : 'Hoy vence tu cuota',
      mensaje: vencida
        ? `Vencía el ${cuota.limite}. Si ya la pagaste, avisanos y lo corregimos.`
        : 'Pagala hoy y te ahorrás el recargo.',
      corto: vencida
        ? `${cuota.monto ? `${cuota.monto} · ` : ''}${d} ${d === 1 ? 'día' : 'días'} de atraso`
        : `${cuota.monto ? `${cuota.monto} · ` : ''}vence hoy`,
      cuota: {
        monto: cuota.montoN,
        dias: vencida ? d : null,
        recargo: vencida
          ? cuota.recargo ? `+${formatARS(cuota.recargo.monto)} ${cuota.recargo.enDias === 1 ? 'mañana' : `en ${cuota.recargo.enDias} días`}` : null
          : cuota.recargo ? `Desde mañana suma ${formatARS(cuota.recargo.monto)}` : null,
        tono: cuota.tono,
      },
    })
  }
  for (const n of news) {
    if (!n?.titulo?.trim()) continue
    const kind = KIND[n.tipo] ?? 'info'
    out.push({
      id: newsId(n),
      kind,
      kicker: kind === 'cerrado' ? 'Aviso · cerramos' : kind === 'horario' ? 'Horario especial' : 'Novedad',
      titulo: n.titulo.trim(),
      mensaje: (n.mensaje ?? '').trim(),
      nota: NOTAS[kind],
      corto: n.titulo.trim(),
    })
  }
  return out
}

/** Qué ítems hacen bajar el telón al entrar. `seen` = id → día (YYYY-MM-DD) en que se vio. */
export function pendientes(items: TelonItem[], seen: Record<string, string>, hoy: string, cumple = false): TelonItem[] {
  return items.filter((it) => {
    if (it.kind === 'cuota') return !cumple && seen[it.id] !== hoy // una vez por día
    return !seen[it.id]                                               // una vez y listo
  })
}

/** Marca como vistos y poda lo que ya no está (avisos vencidos, cuotas viejas). */
export function marcarVistos(seen: Record<string, string>, ids: string[], vivos: string[], hoy: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const id of vivos) if (seen[id]) out[id] = seen[id]
  for (const id of ids) out[id] = hoy
  return out
}

/** Partes del título: los números van en dorado ("El 25 cerramos", "24 y 31, de 7 a 13"). */
export function tituloPartes(t: string): { w: string; num: boolean }[] {
  return t.split(/\s+/).filter(Boolean).map((w) => ({ w, num: /\d/.test(w) }))
}

/** Muestras para la vista previa (`?telon=demo`). Sin fecha a propósito. */
export const DEMO_NEWS: NewsItem[] = [
  { tipo: 'cerrado', titulo: 'El 25 cerramos', mensaje: 'Pasalo en familia. El viernes 26 volvemos a abrir a las 7.' },
  { tipo: 'horario', titulo: '24 y 31, de 7 a 13', mensaje: 'Medio día para entrenar y llegar con tiempo a la mesa.' },
  { tipo: 'info', titulo: 'Llegaron discos nuevos', mensaje: 'Más juegos de 1,25 y 2,5 para que nadie espere en las sentadillas.' },
]
