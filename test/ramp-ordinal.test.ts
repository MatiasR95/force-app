import { describe, it, expect } from 'vitest'
import { parseRoutine } from '../src/lib/parser'
import { ENERO_2026 } from '../src/data/fixtureEnero2026'

describe('approach sets typed "1° · 2° · 2°"', () => {
  it('counts them in order, and starts over with each lift', () => {
    const r = parseRoutine(ENERO_2026, 'x')
    for (const d of r.days) {
      const ramps = d.blocks.flatMap((b) => b.exercises).filter((e) => e.setOrdinal != null)
      const by = new Map<string, number[]>()
      for (const e of ramps) by.set(e.slug, [...(by.get(e.slug) ?? []), e.rampPos!])
      for (const [slug, n] of by) expect(new Set(n).size, `${d.label} ${slug} ${n}`).toBe(n.length)
    }
    const first = r.days[0].blocks.flatMap((b) => b.exercises).filter((e) => e.setOrdinal != null).slice(0, 3)
    expect(first.map((e) => e.rampPos)).toEqual([1, 2, 3])
    expect(first.map((e) => e.setOrdinal)).toEqual([1, 2, 2]) // what the coach typed is kept
  })
})
