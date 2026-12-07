import { describe, it, expect } from 'vitest'
import { resumenCuota } from '../src/lib/cuotaResumen'
import { demoPago, DEMO_CONFIG, type PagoInfo } from '../src/lib/pagos'

const dic = (d: number) => new Date(2026, 11, d, 10, 0)
const cfg = { ...DEMO_CONFIG, recargoSemanal: 5000 }
// es-AR currency uses a no-break space after the $
const sp = (s: string | null | undefined) => s?.replace(/ /g, ' ')

describe('resumen de cuota para Inicio', () => {
  it('sin datos o socio inactivo: no aparece', () => {
    expect(resumenCuota(null, cfg, dic(3))).toBeNull()
    expect(resumenCuota({ ...demoPago('por_vencer', 'sola', dic(3)), activo: false }, cfg, dic(3))).toBeNull()
  })

  it('al día: tilde tranquilo con la fecha de pago, sin recargo', () => {
    const r = resumenCuota(demoPago('al_dia', 'sola', dic(7)), cfg, dic(7))!
    expect(r).toMatchObject({ tono: 'ok', titular: 'Pagada', recargo: null, puedePagar: false, pagadoDia: 2 })
    expect(r.sub).toContain('el 2 de diciembre')
  })

  it('días antes del límite: cuenta regresiva y el recargo que viene después', () => {
    const r = resumenCuota(demoPago('por_vencer', 'sola', dic(3)), cfg, dic(3))!
    expect(r).toMatchObject({ tono: 'calma', numero: 7, titular: '7 días' })
    expect(sp(r.monto)).toBe('$ 53.000')
    expect(r.recargo).toEqual({ enDias: 8, monto: 5000, acumulado: 0 })
    expect(sp(r.siguiente)).toBe('Desde el 11 se suman $ 5.000 por semana')
    expect(resumenCuota(demoPago('por_vencer', 'sola', dic(8)), cfg, dic(8))!.tono).toBe('pronto')
  })

  it('día 10: vence hoy', () => {
    expect(resumenCuota(demoPago('ultimo_dia', 'sola', dic(10)), cfg, dic(10))).toMatchObject({ tono: 'hoy', numero: 0 })
  })

  it('vencida: días de atraso, recargo acumulado y cuándo cae el próximo', () => {
    // día 11 = 1 día de atraso, ya corre la semana 1 → el próximo recargo cae el 18
    const r11 = resumenCuota(demoPago('vencida', 'sola', dic(11)), cfg, dic(11))!
    expect(r11).toMatchObject({ tono: 'vencida', numero: 1 })
    expect(r11.recargo).toEqual({ enDias: 7, monto: 5000, acumulado: 5000 })
    // día 17 = 7 días de atraso → mañana arranca la segunda semana
    const r17 = resumenCuota(demoPago('vencida', 'sola', dic(17)), cfg, dic(17))!
    expect(r17.recargo).toEqual({ enDias: 1, monto: 5000, acumulado: 5000 })
    expect(sp(r17.siguiente)).toBe('Mañana se suman $ 5.000 más')
    // día 18 = semana 2
    expect(resumenCuota(demoPago('vencida', 'sola', dic(18)), cfg, dic(18))!.recargo?.acumulado).toBe(10000)
  })

  it('sin recargo configurado: no promete uno', () => {
    const r = resumenCuota(demoPago('vencida', 'sola', dic(12)), { alias: 'x' }, dic(12))!
    expect(r.recargo).toBeNull()
    expect(r.siguiente).toBeNull()
  })

  it('a quien se la pagan: tono neutro, sin monto ni botón', () => {
    const p: PagoInfo = demoPago('vencida', 'me_pagan', dic(12))
    expect(resumenCuota(p, cfg, dic(12))).toMatchObject({ tono: 'neutro', titular: 'Beatriz', monto: null, puedePagar: false, recargo: null })
  })

  it('quien paga al grupo: plural cuando está paga', () => {
    expect(resumenCuota(demoPago('al_dia', 'pagadora', dic(5)), cfg, dic(5))!.titular).toBe('Pagadas')
  })
})
