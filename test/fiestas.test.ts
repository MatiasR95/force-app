import { describe, it, expect } from 'vitest'
import { fiestas, snowing, REGALOS } from '../src/lib/fiestas'
import { currentEventTheme } from '../src/lib/eventTheme'
import { frame, planFor } from '../src/lib/exerciseMotion'

const on = (y: number, m: number, d: number) => new Date(y, m - 1, d, 10)

describe('fiestas — the Christmas season (Dec 8 → Jan 6)', () => {
  it('is off before the tree goes up and after Reyes', () => {
    expect(fiestas(on(2026, 12, 7))).toBeNull()
    expect(fiestas(on(2027, 1, 7))).toBeNull()
    expect(fiestas(on(2026, 7, 9))).toBeNull()
  })

  it('opens on December 8 with the advent calendar', () => {
    const f = fiestas(on(2026, 12, 8))!
    expect(f.phase).toBe('adviento')
    expect(f.door).toBe(8)
    expect(f.toNochebuena).toBe(16)
    expect(f.year).toBe(2026)
    expect(currentEventTheme(on(2026, 12, 8))!.id).toBe('navidad')
  })

  it('walks through Nochebuena, Navidad, fin de año and Reyes', () => {
    expect(fiestas(on(2026, 12, 23))!.toNochebuena).toBe(1)
    expect(fiestas(on(2026, 12, 24))!.phase).toBe('nochebuena')
    expect(fiestas(on(2026, 12, 25))!.phase).toBe('navidad')
    expect(fiestas(on(2026, 12, 25))!.door).toBeNull()
    expect(fiestas(on(2026, 12, 31))!.phase).toBe('fin')
    expect(fiestas(on(2027, 1, 1))!.phase).toBe('fin')
    const r = fiestas(on(2027, 1, 6))!
    expect(r.phase).toBe('reyes')
    expect(r.year).toBe(2026) // January belongs to the previous Christmas
  })

  it('snows until Christmas, then fireworks take over', () => {
    expect(snowing(fiestas(on(2026, 12, 10)))).toBe(true)
    expect(snowing(fiestas(on(2026, 12, 25)))).toBe(true)
    expect(snowing(fiestas(on(2026, 12, 27)))).toBe(false)
    expect(snowing(fiestas(on(2027, 1, 3)))).toBe(false)
  })

  it('has one gift behind each of the 24 doors', () => {
    expect(REGALOS).toHaveLength(24)
    REGALOS.forEach((r) => expect(r.trim().length).toBeGreaterThan(20))
  })
})

describe('festive exercise icons', () => {
  const moves: [string, Parameters<typeof planFor>[1]][] = [
    ['Sentadilla con barra', 'squat'], ['Press banca', 'push'], ['Peso muerto', 'hinge'],
    ['Remo con mancuerna', 'pull'], ['Plancha', 'core'], ['Press militar', 'push'],
  ]
  it('keeps the same number of paths on every frame (the rAF loop updates by index)', () => {
    for (const [name, pattern] of moves) {
      const plan = planFor(name, pattern)
      const n = frame(plan, 0, true).length
      expect(n).toBe(frame(plan, 0, false).length + 3 + 3 * 2)
      for (const t of [0.13, 0.37, 0.5, 0.71, 0.93]) expect(frame(plan, t, true).length).toBe(n)
    }
  })
  it('puts a hat on the lifter', () => {
    const prims = frame(planFor('Sentadilla con barra', 'squat'), 0.3, true)
    const hat = prims.find((p) => p.s === 'hat')!
    expect(hat.d).not.toBe('M0,0')
  })
})
