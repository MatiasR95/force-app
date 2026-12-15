import { describe, it, expect } from 'vitest'
import {
  cuandoAbre, demoAsignar, demoBaja, demoDias, demoEvento, elegirDia, demoOtroSeAnota, faseDe, libresTotal, regresiva, regresivaTexto,
  type FeriadoEvento,
} from '../src/lib/feriadoTurnos'

const AR = (iso: string) => Date.parse(iso + '-03:00')
const ev = (o: Partial<FeriadoEvento> = {}): FeriadoEvento => ({
  fecha: '2026-12-25', titulo: 'Navidad', apertura: AR('2026-12-20T20:00:00'), cupo: 8, horario: '7 a 12', nota: '',
  turnos: ['07:00', '08:15'].map((h) => ({ hora: h, cierra: AR(`2026-12-25T${h}:00`), ocupados: 0, nombres: [] })),
  ...o,
})

describe('feriado — phases', () => {
  it('pronto → antes → abierta → completo → cerrada', () => {
    expect(faseDe(ev({ apertura: null }), AR('2026-12-19T10:00:00'))).toBe('pronto')
    expect(faseDe(ev(), AR('2026-12-20T19:59:59'))).toBe('antes')
    expect(faseDe(ev(), AR('2026-12-20T20:00:00'))).toBe('abierta')
    const full = ev({ turnos: ev().turnos.map((t) => ({ ...t, ocupados: 8 })) })
    expect(faseDe(full, AR('2026-12-21T10:00:00'))).toBe('completo')
    expect(faseDe(ev(), AR('2026-12-25T08:15:00'))).toBe('cerrada')
  })
  it('free seats only count turnos that have not started', () => {
    expect(libresTotal(ev(), AR('2026-12-25T07:30:00'))).toBe(8)
  })
  it('a day the Panel closed beats every other phase, and the demo refuses seats', () => {
    expect(faseDe({ ...ev(), cerrado: true }, AR('2026-12-21T20:00:05'))).toBe('cerramos')
    const s = demoEvento(Date.now(), 'cerramos')
    expect(demoAsignar(s, '07:00', true)).toMatchObject({ ok: false, motivo: 'cerramos' })
  })
})

describe('feriado — clock copy', () => {
  it('countdown text', () => {
    expect(regresivaTexto(regresiva(65_000))).toBe('01:05')
    expect(regresivaTexto(regresiva(3 * 3600_000 + 5_000))).toBe('03:00:05')
    expect(regresivaTexto(regresiva(26 * 3600_000))).toBe('1 d 02:00:00')
    expect(regresiva(-5).total).toBe(0)
  })
  it('says when it opens in Argentina time, whatever the phone zone', () => {
    expect(cuandoAbre(AR('2026-12-20T20:00:00'), AR('2026-12-20T09:00:00'))).toBe('hoy a las 20:00')
    expect(cuandoAbre(AR('2026-12-20T20:00:00'), AR('2026-12-19T23:59:00'))).toBe('mañana a las 20:00')
    expect(cuandoAbre(AR('2026-12-20T20:00:00'), AR('2026-12-17T10:00:00'))).toBe('el domingo 20 a las 20:00')
  })
})

describe('feriado — demo mirror of the server rule', () => {
  it('Plan B moves to the next free, a change never bounces you', () => {
    const now = Date.now()
    const s = demoEvento(now, 'abierta') // 08:15 is full
    const r = demoAsignar(s, '08:15', true)
    expect(r.ok && r.hora).toBe('09:30')
    expect(r.ok && r.como).toBe('siguiente')
    expect(demoAsignar(s, '08:15', false)).toMatchObject({ ok: false, motivo: 'lleno' })
    const back = demoBaja(r.estado)
    expect(back.mio).toBeNull()
    expect(back.evento!.turnos[2].ocupados).toBe(s.evento!.turnos[2].ocupados)
  })
  it('the simulated rush never fills the last seats', () => {
    let s = demoEvento(Date.now(), 'abierta')
    for (let i = 0; i < 100; i++) s = demoOtroSeAnota(s)
    expect(libresTotal(s.evento!, s.ahora)).toBeGreaterThanOrEqual(4)
  })
})

describe('feriado — the gym moves the start from 7 to 8', () => {
  it('the demo ticket keeps the turno and remembers the old time', () => {
    const s = demoEvento(Date.now(), 'movido')
    expect(s.evento?.horario).toBe('8 a 13')
    expect(s.mio).toMatchObject({ hora: '10:30', antes: '09:30' })
  })
})

describe('feriado — which day to show', () => {
  const now = Date.now()
  const { dias } = demoDias(now, 'carnaval') // in on the first day, second one open
  it('an open sign-up they are not in comes before their own spot', () => {
    expect(elegirDia(dias, now)).toBe(dias[1])
  })
  it('the day the member picked wins, while it exists', () => {
    expect(elegirDia(dias, now, dias[0].evento.fecha)).toBe(dias[0])
    expect(elegirDia(dias, now, '2020-01-01')).toBe(dias[1])
  })
  it('in on both: the nearest spot; nothing ahead: null', () => {
    expect(elegirDia([dias[0], { ...dias[1], mio: dias[0].mio }], now)).toBe(dias[0])
    expect(elegirDia([], now)).toBeNull()
  })
})
