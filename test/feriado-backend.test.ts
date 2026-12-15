import { describe, it, expect } from 'vitest'
import codeGs from '../apps-script/Code.gs?raw'

// The holiday sign-up decides seats on the server — test the real Code.gs helpers.
const src = codeGs.replace(/\r\n/g, '\n')
const grab = (name: string) => {
  const i = src.indexOf(`function ${name}(`)
  if (i < 0) throw new Error(`${name} not found in Code.gs`)
  const eol = src.indexOf('\n', i)
  if (src.slice(i, eol).trimEnd().endsWith('}')) return src.slice(i, eol) // one-liner
  return src.slice(i, src.indexOf('\n}\n', i) + 2)
}
const varLine = (name: string) => {
  const i = src.indexOf(`var ${name} =`)
  if (i < 0) throw new Error(`${name} not found`)
  const eol = src.indexOf('\n', i)
  return src.slice(i, src.slice(i, eol).trimEnd().endsWith('{') ? src.indexOf('\n}\n', i) + 3 : eol + 1)
}
const vars = ['FERIADO_INICIOS', 'FERIADO_INICIO', 'FERIADO_CUPO', 'FERIADO_ABRE_DIAS', 'FERIADO_ABRE_HORA', 'FERIADO_MAX_DIAS', 'AR_OFFSET_H']
const fns = ['primerNombre_', 'msAr_', 'feriadoPos_', 'momentoMs_', 'feriadoApertura_', 'feriadoDecisiones_', 'feriadoProximos_', 'leerInscripciones_', 'asignarFeriado_', 'feriadoDia_', 'vistaFeriado_', 'vistaFeriados_']
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const gs = new Function(
  `${vars.map(varLine).join('\n')}\n${fns.map(grab).join('\n')}\nreturn { ${fns.map((n) => `${n}: ${n}`).join(', ')} }`,
)() as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const proximo = (dec: unknown, ahora: number) => gs.feriadoProximos_(dec, ahora)[0] ?? null
const AR = (iso: string) => Date.parse(iso + '-03:00')
const NAV = { '2026-12-25': { estado: 'medio', titulo: 'Navidad', momento: '2026-12-10 11:00', desde: '2026-12-10 11:00', inicio: '07:00', abre: '' } }
const ev = (o = {}) => ({ ...proximo(NAV, AR('2026-12-20T10:00:00')), ...o })
const fill = (hora: string, n: number, tag = hora) =>
  Array.from({ length: n }, (_, i) => ({ hora, id: `${tag}-${i}`, socio: `Socio ${i}`, como: 'elegido', pedido: '' }))
const OPEN = AR('2026-12-22T10:00:05')

