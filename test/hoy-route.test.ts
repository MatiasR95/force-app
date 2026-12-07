import { describe, it, expect } from 'vitest'
import { warmItems } from '../src/screens/hoy/route'
import { roundsWord } from '../src/components/DayView'

describe('Hoy route helpers', () => {
  it('splits the coach warm-up line into tickable chips with their dose', () => {
    expect(warmItems('Flexiones de brazo 8 x 2 + Tríceps Banda 1 brazo 8 x 2 + Remo Banda Verde 15 x 2')).toEqual([
      { name: 'Flexiones de brazo', dose: '8×2' },
      { name: 'Tríceps Banda 1 brazo', dose: '8×2' },
      { name: 'Remo Banda Verde', dose: '15×2' },
    ])
  })
  it('keeps a move without a dose, and returns nothing for an empty line', () => {
    expect(warmItems('Movilidad de cadera')).toEqual([{ name: 'Movilidad de cadera', dose: '' }])
    expect(warmItems('')).toEqual([])
  })
  it('says "1 vuelta", not "1 vueltas"', () => {
    expect(roundsWord('vueltas', 1)).toBe('vuelta')
    expect(roundsWord('vueltas', 4)).toBe('vueltas')
    expect(roundsWord('series', 1)).toBe('serie')
  })
})
