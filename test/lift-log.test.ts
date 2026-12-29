import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { ExerciseRow } from '../src/lib/types'

class MemStorage {
  private m = new Map<string, string>()
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null }
  setItem(k: string, v: string) { this.m.set(k, String(v)) }
  removeItem(k: string) { this.m.delete(k) }
  clear() { this.m.clear() }
}
const mem = new MemStorage()
vi.stubGlobal('localStorage', mem)

const log = await import('../src/lib/liftLog')
const store = await import('../src/lib/store')
const today = store.localDate()

beforeEach(() => { mem.clear() })

const row = (over: Partial<ExerciseRow> = {}): ExerciseRow => ({
  id: 'd1-1-x3', row: 5, name: 'Press Plano', slug: 'press-plano', pattern: 'push', section: 'big',
  reps: 5, sets: 3, repsRaw: '5', setsRaw: '3', load: { value: 30, perSide: true, unit: 'kg', raw: '30' },
  weeks: {}, techniques: [], notes: '', timeSec: null, isWarmupRamp: false,
  raw: { exercise: 'Press Plano', reps: '5', series: '3', obs: '' }, ...over,
} as unknown as ExerciseRow)

describe('the history of a lift', () => {
  it('is kept by name: accents, case and tempo digits do not split it, a real variant does', () => {
    expect(log.liftKey('Búlgaras TEMPO 3:1:0')).toBe(log.liftKey('bulgaras'))
    expect(log.liftKey('Sentadilla + 2¨')).not.toBe(log.liftKey('Sentadilla'))
    expect(log.liftKey('Press Plano Mancuernas')).not.toBe(log.liftKey('Press Plano'))
  })

  it('survives a new cycle, when every position in the plan starts over', () => {
    log.logLift('Press Plano', { d: '2026-11-20', x: 'd1-1-x3', s: [[30, 5], [32.5, 4]], side: 1 })
    store.setLastDone('d1-1-x3', { kg: 32.5, reps: 4, perSide: true, date: '2026-11-20', n: 'Press Plano' })
    store.resetForNewRoutine()
    expect(store.getLastDone('d1-1-x3')).toBeUndefined()
    // same lift, another slot of the new plan
    const last = log.lastTimeOf(row({ id: 'd3-3-x1' }))
    expect(last).toMatchObject({ kg: 32.5, reps: 4, perSide: true, date: '2026-11-20' })
    expect(last?.perSet?.['0']).toEqual({ kg: 30, reps: 5 })
  })

  it('does not show another lift that used to sit in this slot', () => {
    // the coach swapped it for a variation week, or inserted a row above it
    store.setLastDone('d1-1-x3', { kg: 12, reps: 12, perSide: true, date: '2026-12-01', n: 'Press Hombros' })
    expect(log.lastTimeOf(row())).toBeUndefined()
    log.logLift('Press Plano', { d: '2026-11-24', x: 'd1-1-x3', s: [[30, 5]], side: 1 })
    expect(log.lastTimeOf(row())).toMatchObject({ kg: 30, date: '2026-11-24' })
    // snapshots from before the name was stored still count
    store.setLastDone('d1-1-x3', { kg: 31, reps: 5, perSide: true, date: '2026-12-01' })
    expect(log.lastTimeOf(row())?.kg).toBe(31)
  })

  it('replaces the same row of the same day, and keeps the heavier of two rows', () => {
    log.logLift('Remo', { d: today, x: 'a', s: [[40, 10]] })
    log.logLift('Remo', { d: today, x: 'a', s: [[37.5, 10]] }) // weight fixed after closing it
    expect(log.liftHist('Remo')!.l).toHaveLength(1)
    expect(log.top(log.liftHist('Remo')!.l[0])).toEqual([37.5, 10])
    log.logLift('Remo', { d: today, x: 'b', s: [[20, 15]] })
    expect(log.top(log.liftHist('Remo')!.l[0])[0]).toBe(37.5)
    log.logLift('Remo', { d: today, x: 'b', s: [[50, 6]] })
    expect(log.top(log.liftHist('Remo')!.l[0])[0]).toBe(50)
  })

  it('takes back what a row logged today, wherever it was logged', () => {
    log.logLift('Remo', { d: '2026-12-01', x: 'a', s: [[40, 10]] })
    log.logLift('Remo', { d: today, x: 'a', s: [[42, 10]] })
    log.logLift('Jalón', { d: today, x: 'a', s: [[50, 10]] })
    log.unlogLift('a', today, 'Jalón')
    expect(log.liftHist('Remo')!.l.map((e) => e.d)).toEqual(['2026-12-01'])
    expect(log.liftHist('Jalón')).not.toBeNull()
    log.unlogLift('a')
    expect(log.liftHist('Jalón')).toBeNull()
  })

  it('never grows past its caps', () => {
    for (let i = 0; i < 40; i++) log.logLift('Curl', { d: `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, x: 'a', s: [[10, 10]] })
    expect(log.liftHist('Curl')!.l).toHaveLength(26)
    expect(log.liftHist('Curl')!.l[25].d).toBe('2026-02-12') // the newest stay
    for (let i = 0; i < 160; i++) log.logLift(`Ejercicio ${i}`, { d: '2026-03-01', x: 'a', s: [[10, 10]] })
    expect(log.allLifts()).toHaveLength(140)
    expect(log.liftHist('Curl')).toBeNull() // the one trained longest ago went first
  })

  it('reads a damaged store as empty', () => {
    for (const bad of ['null', '[]', '{{', '3']) {
      mem.setItem('force.liftLog', bad)
      expect(log.allLifts()).toEqual([])
      expect(log.liftHist('Remo')).toBeNull()
    }
  })
})

describe('best series and trend', () => {
  it('keeps the series nothing else beats in both weight and reps', () => {
    log.logLift('Sentadilla', { d: '2026-10-01', x: 'a', s: [[80, 5], [85, 3], [70, 5]] })
    log.logLift('Sentadilla', { d: '2026-10-08', x: 'a', s: [[70, 10], [80, 4], [85, 2]] })
    expect(log.bestSeries(log.liftHist('Sentadilla')!).map((b) => [b.kg, b.reps])).toEqual([[85, 3], [80, 5], [70, 10]])
  })

  it('strength moves with the reps too, and counts the bar', () => {
    log.logLift('Press Plano', { d: '2026-10-01', x: 'a', s: [[30, 5]], side: 1 })
    log.logLift('Press Plano', { d: '2026-10-08', x: 'a', s: [[30, 6]], side: 1 })
    const t = log.trend(log.liftHist('Press Plano')!)
    expect(t.metric).toBe('fuerza')
    expect(t.points.map((p) => Math.round(p.v))).toEqual([93, 96]) // 80 kg × 5, 80 kg × 6
  })

  it('falls back to the weight above 10 reps, and to the reps without weight', () => {
    log.logLift('Vuelos Laterales', { d: '2026-10-01', x: 'a', s: [[8, 15]], side: 1 })
    expect(log.trend(log.liftHist('Vuelos Laterales')!)).toMatchObject({ metric: 'kg', points: [{ v: 8 }] })
    log.logLift('Flexiones de brazo', { d: '2026-10-01', x: 'b', s: [[null, 12], [null, 14]] })
    expect(log.trend(log.liftHist('Flexiones de brazo')!)).toMatchObject({ metric: 'reps', points: [{ v: 14 }] })
  })

  it('compares by the total when the coach switched between per side and total', () => {
    log.logLift('Peso Muerto', { d: '2026-10-01', x: 'a', s: [[40, 5]], side: 1 }) // 100 on the bar
    log.logLift('Peso Muerto', { d: '2026-11-01', x: 'a', s: [[90, 5]] })
    const h = log.liftHist('Peso Muerto')!
    expect(log.unitOf(h)).toBe('total')
    expect(log.bestSeries(h)[0]).toMatchObject({ kg: 100, reps: 5 })
  })
})

describe('what today improved', () => {
  const two = (a: [number | null, number | null], b: [number | null, number | null], over = {}) => {
    mem.clear()
    log.logLift('Remo', { d: '2026-12-01', x: 'a', s: [a] })
    log.logLift('Remo', { d: today, x: 'a', s: [b], ...over })
    return log.gainOn('Remo')
  }
  it('more weight, or the same weight for more reps', () => {
    expect(two([40, 8], [42.5, 6])).toMatchObject({ from: [40, 8], to: [42.5, 6] })
    expect(two([40, 8], [40, 9])).not.toBeNull()
    expect(two([null, 10], [null, 12])).not.toBeNull()
  })
  it('says nothing when it did not improve or cannot be compared', () => {
    expect(two([40, 8], [40, 8])).toBeNull()
    expect(two([40, 8], [35, 12])).toBeNull()
    expect(two([null, 8], [20, 8])).toBeNull()             // band last time, weight today
    expect(two([40, 8], [42, 8], { side: 1 })).toBeNull()  // total against per side
    expect(two([40, 8], [42, 8], { how: 'Tempo 3″' })).toBeNull()
  })
})

describe('the first run', () => {
  const plan = (ex: ExerciseRow) => ({ totalWeeks: 4, days: [{ id: 'd1-1', label: 'DÍA 1', blocks: [{ tag: 'big', exercises: [ex] }] }] }) as never

  it('starts from the last time and the weeks already written down', () => {
    store.setLastDone('d1-1-x3', { kg: 32.5, reps: 5, perSide: true, date: '2026-12-15' })
    log.seedLiftLog(plan(row({ done: {
      2: { week: 2, date: '2026-12-08', plan: '5 × 3 · 30 kg/lado', did: '5 × 3 · 31,25 kg/lado', series: '1ª 30×5 · 2ª 31,25×5' },
      3: { week: 3, date: '2026-12-12', did: 'No lo hizo · me faltó tiempo' },
    } } as never)))
    const h = log.liftHist('Press Plano')!
    expect(h.l.map((e) => [e.d, log.top(e), e.side])).toEqual([['2026-12-08', [31.25, 5], 1], ['2026-12-15', [32.5, 5], 1]])
  })

  it('runs once, even when there was nothing to find', () => {
    log.seedLiftLog(plan(row()))
    expect(log.allLifts()).toEqual([])
    store.setLastDone('d1-1-x3', { kg: 32.5, reps: 5, perSide: true, date: '2026-12-15' })
    log.seedLiftLog(plan(row()))
    expect(log.allLifts()).toEqual([])
  })
})