describe('feriado — each day is decided in the Panel', () => {
  const d = (fecha: string, estado: string, nombre = '', momento = '', hora = '', abre = '') => ({ fecha, id: '', estado, nombre, momento, hora, abre })
  it('only decided days show up; half day is 7 a 12 in four turnos of 8, opening 3 days before at 10:00', () => {
    const dec = gs.feriadoDecisiones_([d('2026-12-24', 'medio', 'Nochebuena', '2026-12-10 11:00'), d('2026-12-25', 'cerrado', 'Navidad')])
    const e = proximo(dec, AR('2026-12-10T12:00:00'))
    expect(e.fecha).toBe('2026-12-24')
    expect(e.titulo).toBe('Nochebuena')
    expect(e.cerrado).toBe(false)
    expect(e.cupo).toBe(8)
    expect(e.turnos.map((t: { hora: string }) => t.hora)).toEqual(['07:00', '08:15', '09:30', '10:45'])
    expect(e.turnos[0].cierra).toBe(AR('2026-12-24T07:00:00'))
    expect(e.apertura).toBe(AR('2026-12-21T10:00:00'))
    // the 24th over: the 25th is next, shown as closed
    expect(proximo(dec, AR('2026-12-25T01:00:00'))).toMatchObject({ fecha: '2026-12-25', cerrado: true })
    expect(proximo(dec, AR('2026-12-26T00:00:01'))).toBeNull()
    expect(proximo({}, AR('2026-12-10T12:00:00'))).toBeNull()
  })
  it('last decision wins; «sin decidir» takes the day back off the app', () => {
    const dec = gs.feriadoDecisiones_([d('2026-12-24', 'cerrado'), d('2026-12-24', 'medio'), d('2026-12-31', 'medio'), d('2026-12-31', 'sin decidir')])
    expect(dec['2026-12-24'].estado).toBe('medio')
    expect(dec['2026-12-31']).toBeUndefined()
  })
  it('a Monday holiday opens the Friday before at 10:00', () => {
    expect(gs.feriadoApertura_('2026-10-12', '2026-09-30 11:00', '')).toBe(AR('2026-10-09T10:00:00'))
  })
  it('decided late: opens at the next 10:00, or right away if that is already the day', () => {
    expect(gs.feriadoApertura_('2026-12-24', '2026-12-22 09:30', '')).toBe(AR('2026-12-22T10:00:00'))
    expect(gs.feriadoApertura_('2026-12-24', '2026-12-22 15:00', '')).toBe(AR('2026-12-23T10:00:00'))
    expect(gs.feriadoApertura_('2026-12-24', '2026-12-23 15:00', '')).toBe(AR('2026-12-23T15:00:00'))
    expect(gs.feriadoApertura_('2026-12-24', '', '')).toBe(AR('2026-12-21T10:00:00'))
  })
  it('an opening set by hand in the Panel wins', () => {
    expect(gs.feriadoApertura_('2026-12-24', '2026-12-10 11:00', '2026-12-20 20:30')).toBe(AR('2026-12-20T20:30:00'))
    const dec = gs.feriadoDecisiones_([d('2026-12-24', 'medio', 'Nochebuena', '2026-12-10 11:00', '07:00', '2026-12-20 20:30')])
    expect(proximo(dec, AR('2026-12-10T12:00:00')).apertura).toBe(AR('2026-12-20T20:30:00'))
  })
  it('the start is decided late (7 or 8): it does not move the opening, and members keep their turno', () => {
    const filas = [
      d('2026-12-24', 'medio', 'Nochebuena', '2026-12-10 11:00', '07:00'),
      { fecha: '2026-12-24', id: 'A', nombre: 'Ana', estado: 'anotado', hora: '07:00', como: 'elegido', pedido: '' },
      { fecha: '2026-12-24', id: 'me', nombre: 'Yo', estado: 'anotado', hora: '09:30', como: 'elegido', pedido: '' },
      d('2026-12-24', 'medio', 'Nochebuena', '2026-12-23 12:00', '08:00'),
    ]
    const e = proximo(gs.feriadoDecisiones_(filas), AR('2026-12-23T13:00:00'))
    expect(e.horario).toBe('8 a 13')
    expect(e.turnos.map((t: { hora: string }) => t.hora)).toEqual(['08:00', '09:15', '10:30', '11:45'])
    expect(e.apertura).toBe(AR('2026-12-21T10:00:00'))
    const { activos } = gs.leerInscripciones_(filas, '2026-12-24', e.turnos.map((t: { hora: string }) => t.hora))
    expect(activos.map((a: { id: string; hora: string }) => `${a.id}@${a.hora}`)).toEqual(['A@08:00', 'me@10:30'])
    const v = gs.vistaFeriado_(e, activos, 'me')
    expect(v.mio).toEqual({ hora: '10:30', lugar: 1, como: 'elegido', antes: '09:30' })
  })
  it('a closed day refuses every sign-up', () => {
    const e = proximo({ '2026-12-25': { estado: 'cerrado', titulo: 'Navidad', momento: '' } }, AR('2026-12-20T10:00:00'))
    expect(e.cerrado).toBe(true)
    expect(gs.asignarFeriado_(e, [], 'me', '07:00', true, OPEN, 'p')).toEqual({ ok: false, motivo: 'cerramos' })
  })
})

describe('feriado — reading the Panel rows (append-only, last row wins)', () => {
  const r = (o: Record<string, string>) => ({ fecha: '2026-12-25', hora: '', id: '', nombre: '', estado: '', como: '', pedido: '', ...o })
  it('arrival order, changes move you to the back of the new turno, bajas free the spot', () => {
    const filas = [
      r({ id: 'A', nombre: 'Ana', estado: 'anotado', hora: '07:00' }),
      r({ id: 'B', nombre: 'Beto', estado: 'anotado', hora: '07:00' }),
      r({ id: 'C', nombre: 'Caro', estado: 'anotado', hora: '08:15' }),
      r({ estado: 'medio', nombre: 'Navidad' }),
      r({ id: 'A', nombre: 'Ana', estado: 'anotado', hora: '08:15', como: 'elegido' }),
      r({ id: 'B', estado: 'baja' }),
      r({ fecha: '2027-01-01', id: 'Z', estado: 'anotado', hora: '07:00' }),
    ]
    const { activos } = gs.leerInscripciones_(filas, '2026-12-25')
    expect(activos.map((a: { id: string; hora: string }) => `${a.id}@${a.hora}`)).toEqual(['C@08:15', 'A@08:15'])
  })
})

