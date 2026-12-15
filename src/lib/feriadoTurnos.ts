// TURNOS DE FERIADO — the holiday sign-up that used to be a WhatsApp race.
// Staff decide each day in the Panel (medio día / cerramos); at the apertura time every
// member can take one spot, first come first served, CUPO per turno. Several days can be
// ahead at once (Carnaval is two in a row), each with its own sign-up. The SERVER decides the seat (Code.gs → asignarFeriado_); this file only
// reads the state and keeps the countdown honest with the server's clock.

import { FERIADOS } from './feriados'

export interface FeriadoTurno {
  hora: string        // 'HH:MM'
  cierra: number      // epoch ms — a turno closes when it starts
  ocupados: number
  nombres: string[]   // first names, in arrival order
}
export interface FeriadoEvento {
  fecha: string       // YYYY-MM-DD
  titulo: string
  apertura: number | null // epoch ms; null = announced, not open yet
  cupo: number
  horario: string     // "7 a 12"
  nota: string
  cerrado?: boolean   // the Panel said "ese día cerramos"
  turnos: FeriadoTurno[]
}
export type Como = 'elegido' | 'siguiente'
/** `antes`: the time they signed up for, when the gym later moved the start (7 → 8). */
export interface MiLugar { hora: string; lugar: number; como: Como; antes?: string }
/** One day: the sign-up and this member's spot in it. */
export interface FeriadoDia { evento: FeriadoEvento; mio: MiLugar | null }
/** What the server answers: every decided day ahead, in date order. */
export interface FeriadoDias { ahora: number; dias: FeriadoDia[] }
/** The one day a screen is looking at. */
export interface FeriadoEstado { ahora: number; evento: FeriadoEvento | null; mio: MiLugar | null }

export type Motivo = 'todavia' | 'turno' | 'cerrado' | 'lleno' | 'completo' | 'cerramos' | 'socio'
export type Resultado<E = FeriadoDias> =
  | { ok: true; hora: string; como: Como; ya?: boolean; estado: E }
  | { ok: false; motivo: Motivo; estado: E }

/**
 * pronto   — announced, no opening time yet
 * antes    — countdown to the opening
 * abierta  — sign-up open, there is room somewhere
 * completo — open but every open turno is full
 * cerrada  — every turno already started (the day is on)
 * cerramos — the gym does not open that holiday (set in the Panel)
 */
export type Fase = 'pronto' | 'antes' | 'abierta' | 'completo' | 'cerrada' | 'cerramos'

export const abierto = (t: FeriadoTurno, ahora: number) => ahora < t.cierra
export const libresDe = (t: FeriadoTurno, cupo: number) => Math.max(0, cupo - t.ocupados)

export function faseDe(ev: FeriadoEvento, ahora: number): Fase {
  if (ev.cerrado) return 'cerramos'
  if (ev.turnos.every((t) => !abierto(t, ahora))) return 'cerrada'
  if (ev.apertura == null) return 'pronto'
  if (ahora < ev.apertura) return 'antes'
  return ev.turnos.some((t) => abierto(t, ahora) && libresDe(t, ev.cupo) > 0) ? 'abierta' : 'completo'
}

/**
 * Which day to show. `fecha` (the member picked it) wins while that day exists; else what
 * matters most now: a sign-up that is open and they are not in, then their own spot, then
 * the nearest day.
 */
export function elegirDia(dias: FeriadoDia[], ahora: number, fecha?: string | null): FeriadoDia | null {
  const pedido = fecha ? dias.find((d) => d.evento.fecha === fecha) : undefined
  if (pedido) return pedido
  const f = (d: FeriadoDia) => faseDe(d.evento, ahora)
  return dias.find((d) => f(d) === 'abierta' && !d.mio)
    ?? dias.find((d) => d.mio && f(d) !== 'cerrada')
    ?? dias.find((d) => f(d) !== 'cerrada')
    ?? dias[0] ?? null
}

/** Free spots in the turnos that are still open. */
export const libresTotal = (ev: FeriadoEvento, ahora: number) =>
  ev.turnos.filter((t) => abierto(t, ahora)).reduce((n, t) => n + libresDe(t, ev.cupo), 0)

/** "Navidad" — the staff title, else the national holiday's name, else the date. */
export function tituloDe(ev: FeriadoEvento): string {
  return ev.titulo || FERIADOS.find((f) => f.date === ev.fecha)?.name || 'Feriado'
}

