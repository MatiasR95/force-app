import { describe, it, expect } from 'vitest'
import { computeYearRecap, pickArchetype, recapSeasonYear, yearGrid } from '../src/lib/yearRecap'
import type { SessionLog } from '../src/lib/store'
import type { RecordEntry } from '../src/lib/records'

const s = (date: string, extra: Partial<SessionLog> = {}): SessionLog => ({ date, dayId: 'd', ...extra })
const r = (iso: string, lift: string, kg: number, reps = 3): RecordEntry => ({ id: iso + lift, client: 'x', gender: 'M', lift, kg, reps, ts: iso })

describe('recapSeasonYear', () => {
  it('offers the current year in December and the closed one in January', () => {
    expect(recapSeasonYear(new Date(2026, 11, 1))).toBe(2026)
    expect(recapSeasonYear(new Date(2027, 0, 20))).toBe(2026)
    expect(recapSeasonYear(new Date(2026, 5, 1))).toBeNull()
  })
})

describe('computeYearRecap', () => {
  const sessions = [
    s('2025-12-30'), // other year: ignored
    s('2026-01-06', { durationMin: 60, kg: 4000, bigOne: 'Sentadilla' }), // Tue
    s('2026-01-13', { durationMin: 60, kg: 5000, bigOne: 'sentadilla' }), // Tue
    s('2026-01-20', { durationMin: 90, kg: 6000, bigOne: 'Sentadilla' }), // Tue
    s('2026-02-05', { durationMin: 60, kg: 2000 }),                        // Thu
  ]
  const records = [r('2026-01-06T22:00:00Z', 'sentadilla', 80), r('2026-01-20T22:00:00Z', 'sentadilla', 95), r('2025-11-01T12:00:00Z', 'sentadilla', 70)]
  const y = computeYearRecap({ year: 2026, name: 'Mati', sessions, records, checkins: ['2026-01-06', '2026-03-03'] })

  it('counts each trained day once, check-ins included, and only this year', () => {
    expect(y.sessions).toBe(4)
    expect(y.days).toEqual(['2026-01-06', '2026-01-13', '2026-01-20', '2026-02-05', '2026-03-03'])
    expect(y.firstDate).toBe('2026-01-06')
  })
  it('totals time and kilos honestly', () => {
    expect(y.hours).toBe(5) // 270 min
    expect(y.matches).toBe(3)
    expect(y.kg).toBe(17000)
    expect(y.comparison).toBe('un colectivo de línea') // emoji stripped
  })
  it('finds the favourite weekday and best month', () => {
    expect(y.weekday?.plural).toBe('los martes')
    expect(y.bestMonth?.label).toBe('enero')
  })
  it('measures the longest run of consecutive training weeks', () => {
    expect(y.streak).toEqual({ weeks: 3, from: '2026-01-06' })
  })
  it('reads records in the year and the best progression', () => {
    expect(y.records.count).toBe(2)
    expect(y.records.progress).toMatchObject({ from: 80, to: 95 })
    expect(y.recordDays).toContain('2026-01-20')
  })
  it('names the Big One of the year regardless of case', () => {
    expect(y.signature).toEqual({ name: 'Sentadilla', count: 3 })
  })
  it('does not invent hours when durations are missing', () => {
    const z = computeYearRecap({ year: 2026, name: '', sessions: [s('2026-01-01'), s('2026-01-02'), s('2026-01-03'), s('2026-01-04', { durationMin: 50 })], records: [] })
    expect(z.hours).toBeNull()
  })
})

describe('pickArchetype', () => {
  const base = { sessions: 60, firstHalf: 30, secondHalf: 30, records: 0, gainPct: 0, streak: 4, regularity: 0.5, tons: 20 }
  it('is humble for a short year', () => expect(pickArchetype({ ...base, sessions: 5 }).key).toBe('construccion'))
  it('spots a comeback', () => expect(pickArchetype({ ...base, firstHalf: 10, secondHalf: 40 }).key).toBe('remontada'))
  it('rewards climbing marks', () => expect(pickArchetype({ ...base, records: 7 }).key).toBe('ascenso'))
  it('rewards long streaks', () => expect(pickArchetype({ ...base, streak: 20 }).key).toBe('fondista'))
  it('falls back gently', () => expect(pickArchetype(base).key).toBe('constante'))
})

describe('yearGrid', () => {
  it('lays every day of the year on a Monday-first week grid', () => {
    const g = yearGrid(2026)
    expect(g).toHaveLength(365)
    expect(g[0]).toMatchObject({ date: '2026-01-01', row: 3, col: 0 }) // Thursday
    expect(g[364].date).toBe('2026-12-31')
  })
})
