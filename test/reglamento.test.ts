import { describe, expect, it } from 'vitest'
import { aceptar, avisoDeHoy, contarAviso, leerEstado, notaSeguimiento } from '../src/lib/reglamento'

const limpio = () => leerEstado(null)
const D = (d: number) => `2027-01-${String(d).padStart(2, '0')}`

describe('aviso del reglamento: 3 oportunidades', () => {
  it('starts on January 1 of the edition and stops when the year ends', () => {
    expect(avisoDeHoy(limpio(), '2026-12-31')).toBe(0)
    expect(avisoDeHoy(limpio(), D(1))).toBe(1)
    expect(avisoDeHoy(limpio(), '2027-11-20')).toBe(1) // someone who joins late still gets it
    expect(avisoDeHoy(limpio(), '2028-01-01')).toBe(0)
  })

  it('shows at most once per day, whatever the gap between visits', () => {
    let e = contarAviso(limpio(), D(1))
    expect(avisoDeHoy(e, D(1))).toBe(0)
    expect(contarAviso(e, D(1))).toBe(e)
    expect(avisoDeHoy(e, D(9))).toBe(2)
    e = contarAviso(e, D(9))
    expect(e.como).toBeUndefined()
    expect(avisoDeHoy(e, D(10))).toBe(3)
  })

  it('the third showing accepts by itself, in the same step', () => {
    const e = [D(1), D(2), D(5)].reduce(contarAviso, limpio())
    expect(e).toMatchObject({ como: 'auto', fecha: D(5) })
    expect(avisoDeHoy(e, D(6))).toBe(0)
    expect(notaSeguimiento(e)).toBe('Reglamento 2027: aceptado automáticamente en el aviso 3 de 3')
  })

  it('accepting ends it, and the first way it was accepted stays', () => {
    const e = aceptar(contarAviso(limpio(), D(1)), 'traba', D(1))
    expect(avisoDeHoy(e, D(2))).toBe(0)
    expect(aceptar(e, 'pagina', D(3))).toBe(e)
    expect(contarAviso(e, D(3))).toBe(e)
    expect(notaSeguimiento(e)).toBe('Reglamento 2027: aceptado en la app (cerró la traba), después de 1 aviso')
  })

  it('broken or last-season storage starts clean', () => {
    for (const raw of ['{', '3', '{"ed":"2026","dias":["2026-01-02"],"como":"auto"}', '{"ed":"2027"}']) {
      expect(leerEstado(raw)).toEqual({ ed: '2027', dias: [] })
    }
  })
})
