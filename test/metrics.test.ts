import { describe, it, expect } from 'vitest'
import { planPlates, groupPlates } from '../src/lib/plates'
import { parseRoutine } from '../src/lib/parser'
import { ENERO_2026 } from '../src/data/fixtureEnero2026'
import { bigThreeE1RM, epley1RM, exerciseLoadKg, attendanceThisMonth, currentStreak, currentStreakWeeks, recentWeeks } from '../src/lib/metrics'

describe('planPlates', () => {
  it('decomposes 27.5/side on a 20kg bar with the fewest discs (20·15·10·5 + micros)', () => {
    const p = planPlates(27.5)
    expect(p.totalKg).toBe(75)
    expect(p.achievable).toBe(true)
    expect(p.plates).toEqual([20, 5, 2.5])
    expect(groupPlates(p.plates)).toEqual([{ kg: 20, count: 1 }, { kg: 5, count: 1 }, { kg: 2.5, count: 1 }])
  })
  it('flags an unachievable load with remainder', () => {
    const p = planPlates(1, 20, [25, 20, 10]) // 1kg can't be made
    expect(p.achievable).toBe(false)
    expect(p.remainder).toBe(1)
  })
})

describe('metrics on real routine', () => {
  const r = parseRoutine(ENERO_2026, 'Enero 2026')

  it('epley 1RM matches formula', () => {
    expect(epley1RM(100, 5)).toBeCloseTo(116.67, 1)
  })

  it('includes the bar in barbell big-lift load', () => {
    const press = r.days[0].blocks.find((b) => b.tag === 'big')!.exercises[0]
    // 27.5 x lado → 20 bar + 55 = 75
    expect(exerciseLoadKg(press)).toBe(75)
  })

  it('reports only the big three, in the classic order', () => {
    const e = bigThreeE1RM(r)
    const names = e.map((x) => x.slug)
    expect(names).toContain('peso-muerto')
    expect(names).toContain('press-plano')
    // sentadilla · peso muerto · press de banca — never sorted by weight, and never
    // more than one row per lift (the deadlift out-estimates the bench here, but the
    // card is a strength profile, not a leaderboard)
    expect(e.length).toBeLessThanOrEqual(3)
    const order = names.map((n) => (n.includes('sentadilla') ? 0 : n.includes('peso-muerto') ? 1 : 2))
    expect(order).toEqual([...order].sort((a, b) => a - b))
    // accessories and non-big-three lifts never appear on the strength card
    expect(names.some((n) => /curl|biceps|hombro|militar|remo|hip/.test(n))).toBe(false)
  })
})

describe('attendance', () => {
  const now = new Date('2026-06-23T12:00:00')
  it('counts unique training days this month', () => {
    const ci = ['2026-06-01', '2026-06-01', '2026-06-10', '2026-05-30']
    expect(attendanceThisMonth(ci, now)).toBe(2)
  })
  it('computes a streak ending today', () => {
    const ci = ['2026-06-23', '2026-06-22', '2026-06-21', '2026-06-19']
    expect(currentStreak(ci, now)).toBe(3)
  })

  it('weeks streak ignores skipped non-training days (Mon/Wed/Fri)', () => {
    // now = Tue 2026-06-23. Trained across 3 weeks; skipping days within a week is fine.
    const ci = [
      '2026-06-22', '2026-06-18', // this week (Mon 06-22) + week of 06-15 (Thu 06-18)
      '2026-06-16', '2026-06-11', // week of 06-15 (Tue) + week of 06-08 (Thu)
      '2026-06-09',               // week of 06-08 (Tue)
    ]
    expect(currentStreakWeeks(ci, now)).toBe(3)
  })

  it('weeks streak breaks when a whole week is missed', () => {
    const ci = ['2026-06-22', '2026-06-08'] // this week + 2 weeks ago (gap last week)
    expect(currentStreakWeeks(ci, now)).toBe(1)
  })

  it('recentWeeks: oldest first, current week last, gaps stay false', () => {
    const ci = ['2026-06-22', '2026-06-08'] // this week + 2 weeks ago
    expect(recentWeeks(ci, 4, now)).toEqual([false, true, false, true])
  })
})
