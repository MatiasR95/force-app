// La cuenta del socio: lo organizativo de FORCE que vive en el Panel de los coaches
// (turnos, bajas) y en el maestro de cobros (cuota, precios, cómo pagar).
//
// SOLO LECTURA. La app no anota a nadie en un turno ni registra un pago: lo hacen
// los coaches desde el Panel. Acá se muestra, y lo único que el socio "hace" es
// copiar un alias, avisar que pagó o llevarse sus turnos al calendario del teléfono.

import { DIA_LIMITE, type PagoConfig, type PagoInfo } from './pagos'
import { FERIADOS } from './feriados'

/** Un lugar fijo en un turno semanal, tal como lo tiene el Panel (`Turnos_Plantilla`). */
export interface TurnoFijo {
  dia: string        // 'lunes' … 'sabado' (sin tilde, como lo escribe el Panel)
  hora: string       // '19:45'
  desde?: string     // 'YYYY-MM-DD' si empieza más adelante
  hasta?: string     // 'YYYY-MM-DD' si ya tiene fecha de salida
}

/** Una recuperación puntual cargada por un coach (`Turnos_Datos`, estado `recupera`). */
export interface Recupero { fecha: string; hora: string }

export interface Turnos { fijos: TurnoFijo[]; recuperos: Recupero[] }

export interface Cuenta {
  pago: PagoInfo | null
  turnos: Turnos | null
  /** el WhatsApp de FORCE: viaja aunque no haya cuota (socios de baja) */
  whatsapp?: string
  /** cuándo se leyó del servidor (ms) — el pase dice "actualizado hace…" */
  leidoEl: number
}

// ---- días ------------------------------------------------------------------

export const DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'] as const
export const DIAS_SEMANA = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'] as const
const NOMBRE: Record<string, string> = {
  domingo: 'domingo', lunes: 'lunes', martes: 'martes', miercoles: 'miércoles',
  jueves: 'jueves', viernes: 'viernes', sabado: 'sábado',
}
export const nombreDia = (d: string): string => NOMBRE[norm(d)] ?? d
export const inicialDia = (d: string): string => nombreDia(d).charAt(0).toUpperCase()

function norm(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
}

const iso = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const minutos = (hora: string): number => {
  const [h, m] = hora.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

export function esFeriado(fecha: string): string | null {
  return FERIADOS.find((f) => f.date === fecha)?.name ?? null
}

/** Los días con turno (fijo o recuperación) de hoy al domingo, sin feriados.
 *  `null` si no hay turnos cargados (no sabemos cuándo viene). */
export function diasConTurnoEstaSemana(t: Turnos | null, ahora = new Date()): string[] | null {
  if (!t || (!t.fijos.length && !t.recuperos.length)) return null
  const out: string[] = []
  const dow = (ahora.getDay() + 6) % 7 // 0 = lunes
  for (let k = 0; k < 7 - dow; k++) {
    const d = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + k)
    const fecha = iso(d)
    const dia = DIAS[d.getDay()]
    const hay = t.fijos.some((f) => norm(f.dia) === dia && (!f.desde || f.desde <= fecha) && (!f.hasta || f.hasta > fecha))
      || t.recuperos.some((r) => r.fecha === fecha)
    if (hay && !esFeriado(fecha)) out.push(fecha)
  }
  return out
}

/** Los turnos fijos agrupados por día, en orden de semana. */
export function porDia(fijos: TurnoFijo[]): Map<string, TurnoFijo[]> {
  const m = new Map<string, TurnoFijo[]>()
  for (const d of DIAS_SEMANA) {
    const l = fijos.filter((t) => norm(t.dia) === d).sort((a, b) => minutos(a.hora) - minutos(b.hora))
    if (l.length) m.set(d, l)
  }
  return m
}

export interface ProximoTurno {
  fecha: string          // 'YYYY-MM-DD'
  hora: string
  /** minutos que faltan (negativo = empezó hace poco: "en curso") */
  enMin: number
  recupero: boolean
  /** feriados que se saltearon para llegar a este (el socio tiene que saberlo) */
  salteados: Array<{ fecha: string; hora: string; feriado: string }>
}

/** El próximo turno a partir de `ahora`, salteando feriados nacionales. Un turno que
 *  arrancó hace menos de 75 minutos sigue siendo "el de ahora" (estás entrenando). */
