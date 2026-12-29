import { describe, it, expect } from 'vitest'
import { planPlates, groupPlates } from '../src/lib/plates'
import { parseRoutine } from '../src/lib/parser'
import { ENERO_2026 } from '../src/data/fixtureEnero2026'
import { bigThreeE1RM, cycleTonnage, dayWork, epley1RM, exerciseLoadKg, routineTonnage, seriesOf, weeklySetVolume, attendanceThisMonth, currentStreak, currentStreakWeeks, recentWeeks } from '../src/lib/metrics'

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

// The Panel read every row's own numbers, which are its WEEK 1: two months into a cycle
// "Fuerza estimada" was still the first week's.
describe('plan metrics follow the week', () => {
  const r = parseRoutine(ENERO_2026, 'Enero 2026')
  const big = r.days[0].blocks.find((b) => b.tag === 'big')!.exercises[0]
  const plan = {
    ...r, totalWeeks: 3,
    days: [{ ...r.days[0], blocks: [{ ...r.days[0].blocks.find((b) => b.tag === 'big')!, exercises: [{
      ...big, name: 'Press Plano', reps: 5, sets: 3, plan: null, weeks: {
        2: { raw: '5X4 30kg x lado', reps: 5, sets: 4, load: { value: 30, perSide: true, unit: 'kg', raw: '30' } },
        3: { raw: '3X2+1X2 35kg x lado', complex: true, plan: [3, 3, 1, 1], reps: null, sets: null, load: { value: 35, perSide: true, unit: 'kg', raw: '35' } },
      },
    }] }] }],
  } as never as typeof r
  const row = plan.days[0].blocks[0].exercises[0]

  it('estimated strength uses this week top series', () => {
    expect(bigThreeE1RM(plan, 1)[0].topSetKg).toBe(75)
    expect(bigThreeE1RM(plan, 2)[0]).toMatchObject({ topSetKg: 80, reps: 5 })
    expect(bigThreeE1RM(plan, 3)[0]).toMatchObject({ topSetKg: 90, reps: 3 })
  })

  it('series counts and volume too', () => {
    expect([1, 2, 3].map((w) => seriesOf(row, w))).toEqual([3, 4, 4])
    expect(dayWork(plan.days[0], 2).series).toBe(4)
    expect(weeklySetVolume(plan, 2).push).toBe(4)
  })

  it('the cycle tonnage adds up every week, not the first one', () => {
    expect(routineTonnage(plan, 1)).toBe(75 * 5 * 3)
    expect(routineTonnage(plan, 3)).toBe(90 * (3 + 3 + 1 + 1))
    expect(cycleTonnage(plan)).toBe(75 * 15 + 80 * 20 + 90 * 8)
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
