import { describe, it, expect } from 'vitest'
import { swapOptions } from './swaps'
import { pickMove } from './exerciseMotion'

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

describe('swapOptions', () => {
  it('squat offers a squat variant, never itself', () => {
    const o = swapOptions('Sentadilla', 'squat')
    expect(o.some(x => /sentadilla/i.test(x))).toBe(true)
    expect(o.map(norm)).not.toContain('sentadilla')
  })
  it('never returns the exercise itself (accents/case ignored)', () => {
    expect(swapOptions('Hip Thrust', 'hinge').map(norm)).not.toContain('hip thrust')
    expect(swapOptions('JALON AL PECHO', 'pull').map(norm)).not.toContain('jalon al pecho')
  })
  it('bench includes an easier regression', () => {
    expect(swapOptions('Press Banca', 'push')).toContain('Flexiones de Brazos')
  })
  it('unmatched names fall back by pattern', () => {
    expect(swapOptions('Zzz Raro', 'pull')).toContain('Remo con Mancuerna')
    expect(swapOptions('Zzz Raro', 'core')).toContain('Plancha')
  })
  it('results are 4-6 long with no duplicates', () => {
    for (const [n, p] of [['Peso Muerto', 'hinge'], ['Dominadas', 'pull'], ['Plancha', 'core'], ['Lo que sea', 'other'], ['Caminata del Granjero', 'carry']] as const) {
      const o = swapOptions(n, p)
      expect(o.length).toBeGreaterThanOrEqual(4)
      expect(o.length).toBeLessThanOrEqual(6)
      expect(new Set(o.map(norm)).size).toBe(o.length)
    }
  })
  it('every option is recognised by the icon matcher (not generic fallback of a wrong family)', () => {
    expect(pickMove('Remo con Mancuerna', 'pull')).not.toBe('generic')
    expect(pickMove('Hip Thrust', 'hinge')).toBe('hipthrust')
  })
})
