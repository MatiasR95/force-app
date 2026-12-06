import { describe, it, expect } from 'vitest'
import { proximoTurno, cuandoTurno, porDia, icsCuota, icsTurnos, diasDelMes, type Turnos } from '../src/lib/cuenta'
import { visibilidadEnInicio } from '../src/lib/pagos'

const T: Turnos = {
  fijos: [
    { dia: 'martes', hora: '19:45' },
    { dia: 'jueves', hora: '19:45' },
    { dia: 'lunes', hora: '08:15' },
  ],
  recuperos: [],
}
// domingo 6 de diciembre de 2026, 10:00
const dom = new Date(2026, 11, 6, 10, 0)

describe('próximo turno', () => {
  it('saltea el feriado del 8 de diciembre y lo informa', () => {
    // lunes 7 08:15 es el primero
    expect(proximoTurno(T, dom)).toMatchObject({ fecha: '2026-12-07', hora: '08:15', salteados: [] })
    // el martes 8 es feriado: desde el lunes a la noche el próximo es el jueves
    const p = proximoTurno(T, new Date(2026, 11, 7, 21, 0))!
    expect(p.fecha).toBe('2026-12-10')
    expect(p.salteados).toEqual([{ fecha: '2026-12-08', hora: '19:45', feriado: 'Inmaculada Concepción' }])
  })

  it('un turno que empezó hace poco sigue siendo "el de ahora"', () => {
    const p = proximoTurno(T, new Date(2026, 11, 7, 8, 50))!
    expect(p.fecha).toBe('2026-12-07')
    expect(cuandoTurno(p, new Date(2026, 11, 7, 8, 50))).toEqual({ dia: 'hoy', resto: 'en curso' })
  })

  it('cuenta la cuenta regresiva del día', () => {
    const ahora = new Date(2026, 11, 10, 17, 35)
    const p = proximoTurno(T, ahora)!
    expect(cuandoTurno(p, ahora)).toEqual({ dia: 'hoy', resto: 'en 2 h 10 min' })
  })

  it('respeta desde/hasta y suma recuperaciones', () => {
    const t: Turnos = {
      fijos: [{ dia: 'lunes', hora: '08:15', hasta: '2026-12-07' }, { dia: 'viernes', hora: '18:30', desde: '2026-12-18' }],
      recuperos: [{ fecha: '2026-12-09', hora: '10:45' }],
    }
    const p = proximoTurno(t, dom)!
    expect(p).toMatchObject({ fecha: '2026-12-09', hora: '10:45', recupero: true })
    const q = proximoTurno(t, new Date(2026, 11, 9, 13, 0))!
    expect(q.fecha).toBe('2026-12-18')
  })

  it('sin turnos no inventa nada', () => {
    expect(proximoTurno(null, dom)).toBeNull()
    expect(proximoTurno({ fijos: [], recuperos: [] }, dom)).toBeNull()
  })

  it('agrupa por día en orden de semana', () => {
    expect([...porDia(T.fijos).keys()]).toEqual(['lunes', 'martes', 'jueves'])
  })
})

describe('calendario', () => {
  it('la cuota: evento mensual dos días antes del límite, con alarma', () => {
    const ics = icsCuota({ alias: 'mi.alias', diaLimite: 10 }, dom)
    expect(ics).toContain('DTSTART;VALUE=DATE:20261208') // el 6, el 8 todavía viene
    expect(icsCuota({ alias: 'x' }, new Date(2026, 11, 9))).toContain('DTSTART;VALUE=DATE:20270108') // ya pasó → enero
    expect(ics).toContain('RRULE:FREQ=MONTHLY')
    expect(ics).toContain('Alias: mi.alias')
    expect(ics).toContain('BEGIN:VALARM')
  })

  it('los turnos: semanales, con el feriado excluido', () => {
    const ics = icsTurnos(T.fijos, dom)
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3)
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=TU')
    expect(ics).toContain('DTSTART;TZID=America/Argentina/Buenos_Aires:20261208T194500')
    expect(ics).toMatch(/EXDATE;TZID=America\/Argentina\/Buenos_Aires:20261208T194500/)
    expect(ics).toContain('TRIGGER:-PT60M')
  })
})

describe('cuota y socio inactivo', () => {
  it('a quien no entrena (sin turno ni pago el mes pasado) no se le reclama nada en Hoy', () => {
    expect(visibilidadEnInicio('vencida', new Date(2026, 11, 15), null, false)).toBe('oculta')
    expect(visibilidadEnInicio('vencida', new Date(2026, 11, 15), null, true)).toBe('tarjeta')
    expect(visibilidadEnInicio('vencida', new Date(2026, 11, 15), null)).toBe('tarjeta') // backend viejo
  })

  it('días del mes', () => {
    expect(diasDelMes('2026-02')).toBe(28)
    expect(diasDelMes('2026-12')).toBe(31)
  })
})
