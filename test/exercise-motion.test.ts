import { describe, expect, it } from 'vitest'
import { frame, planFor, trackMisses, MOTIONS, pickMove } from '../src/lib/exerciseMotion'
import { GALLERY } from '../src/dev/galleryNames'

const T = Array.from({ length: 48 }, (_, i) => i / 48)

describe('exercise motion rig', () => {
  it('every gallery name renders a stable, finite frame sequence', () => {
    for (const n of GALLERY) {
      const plan = planFor(n, 'other')
      const first = frame(plan, 0)
      for (const t of T) {
        const f = frame(plan, t)
        expect(f.length, `${n} prim count @${t}`).toBe(first.length)
        f.forEach((p, i) => expect(p.s, `${n} style #${i}`).toBe(first[i].s))
        for (const p of f) expect(p.d, `${n} @${t}`).not.toMatch(/NaN|Infinity/)
      }
    }
  })

  it('no joint is ever asked to reach past its bones (no stretched or detached limbs)', () => {
    const bad: string[] = []
    for (const n of GALLERY) {
      const plan = planFor(n, 'other')
      trackMisses(true)
      for (const t of T) frame(plan, t)
      const m = trackMisses(false)!
      if (m.length) bad.push(`${n} (${plan.move}): ${m.length} misses, worst ${Math.max(...m).toFixed(1)}`)
    }
    expect(bad).toEqual([])
  })

  it('the gallery exercises every motion', () => {
    const used = new Set(GALLERY.map(n => planFor(n, 'other').move))
    const unused = Object.keys(MOTIONS).filter(k => !used.has(k))
    expect(unused).toEqual([])
  })

  it('keeps pickMove stable for the generic fallbacks', () => {
    expect(pickMove('xyz', 'hinge')).toBe('deadlift')
    expect(pickMove('xyz', 'core')).toBe('plank')
  })
})
