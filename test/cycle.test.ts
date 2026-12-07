import { describe, it, expect } from 'vitest'
import { parseRoutine } from '../src/lib/parser'
import { ENERO_2026 } from '../src/data/fixtureEnero2026'
import { weekChanges, weekFocus, weekTotals, weekRange, fmtRange, fiestasIn } from '../src/lib/cycle'
import type { Routine } from '../src/lib/types'

const routine = parseRoutine(ENERO_2026, 'demo')

describe('Plan · pronóstico del ciclo', () => {
  it('counts the work of a week: series, reps and load per rep', () => {
    const w1 = weekTotals(routine, 1), w3 = weekTotals(routine, 3)
    expect(w1.series).toBeGreaterThan(20)
    expect(w1.reps).toBeGreaterThan(w1.series)
    expect(w1.load).not.toBeNull()
    // Semana 3 is heavier per rep than Semana 1
    expect(w3.load!).toBeGreaterThan(w1.load!)
    // a single day only counts that day
    expect(weekTotals(routine, 1, 0).series).toBeLessThan(w1.series)
  })

  it('names the week by how its work moves, not by kilos alone', () => {
    expect(weekFocus(routine, 1).kind).toBe('base')
    expect(weekFocus(routine, 5).kind).toBe('repite')
    // Semana 3: Press/Sentadilla go heavier for fewer reps while accessories add a series
    const w3 = weekFocus(routine, 3)
    expect(w3.kind).toBe('intensidad')
    expect(w3.line).toMatch(/^Big One: más peso y menos repeticiones./)
  })

  it('reads more reps at the same weight as volume, fewer reps + more kg as intensity', () => {
    const row = (reps: number, sets: number, kg: number, weeks: Record<number, unknown>) => ({
      id: 'a', row: 0, name: 'Sentadilla', slug: 'sentadilla', pattern: 'squat', section: 'big', isWarmupRamp: false,
      reps, repsRaw: String(reps), timeSec: null, sets, setsRaw: String(sets), setOrdinal: null, plan: null,
      load: { value: kg, perSide: false, unit: 'kg', raw: `${kg}kg` }, techniques: [], notes: '', weeks,
      raw: { exercise: '', reps: '', series: '', obs: '' },
    })
    const cell = (week: number, reps: number, sets: number, kg?: number) => ({ week, reps, sets, raw: '', complex: false, inherit: false, col: 5,
      load: kg == null ? null : { value: kg, perSide: false, unit: 'kg', raw: `${kg}kg` } })
    const mk = (weeks: Record<number, unknown>) => ({
      title: 't', meta: { sessionsPerWeek: '', startDate: '', weeks: '3 semanas', goal: '' }, weeksAvailable: [1, 2, 3], totalWeeks: 3,
      style: 'weekly', parsedWarnings: [],
      days: [{ id: 'd1', label: 'DÍA 1', index: 0, warmup: '', weeks: [1, 2, 3], blocks: [{ tag: 'big', title: 'Big', circuit: false, rounds: null, timed: false, exercises: [row(5, 4, 100, weeks)] }] }],
    }) as unknown as Routine
    const vol = mk({ 2: cell(2, 8, 4) })
    expect(weekFocus(vol, 2).kind).toBe('volumen')
    const int = mk({ 2: cell(2, 3, 4, 110) })
    expect(weekFocus(int, 2).kind).toBe('intensidad')
    const des = mk({ 2: cell(2, 3, 3, 80) })
    expect(weekFocus(des, 2).kind).toBe('descarga')
  })

  it('says what changes from one week to the next', () => {
    const w3 = weekChanges(routine, 3)
    const press = w3.find((c) => c.name === 'Press Plano')!
    expect(press.kind).toBe('up')
    expect(press.to).toContain('30 kg')
    expect(weekChanges(routine, 1)).toEqual([])
    expect(weekChanges(routine, 5)).toEqual([])
  })

  it('maps plan weeks onto calendar days from the cycle\'s own weekday', () => {
    const phase = new Date(2026, 11, 3) // a Thursday anchor
    const r = weekRange(4, 3, '2026-12-08', phase)
    expect(r.start.getDate()).toBe(10)
    expect(fmtRange(r)).toBe('10–16 dic')
    expect(fmtRange(weekRange(7, 3, '2026-12-08', phase))).toBe('31 dic – 6 ene')
    // no anchor, no start date: Monday-based
    expect(weekRange(1, 1, '2026-12-10', null).start.getDay()).toBe(1)
  })

  it('finds the holidays a week runs through', () => {
    const wk = (a: [number, number, number]) => { const s = new Date(a[0], a[1] - 1, a[2], 12); return { start: s, end: new Date(s.getTime() + 6 * 86_400_000) } }
    expect(fiestasIn(wk([2026, 12, 21]))).toEqual(['navidad'])
    expect(fiestasIn(wk([2026, 12, 28]))).toEqual(['anio'])
    expect(fiestasIn(wk([2026, 12, 31]))).toEqual(['anio', 'reyes'])
    expect(fiestasIn(wk([2026, 12, 3]))).toEqual(['arbolito'])
    expect(fiestasIn(wk([2026, 11, 10]))).toEqual([])
  })
})