export interface Regresiva { d: number; h: number; m: number; s: number; total: number }
export function regresiva(ms: number): Regresiva {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return { d: Math.floor(total / 86400), h: Math.floor(total / 3600) % 24, m: Math.floor(total / 60) % 60, s: total % 60, total }
}
const p2 = (n: number) => String(n).padStart(2, '0')
/** "2 d 04:12:09" / "04:12:09" / "12:09" */
export function regresivaTexto(r: Regresiva): string {
  const hms = r.d || r.h ? `${p2(r.h)}:${p2(r.m)}:${p2(r.s)}` : `${p2(r.m)}:${p2(r.s)}`
  return r.d ? `${r.d} d ${hms}` : hms
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
/** An epoch in Argentina wall-clock parts (the phone may be set to any zone). */
function ar(ms: number) {
  const d = new Date(ms - 3 * 3600_000)
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay(), h: d.getUTCHours(), mi: d.getUTCMinutes() }
}
export const horaCorta = (hhmm: string) => hhmm.replace(/^0(\d)/, '$1') // '08:00' → '8:00'
/** "sábado 20 a las 20:00" (relative "hoy"/"mañana" against `ahora`) */
export function cuandoAbre(apertura: number, ahora: number): string {
  const a = ar(apertura), n = ar(ahora)
  const dia = Math.round((Date.UTC(a.y, a.mo, a.d) - Date.UTC(n.y, n.mo, n.d)) / 86_400_000)
  const hora = `${a.h}:${p2(a.mi)}`
  if (dia === 0) return `hoy a las ${hora}`
  if (dia === 1) return `mañana a las ${hora}`
  return `el ${DIAS[a.dow]} ${a.d} a las ${hora}`
}
/** "lun 8" — the label of a day in the day picker */
export function diaCorto(fecha: string): string {
  const d = new Date(fecha + 'T12:00:00')
  return `${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()}`
}
/** "jueves 25 de diciembre" */
export function fechaLarga(fecha: string): string {
  const d = new Date(fecha + 'T12:00:00')
  return `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`
}

/** A reminder 5 minutes before the opening, as an .ics the phone's calendar opens. */
export function icsApertura(ev: FeriadoEvento): string | null {
  if (ev.apertura == null) return null
  const z = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const t = tituloDe(ev)
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FORCE//Mi Rutina//ES', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:feriado-apertura-${ev.fecha}@force`, `DTSTAMP:${z(Date.now())}`,
    `DTSTART:${z(ev.apertura)}`, `DTEND:${z(ev.apertura + 15 * 60_000)}`,
    `SUMMARY:FORCE · Abre la inscripción de ${t}`,
    `DESCRIPTION:${ev.turnos.length} turnos de ${ev.cupo} lugares. Por orden de llegada: abrí la app de FORCE y anotate.`,
    'BEGIN:VALARM', 'TRIGGER:-PT5M', 'ACTION:DISPLAY', 'DESCRIPTION:En 5 minutos abre la inscripción', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n') + '\r\n'
}

/** The member's own turno on the day, as an .ics with a 1-hour alarm. */
export function icsMiTurno(ev: FeriadoEvento, hora: string): string {
  const [h, m] = hora.split(':').map(Number)
  const [y, mo, d] = ev.fecha.split('-').map(Number)
  const ini = Date.UTC(y, mo - 1, d, h + 3, m)
  const z = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FORCE//Mi Rutina//ES', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:feriado-turno-${ev.fecha}@force`, `DTSTAMP:${z(Date.now())}`,
    `DTSTART:${z(ini)}`, `DTEND:${z(ini + 60 * 60_000)}`, `SUMMARY:FORCE · Entrenar (${tituloDe(ev)})`,
    'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:Entrenás en FORCE en una hora', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n') + '\r\n'
}

// ---- demo: a believable live sign-up, so the screen can be seen without a backend ---
// `?feriado=antes` opens 75 s after load (watch the countdown land), `abierta`
// (default) is mid-rush, `lleno` has one seat left, `anotado` already has a spot.

const NOMBRES = ['Juli', 'Leo', 'Caro', 'Nico', 'Sofi', 'Tomi', 'Meli', 'Fede', 'Agus', 'Lu', 'Santi', 'Vicky',
  'Rami', 'Flor', 'Mati', 'Cami', 'Gonza', 'Pau', 'Seba', 'Ro', 'Maxi', 'Belu', 'Joaco', 'Mili', 'Eze', 'Lean', 'Vale', 'Facu']

export function demoEvento(ahora: number, modo: string): FeriadoEstado {
  const hoy = ar(ahora)
  const iso = `${hoy.y}-${p2(hoy.mo + 1)}-${p2(hoy.d)}`
  const fer = FERIADOS.find((f) => f.date > iso) ?? { date: `${hoy.y + 1}-01-01`, name: 'Año Nuevo' }
  const [y, mo, d] = fer.date.split('-').map(Number)
  const ocho = modo === 'movido'
  const horas = ocho ? ['08:00', '09:15', '10:30', '11:45'] : ['07:00', '08:15', '09:30', '10:45']
  const lleno = modo === 'lleno'
  const base = modo === 'antes' ? [0, 0, 0, 0] : lleno ? [8, 8, 7, 8] : [5, 8, 3, 6]
  let k = 0
  const turnos = horas.map((hora, i) => ({
    hora, cierra: Date.UTC(y, mo - 1, d, Number(hora.slice(0, 2)) + 3, Number(hora.slice(3))),
    ocupados: base[i], nombres: Array.from({ length: base[i] }, () => NOMBRES[k++ % NOMBRES.length]),
  }))
  const apertura = modo === 'antes' ? ahora + 75_000 : ahora - 4 * 60_000
  let mio: MiLugar | null = null
  if (modo === 'anotado' || ocho) {
    turnos[2].ocupados++; turnos[2].nombres.push('Vos')
    mio = { hora: horas[2], lugar: turnos[2].ocupados, como: 'elegido', ...(ocho ? { antes: '09:30' } : {}) }
  }
  const cerrado = modo === 'cerramos'
  return { ahora, mio, evento: { fecha: fer.date, titulo: fer.name, apertura, cupo: 8, horario: ocho ? '8 a 13' : '7 a 12', nota: '', cerrado, turnos } }
}

