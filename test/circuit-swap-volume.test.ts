import { describe, it, expect } from 'vitest'
import { beatsMark, bigOneRows, itemKgDone, itemSeriesDone } from '../src/screens/Entrenar'
import { parseRoutine } from '../src/lib/parser'
import { ENERO_2026 } from '../src/data/fixtureEnero2026'

// "Cambiar" on one row of a circuit: the kilos of the day are the substitute's.
const day = parseRoutine(ENERO_2026, 'x').days.find((d) => d.blocks.some((b) => b.exercises.length > 1))!
const block = day.blocks.find((b) => b.exercises.length > 1 && b.exercises.some((e) => (e.load?.value ?? 0) > 0))!
const item = { type: 'circuit' as const, block, dup: 1 }
const ex = block.exercises.find((e) => (e.load?.value ?? 0) > 0)!

describe('volume of a circuit with a swapped lift', () => {
  it('counts what they lifted, not what the coach wrote for the other lift', () => {
    const plan = itemKgDone(item, 1, 2)
    const light = itemKgDone(item, 1, 2, { [ex.id]: { name: 'Otro', kg: 1, reps: 1 } as never })
    const heavy = itemKgDone(item, 1, 2, { [ex.id]: { name: 'Otro', kg: 100, reps: 10 } as never })
    expect(plan).toBeGreaterThan(0)
    expect(light).toBeLessThan(plan)
    expect(heavy - light).toBeCloseTo(2 * (1000 - 1), 0)
  })
})

// A timed block has one "Finalizado" button: it counted as ONE round of kilos.
describe('a timed block marked once', () => {
  const timed = { ...item, block: { ...block, timed: true, rounds: 4, exercises: block.exercises.map((e) => ({ ...e, sets: 4, weeks: {} })) } as never }
  const plain = { ...timed, block: { ...(timed.block as object), timed: false } as never }
  it('is worth all its rounds', () => {
    expect(itemKgDone(timed, 1, 1)).toBe(itemKgDone(plain, 1, 4))
    expect(itemSeriesDone(timed, 1, 1)).toBe(4 * block.exercises.length)
    expect(itemSeriesDone(timed, 1, 0)).toBe(0)
  })
  it('a normal round is one series of each exercise', () => {
    expect(itemSeriesDone(plain, 1, 2)).toBe(2 * block.exercises.length)
    expect(itemSeriesDone({ type: 'single', ex, section: 'big' } as never, 1, 3)).toBe(3)
  })
})

describe('the Big Ones on the share card', () => {
  const none = new Set<string>()
  it('are only the ones trained', () => {
    expect(bigOneRows([ex], 1, none, () => 3)).toHaveLength(1)
    expect(bigOneRows([ex], 1, none, () => 0)).toEqual([])
  })
  it('go by the lift that was done when it was changed', () => {
    expect(bigOneRows([ex], 1, none, () => 0, { [ex.id]: { name: 'Prensa', kg: 120, reps: 8 } }))
      .toEqual([{ name: 'Prensa', detail: '120 kg × 8', record: false }])
  })
})

describe('what counts as beating a mark', () => {
  const prev = { kg: 80, reps: 4 }
  it('more kilos, or the same kilos for more reps; matching it does not', () => {
    expect(beatsMark(82.5, 1, prev)).toBe(true)
    expect(beatsMark(80, 5, prev)).toBe(true)
    expect(beatsMark(80, 4, prev)).toBe(false)
    expect(beatsMark(77.5, 12, prev)).toBe(false)
  })
})
