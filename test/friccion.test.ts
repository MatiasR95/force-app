import { describe, expect, it } from 'vitest'
import { friccion, nivelPorDias, periodoAnterior, puedeAvisar, recordar, type FriccionMemoria } from '../src/lib/friccion'
import { DEMO_CONFIG, demoPago, type PagoInfo } from '../src/lib/pagos'

const dic = (d: number) => new Date(2026, 11, d, 10)
const ene = (d: number) => new Date(2027, 0, d, 10)
const vacia: FriccionMemoria = { deudas: {} }
const fresca = (p: PagoInfo, ahora: Date): PagoInfo => ({ ...p, actualizadoAl: `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}-${String(ahora.getDate()).padStart(2, '0')}` })
const vencida = (d: number) => fresca(demoPago('vencida', 'sola', dic(d)), dic(d))
const run = (pago: PagoInfo | null, ahora: Date, memoria = vacia, extra: Partial<Parameters<typeof friccion>[0]> = {}) =>
  friccion({ pago, config: DEMO_CONFIG, ahora, rutina: 'dic#2026-12-01', memoria, ...extra })

describe('nivelPorDias', () => {
  it('week 1 â†’ 1, week 2 â†’ 2, then 3', () => {
    expect([0, 1, 7, 8, 14, 15, 40].map(nivelPorDias)).toEqual([0, 1, 1, 2, 2, 3, 3])
  })
})

describe('friccion', () => {
  it('on time, paid, last day: calma', () => {
    expect(run(fresca(demoPago('por_vencer', 'sola', dic(4)), dic(4)), dic(4)).nivel).toBe(0)
    expect(run(fresca(demoPago('ultimo_dia', 'sola', dic(10)), dic(10)), dic(10)).nivel).toBe(0)
    expect(run(fresca(demoPago('al_dia', 'sola', dic(20)), dic(20)), dic(20)).nivel).toBe(0)
  })

  it('climbs with the weeks late', () => {
    const f1 = run(vencida(14), dic(14))
    expect(f1.nivel).toBe(1)
    expect(f1.puerta).toBe('diaria')
    expect(f1.holdMs).toBe(0)
    expect(f1.recordsReserva).toBe(false)

    const f2 = run(vencida(21), dic(21))
    expect(f2.nivel).toBe(2)
    expect(f2.puerta).toBe('siempre')
    expect(f2.holdMs).toBe(2000)
    expect(f2.recordsReserva && f2.brilloPausa).toBe(true)
    expect(f2.sinBrillo).toBe(false)

    const f3 = run(vencida(28), dic(28))
    expect(f3.nivel).toBe(3)
    expect(f3.holdMs).toBe(3000)
    expect(f3.sinBrillo && f3.soloEstaSemana).toBe(true)
    expect(f3.sellada).toBe(false)
  })

  it('never reaches someone whose cuota another person pays, or who left', () => {
    expect(run(fresca(demoPago('vencida', 'me_pagan', dic(28)), dic(28)), dic(28)).nivel).toBe(0)
    expect(run({ ...vencida(28), activo: false }, dic(28)).nivel).toBe(0)
  })

  it('birthday and the kill switch turn it off', () => {
    expect(run(vencida(28), dic(28), vacia, { cumple: true }).nivel).toBe(0)
    expect(friccion({ pago: vencida(28), config: { ...DEMO_CONFIG, friccion: false }, ahora: dic(28), rutina: null, memoria: vacia }).nivel).toBe(0)
  })

  it('a stale sheet caps it at the first step', () => {
    const p = { ...vencida(28), actualizadoAl: '2026-12-20' }
    expect(run(p, dic(28)).nivel).toBe(1)
  })

  it('"Ya paguÃ©" pauses it for 72 h, once per month', () => {
    const memoria: FriccionMemoria = { deudas: {}, aviso: { periodo: '2026-12', hasta: dic(21).getTime() + 72 * 3600_000 } }
    expect(run(vencida(21), dic(21), memoria).nivel).toBe(0)
    expect(run(vencida(24), dic(24), memoria).nivel).toBe(2)
    expect(puedeAvisar(memoria, '2026-12')).toBe(false)
    expect(puedeAvisar(vacia, '2026-12')).toBe(true)
  })

  it('a new routine while owing seals it (level 4)', () => {
    const memoria: FriccionMemoria = { deudas: { '2026-12': { rutina: 'nov#2026-11-01' } } }
    const f = run(vencida(14), dic(14), memoria)
    expect(f.nivel).toBe(4)
    expect(f.sellada && f.sinBrillo && f.recordsReserva).toBe(true)
  })

  it('last month still owed + new routine: sealed even while this month is on time', () => {
    const memoria: FriccionMemoria = { deudas: { '2026-12': { rutina: 'dic#2026-12-01' } } }
    const p = { ...fresca(demoPago('por_vencer', 'sola', ene(4)), ene(4)), pagoMesAnterior: false }
    expect(run(p, ene(4), memoria, { rutina: 'ene#2027-01-04' }).nivel).toBe(4)
    // same routine: sin brillo, not sealed
    expect(run(p, ene(4), memoria, { rutina: 'dic#2026-12-01' }).nivel).toBe(3)
    // old backend (no field) or paid: nothing
    expect(run({ ...p, pagoMesAnterior: undefined }, ene(4), memoria, { rutina: 'ene#2027-01-04' }).nivel).toBe(0)
    expect(run({ ...p, pagoMesAnterior: true }, ene(4), memoria, { rutina: 'ene#2027-01-04' }).nivel).toBe(0)
  })

  it('no previous row alone is never debt (a new member has none)', () => {
    const p = { ...fresca(demoPago('por_vencer', 'sola', ene(4)), ene(4)), pagoMesAnterior: false }
    expect(run(p, ene(4), vacia).nivel).toBe(0)
  })
})

describe('recordar', () => {
  it('notes the first routine seen while overdue and keeps it', () => {
    const m1 = recordar(vacia, vencida(14), 'dic#a')
    expect(m1.deudas['2026-12']).toEqual({ rutina: 'dic#a' })
    const m2 = recordar(m1, vencida(20), 'ene#b')
    expect(m2.deudas['2026-12']).toEqual({ rutina: 'dic#a' })
  })

  it('forgets once paid, this month or the last one', () => {
    const m = recordar(vacia, vencida(14), 'a')
    expect(recordar(m, fresca(demoPago('al_dia', 'sola', dic(20)), dic(20)), 'a').deudas).toEqual({})
    const enero = { ...demoPago('por_vencer', 'sola', ene(3)), pagoMesAnterior: true }
    expect(recordar(m, enero, 'b').deudas).toEqual({})
  })

  it('periodoAnterior wraps the year', () => {
    expect(periodoAnterior('2027-01')).toBe('2026-12')
    expect(periodoAnterior('2026-12')).toBe('2026-11')
  })
})