export function proximoTurno(t: Turnos | null, ahora = new Date()): ProximoTurno | null {
  if (!t || (!t.fijos.length && !t.recuperos.length)) return null
  const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes()
  const hoy = iso(ahora)
  const salteados: ProximoTurno['salteados'] = []
  for (let k = 0; k < 15; k++) {
    const d = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + k)
    const fecha = iso(d)
    const dia = DIAS[d.getDay()]
    const candidatos = [
      ...t.fijos
        .filter((f) => norm(f.dia) === dia && (!f.desde || f.desde <= fecha) && (!f.hasta || f.hasta > fecha))
        .map((f) => ({ hora: f.hora, recupero: false })),
      ...t.recuperos.filter((r) => r.fecha === fecha).map((r) => ({ hora: r.hora, recupero: true })),
    ].sort((a, b) => minutos(a.hora) - minutos(b.hora))
    for (const c of candidatos) {
      const enMin = (k === 0 ? minutos(c.hora) - ahoraMin : minutos(c.hora) - ahoraMin + diasEntre(hoy, fecha) * 1440)
      if (enMin < -75) continue
      const fer = esFeriado(fecha)
      if (fer) { if (!salteados.some((s) => s.fecha === fecha)) salteados.push({ fecha, hora: c.hora, feriado: fer }); continue }
      return { fecha, hora: c.hora, enMin, recupero: c.recupero, salteados }
    }
  }
  return null
}

function diasEntre(a: string, b: string): number {
  return Math.round((new Date(b + 'T12:00:00').getTime() - new Date(a + 'T12:00:00').getTime()) / 86_400_000)
}