describe('feriado — who gets a seat', () => {
  it('nobody before the opening, not even by a second', () => {
    expect(gs.asignarFeriado_(ev(), [], 'me', '07:00', true, AR('2026-12-22T09:59:59'), 'p')).toEqual({ ok: false, motivo: 'todavia' })
  })
  it('first come first served, cupo 8', () => {
    expect(gs.asignarFeriado_(ev(), fill('07:00', 7), 'me', '07:00', false, OPEN, 'p')).toEqual({ ok: true, hora: '07:00', como: 'elegido' })
    expect(gs.asignarFeriado_(ev(), fill('07:00', 8), 'me', '07:00', false, OPEN, 'p')).toEqual({ ok: false, motivo: 'lleno' })
  })
  it('Plan B: next free turno after, then the closest before', () => {
    const a = [...fill('08:15', 8), ...fill('09:30', 8)]
    expect(gs.asignarFeriado_(ev(), a, 'me', '08:15', true, OPEN, 'p')).toEqual({ ok: true, hora: '10:45', como: 'siguiente' })
    const b = [...fill('08:15', 8), ...fill('09:30', 8), ...fill('10:45', 8)]
    expect(gs.asignarFeriado_(ev(), b, 'me', '09:30', true, OPEN, 'p').hora).toBe('07:00')
    expect(gs.asignarFeriado_(ev(), [...b, ...fill('07:00', 8)], 'me', '09:30', true, OPEN, 'p')).toEqual({ ok: false, motivo: 'completo' })
  })
  it('a turno that already started is closed, and Plan B skips it', () => {
    const late = AR('2026-12-25T07:30:00')
    expect(gs.asignarFeriado_(ev(), [], 'me', '07:00', true, late, 'p').motivo).toBe('cerrado')
    expect(gs.asignarFeriado_(ev(), fill('10:45', 8), 'me', '10:45', true, late, 'p').hora).toBe('09:30')
  })
  it('one spot per member: same turno is a no-op, a change only moves into room', () => {
    const mine = [{ hora: '07:00', id: 'me', socio: 'Yo', como: 'elegido', pedido: 'p1' }]
    expect(gs.asignarFeriado_(ev(), mine, 'me', '07:00', true, OPEN, 'p2')).toMatchObject({ ok: true, hora: '07:00', ya: true })
    expect(gs.asignarFeriado_(ev(), mine, 'me', '08:15', true, OPEN, 'p2')).toEqual({ ok: true, hora: '08:15', como: 'elegido' })
    expect(gs.asignarFeriado_(ev(), [...mine, ...fill('08:15', 8)], 'me', '08:15', true, OPEN, 'p2')).toEqual({ ok: false, motivo: 'lleno' })
  })
  it('a retried request (lost response) gets the same answer, not a second move', () => {
    const placed = [{ hora: '10:45', id: 'me', socio: 'Yo', como: 'siguiente', pedido: 'p1' }, ...fill('08:15', 8)]
    expect(gs.asignarFeriado_(ev(), placed, 'me', '08:15', true, OPEN, 'p1')).toEqual({ ok: true, hora: '10:45', como: 'siguiente', ya: true })
  })
})

describe('feriado — what a phone sees', () => {
  it('first names only, my seat number in arrival order, no ids', () => {
    const a = [{ hora: '07:00', id: 'x', socio: 'Julieta Pérez', como: 'elegido' }, { hora: '07:00', id: 'me', socio: 'Matias Rossi', como: 'siguiente' }]
    const v = gs.vistaFeriado_(ev(), a, 'me')
    expect(v.mio).toEqual({ hora: '07:00', lugar: 2, como: 'siguiente' })
    expect(v.evento.turnos[0]).toMatchObject({ ocupados: 2, nombres: ['Julieta', 'Matias'] })
    expect(JSON.stringify(v)).not.toContain('"id"')
    expect(gs.vistaFeriados_([], 'me', OPEN)).toEqual({ ahora: OPEN, dias: [] })
  })
})

describe('feriado — two holidays in a row (Carnaval)', () => {
  const d = (fecha: string, estado: string) => ({ fecha, id: '', estado, nombre: 'Carnaval', momento: '2027-01-20 11:00', hora: '07:00', abre: '' })
  const dec = gs.feriadoDecisiones_([d('2027-02-08', 'medio'), d('2027-02-09', 'medio')])
  it('both days are there, so the second can be taken before the first is over', () => {
    const ahora = AR('2027-02-06T10:00:01')
    const dias = gs.feriadoProximos_(dec, ahora)
    expect(dias.map((x: { fecha: string }) => x.fecha)).toEqual(['2027-02-08', '2027-02-09'])
    const st = dias.map((x: unknown) => ({ ev: x, activos: [] }))
    const martes = gs.feriadoDia_(st, '2027-02-09')
    expect(gs.asignarFeriado_(martes.ev, martes.activos, 'me', '07:00', false, ahora, 'p')).toMatchObject({ ok: true, hora: '07:00' })
    expect(gs.feriadoDia_(st, '2027-02-10')).toBeNull()
  })
  it('a closed Monday does not hide an open Tuesday', () => {
    const c = gs.feriadoDecisiones_([d('2027-02-08', 'cerrado'), d('2027-02-09', 'medio')])
    const v = gs.vistaFeriados_(gs.feriadoProximos_(c, AR('2027-02-07T12:00:00')).map((ev: unknown) => ({ ev, activos: [] })), 'me', 0)
    expect(v.dias.map((x: { evento: { cerrado: boolean } }) => x.evento.cerrado)).toEqual([true, false])
  })
})