/** Demo: the days ahead. `?feriado=carnaval` = two in a row, spot in the first, second open. */
export function demoDias(ahora: number, modo: string): FeriadoDias {
  const dia = (m: string): FeriadoDia => { const s = demoEvento(ahora, m); return { evento: s.evento!, mio: s.mio } }
  if (modo !== 'carnaval') return { ahora, dias: [dia(modo)] }
  const corrido = (d: FeriadoDia, n: number, titulo: string): FeriadoDia => ({ ...d, evento: {
    ...d.evento, titulo, fecha: new Date(Date.parse(d.evento.fecha + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10),
    turnos: d.evento.turnos.map((t) => ({ ...t, cierra: t.cierra + n * 86_400_000 })) } })
  return { ahora, dias: [corrido(dia('anotado'), 0, 'Carnaval'), corrido(dia('abierta'), 1, 'Carnaval')] }
}

/** Demo only: one more member grabs a seat somewhere (the rush, simulated). */
export function demoOtroSeAnota(s: FeriadoEstado, rand = Math.random): FeriadoEstado {
  const ev = s.evento
  if (!ev || faseDe(ev, s.ahora) !== 'abierta') return s
  const open = ev.turnos.filter((t) => abierto(t, s.ahora) && libresDe(t, ev.cupo) > 0)
  // stop at ~85% so the demo never locks the visitor out
  if (open.length === 0 || libresTotal(ev, s.ahora) <= 4) return s
  const t = open[Math.floor(rand() * open.length)]
  const nombre = NOMBRES[Math.floor(rand() * NOMBRES.length)]
  return { ...s, evento: { ...ev, turnos: ev.turnos.map((x) => x === t ? { ...x, ocupados: x.ocupados + 1, nombres: [...x.nombres, nombre] } : x) } }
}

/** Demo mirror of the server rule (Code.gs asignarFeriado_). */
export function demoAsignar(s: FeriadoEstado, hora: string, planB: boolean): Resultado<FeriadoEstado> {
  const ev = s.evento
  const fail = (motivo: Motivo): Resultado<FeriadoEstado> => ({ ok: false, motivo, estado: s })
  if (ev?.cerrado) return fail('cerramos')
  if (!ev || ev.apertura == null || s.ahora < ev.apertura) return fail('todavia')
  const idx = ev.turnos.findIndex((t) => t.hora === hora)
  if (idx < 0) return fail('turno')
  if (s.mio?.hora === hora) return { ok: true, hora, como: s.mio.como, ya: true, estado: s }
  const libre = (t: FeriadoTurno) => abierto(t, s.ahora) && libresDe(t, ev.cupo) > 0
  const t = ev.turnos[idx]
  if (!abierto(t, s.ahora)) return fail('cerrado')
  let dest: FeriadoTurno | undefined = libre(t) ? t : undefined
  let como: Como = 'elegido'
  if (!dest) {
    if (!planB || s.mio) return fail('lleno')
    dest = [...ev.turnos.slice(idx + 1), ...ev.turnos.slice(0, idx).reverse()].find(libre)
    como = 'siguiente'
    if (!dest) return fail('completo')
  }
  const turnos = ev.turnos.map((x) => {
    let y = x
    if (s.mio && x.hora === s.mio.hora) {
      const nombres = x.nombres.filter((n) => n !== 'Vos')
      y = { ...x, ocupados: x.ocupados - 1, nombres }
    }
    if (x.hora === dest!.hora) y = { ...y, ocupados: y.ocupados + 1, nombres: [...y.nombres, 'Vos'] }
    return y
  })
  const lugar = turnos.find((x) => x.hora === dest!.hora)!.ocupados
  const estado = { ...s, evento: { ...ev, turnos }, mio: { hora: dest.hora, lugar, como } }
  return { ok: true, hora: dest.hora, como, estado }
}

export function demoBaja(s: FeriadoEstado): FeriadoEstado {
  if (!s.evento || !s.mio) return s
  const h = s.mio.hora
  return { ...s, mio: null, evento: { ...s.evento, turnos: s.evento.turnos.map((x) => x.hora === h ? { ...x, ocupados: x.ocupados - 1, nombres: x.nombres.filter((n) => n !== 'Vos') } : x) } }
}
