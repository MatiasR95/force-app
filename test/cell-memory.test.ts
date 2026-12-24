import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { ExerciseRow } from '../src/lib/types'

const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v) },
  removeItem: (k: string) => { store.delete(k) },
  clear: () => store.clear(), key: () => null, length: 0,
} as Storage

// a relaunch = the module loaded again from zero, storage intact
const boot = async () => { vi.resetModules(); return import('../src/lib/sheetWrite') }
function mkEx(p: Partial<ExerciseRow>): ExerciseRow {
  return {
    id: 'x', row: 10, name: 'Sentadilla', slug: 'sentadilla', pattern: 'squat',
    section: 'big', isWarmupRamp: false, reps: 5, repsRaw: '5', timeSec: null,
    sets: 4, setsRaw: '4', setOrdinal: null, plan: null,
    load: { value: 28.75, perSide: true, unit: 'kg', raw: '28,75kg x lado' },
    techniques: [], notes: '', weeks: {},
    raw: { exercise: 'Sentadilla', reps: '5', series: '4', obs: '28,75kg x lado' },
    ...p,
  }
}
const lift = (raw: string, value: number) => mkEx({ row: 12, load: { value, perSide: false, unit: 'kg', raw }, raw: { exercise: 'Sentadilla', reps: '5', series: '4', obs: raw } })
const sheet = (cell: string) => { const v = Array.from({ length: 13 }, () => ['', '', '', '', '']); v[12][4] = cell; return v }

describe('the fingerprint of a second edit', () => {
  beforeEach(() => { store.clear(); store.set('force.planKey', JSON.stringify('enero')) })

  it('survives iOS throwing the page away', async () => {
    let m = await boot()
    expect(m.buildCellWrites(lift('60kg', 60), 1, { kg: 62.5 })[0]).toMatchObject({ prev: '60kg', value: '62,5kg' })
    m = await boot() // still on the saved copy: the screen says 60kg, the sheet already 62,5kg
    expect(m.buildCellWrites(lift('60kg', 60), 1, { kg: 65 })[0]).toMatchObject({ prev: '62,5kg', value: '65kg' })
  })

  it('the coach changing the cell wins over what we remember', async () => {
    const m = await boot()
    m.buildCellWrites(lift('60kg', 60), 1, { kg: 62.5 })
    expect(m.buildCellWrites(lift('70kg', 70), 1, { kg: 72.5 })[0].prev).toBe('70kg')
  })

  it('a coach putting the old number back is not mistaken for our edit in flight', async () => {
    const m = await boot()
    m.buildCellWrites(lift('60kg', 60), 1, { kg: 62.5 })
    m.settleCellMemory(sheet('62,5kg')) // our write landed
    m.settleCellMemory(sheet('60kg'))   // the coach put it back
    expect(m.buildCellWrites(lift('60kg', 60), 1, { kg: 65 })[0].prev).toBe('60kg')
  })

  it('a sheet read before our write landed keeps the memory', async () => {
    const m = await boot()
    m.buildCellWrites(lift('60kg', 60), 1, { kg: 62.5 })
    m.settleCellMemory(sheet('60kg'))
    expect(m.buildCellWrites(lift('60kg', 60), 1, { kg: 65 })[0].prev).toBe('62,5kg')
  })

  it('means nothing on another plan', async () => {
    const m = await boot()
    m.buildCellWrites(lift('60kg', 60), 1, { kg: 62.5 })
    store.set('force.planKey', JSON.stringify('febrero'))
    expect(m.buildCellWrites(lift('60kg', 60), 1, { kg: 65 })[0].prev).toBe('60kg')
  })
})