/** "hoy 19:45 · en 2 h 10 min" / "mañana 08:15" / "jueves 19:45" */
export function cuandoTurno(p: ProximoTurno, ahora = new Date()): { dia: string; resto: string | null } {
  const dd = diasEntre(iso(ahora), p.fecha)
  const dia = dd === 0 ? 'hoy' : dd === 1 ? 'mañana' : dd < 7
    ? nombreDia(DIAS[new Date(p.fecha + 'T12:00:00').getDay()])
    : new Date(p.fecha + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric' })
  let resto: string | null = null
  if (dd === 0) {
    if (p.enMin <= 0) resto = 'en curso'
    else if (p.enMin < 60) resto = `en ${p.enMin} min`
    else if (p.enMin < 6 * 60) {
      const h = Math.floor(p.enMin / 60), m = p.enMin % 60
      resto = `en ${h} h${m ? ` ${m} min` : ''}`
    }
  }
  return { dia, resto }
}

// ---- cuota -----------------------------------------------------------------

export const diaLimite = (c?: PagoConfig | null): number => c?.diaLimite ?? DIA_LIMITE

/** Días del mes del período 'YYYY-MM'. */
export function diasDelMes(periodo: string): number {
  const [y, m] = periodo.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

// ---- calendario (.ics) ------------------------------------------------------
//
// La app no puede mandar notificaciones con el teléfono bloqueado sin un servidor de
// push. El calendario del teléfono sí: un evento con alarma que se repite solo. Por
// eso el recordatorio de la cuota y los turnos se "llevan" al calendario, una vez, y
// avisan para siempre sin depender de que la app esté abierta.

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
const ymd = (s: string) => s.replace(/-/g, '')
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

function calendario(eventos: string[]): string {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FORCE//Mi Rutina//ES', 'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH', ...eventos, 'END:VCALENDAR'].join('\r\n') + '\r\n'
}

/** Un recordatorio mensual dos días antes del límite, a las 10, que se repite solo. */
export function icsCuota(config: PagoConfig, hoy = new Date()): string {
  const lim = diaLimite(config)
  const dia = Math.max(1, lim - 2)
  let d = new Date(hoy.getFullYear(), hoy.getMonth(), dia)
  if (d < new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())) d = new Date(hoy.getFullYear(), hoy.getMonth() + 1, dia)
  const desc = [
    `La cuota de FORCE vence el ${lim} de cada mes.`,
    config.alias ? `Alias: ${config.alias}` : '',
    config.cvu ? `CVU: ${config.cvu}` : '',
    'Si podés, en efectivo en el local.',
  ].filter(Boolean).join('\n')
  return calendario([
    'BEGIN:VEVENT',
    `UID:force-cuota-recordatorio@force-app`,
    `DTSTAMP:${stamp()}`,
    `DTSTART;VALUE=DATE:${ymd(iso(d))}`,
    `DTEND;VALUE=DATE:${ymd(iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)))}`,
    'RRULE:FREQ=MONTHLY',
    `SUMMARY:${esc(`Cuota FORCE · vence el ${lim}`)}`,
    `DESCRIPTION:${esc(desc)}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(`Cuota FORCE: vence el ${lim}`)}`, 'TRIGGER:PT10H', 'END:VALARM',
    'END:VEVENT',
  ])
}

const BYDAY: Record<string, string> = { lunes: 'MO', martes: 'TU', miercoles: 'WE', jueves: 'TH', viernes: 'FR', sabado: 'SA' }

/** Cada turno fijo como evento semanal de una hora, con aviso 60 min antes.
 *  Los feriados nacionales que caen en un turno van como EXDATE: no suena. */
export function icsTurnos(fijos: TurnoFijo[], hoy = new Date()): string {
  const ev: string[] = []
  for (const t of fijos) {
    const by = BYDAY[norm(t.dia)]
    if (!by) continue
    // la primera fecha de ese día de semana desde hoy (o desde `desde`)
    const base = t.desde && t.desde > iso(hoy) ? new Date(t.desde + 'T12:00:00') : hoy
    const target = DIAS.indexOf(norm(t.dia) as typeof DIAS[number])
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + ((target - base.getDay() + 7) % 7))
    const [h, m] = t.hora.split(':')
    const hhmm = `${h.padStart(2, '0')}${(m ?? '00').padStart(2, '0')}00`
    const finMin = minutos(t.hora) + 60
    const fin = `${String(Math.floor(finMin / 60) % 24).padStart(2, '0')}${String(finMin % 60).padStart(2, '0')}00`
    const exdates = FERIADOS.filter((f) => f.date >= iso(d) && DIAS[new Date(f.date + 'T12:00:00').getDay()] === norm(t.dia))
      .map((f) => `${ymd(f.date)}T${hhmm}`)
    ev.push(
      'BEGIN:VEVENT',
      `UID:force-turno-${by}-${hhmm}@force-app`,
      `DTSTAMP:${stamp()}`,
      `DTSTART;TZID=America/Argentina/Buenos_Aires:${ymd(iso(d))}T${hhmm}`,
      `DTEND;TZID=America/Argentina/Buenos_Aires:${ymd(iso(d))}T${fin}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${by}${t.hasta ? `;UNTIL=${ymd(t.hasta)}T000000Z` : ''}`,
      ...(exdates.length ? [`EXDATE;TZID=America/Argentina/Buenos_Aires:${exdates.join(',')}`] : []),
      'SUMMARY:Entrenamiento · FORCE',
      'LOCATION:FORCE',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Entrenás en FORCE en una hora', 'TRIGGER:-PT60M', 'END:VALARM',
      'END:VEVENT',
    )
  }
  return calendario(ev)
}

/** Lleva un .ics al calendario: hoja de compartir en el teléfono (elige Calendario),
 *  descarga en la compu. Devuelve false si el navegador no dejó hacer ninguna. */
export async function abrirEnCalendario(ics: string, nombre: string): Promise<boolean> {
  const file = new File([ics], nombre, { type: 'text/calendar' })
  try {
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
    if (nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: 'FORCE' })
      return true
    }
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return true // lo cerró: no es un error
  }
  try {
    const url = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href = url; a.download = nombre; a.rel = 'noopener'
    document.body.appendChild(a); a.click(); a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 4000)
    return true
  } catch { return false }
}

// ---- muestra (solo demo) ---------------------------------------------------

export const DEMO_TURNOS: Turnos = {
  fijos: [
    { dia: 'lunes', hora: '19:45' },
    { dia: 'miercoles', hora: '19:45' },
    { dia: 'viernes', hora: '18:30' },
  ],
  recuperos: [],
}

export const DEMO_PRECIOS = [
  { dias: 1, monto: 49000 }, { dias: 2, monto: 51000 }, { dias: 3, monto: 53000 },
  { dias: 4, monto: 55000 }, { dias: 5, monto: 57000 }, { dias: 6, monto: 60000 },
]
