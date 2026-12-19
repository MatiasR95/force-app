import { describe, it, expect } from 'vitest'
import type { Block, ExerciseRow, RoutineDay, SectionTag } from './types'
import {
  pairing, familyOf, pendingDays, currentRotation, expandPulled, mergeDay, coveredDays,
  suggestPull, slotsLeft, togglePick, type PullPlan,
} from './pull'
import { rotationWeek } from './week'

const ex = (dayId: string, i: number, name: string, pattern: ExerciseRow['pattern'] = 'other'): ExerciseRow => ({
  id: `${dayId}-x${i}`, row: i, name, slug: name.toLowerCase(), pattern, section: 'big', isWarmupRamp: false,
  reps: 5, repsRaw: '5', timeSec: null, sets: 4, setsRaw: '4', setOrdinal: null, plan: null,
  load: { value: 30, perSide: false, unit: 'kg', raw: '30kg' }, techniques: [], notes: '', weeks: {},
  raw: { exercise: name, reps: '5', series: '4', obs: '' },
})
const block = (tag: SectionTag, exercises: ExerciseRow[]): Block => ({ tag, title: tag === 'big' ? 'The Big One' : 'Accesorios', circuit: false, rounds: null, timed: false, exercises })
const day = (n: number, big: string, acc: string[] = [], ramp = false): RoutineDay => {
  const id = `d${n}`
  const bigEx = ex(id, 1, big)
  const blocks: Block[] = []
  if (ramp) blocks.push(block('ramp', [{ ...ex(id, 0, big), isWarmupRamp: true, section: 'ramp' }]))
  blocks.push(block('big', [bigEx]))
  if (acc.length) blocks.push(block('accessory', acc.map((a, k) => ({ ...ex(id, 2 + k, a), section: 'accessory' }))))
  return { id, label: `DÍA ${n}`, index: n, warmup: '', weeks: [1], blocks }
}
const routine = {
  days: [
    day(1, 'Sentadilla'), day(2, 'Press Plano'), day(3, 'Peso Muerto'),
    day(4, 'Z Press', ['Press Arnold', 'Elevaciones laterales'], true),
    day(5, 'Dominadas', ['Jalón al pecho', 'Curl martillo']),
    day(6, 'Peso muerto rumano', ['Búlgaras']),
  ],
}
const s = (date: string, dayId: string, pulled?: string[]) => ({ date, dayId, ...(pulled ? { pulled } : {}) })

describe('pairing', () => {
  it('reads the families from the lift name', () => {
    expect(familyOf({ name: 'Z Press', pattern: 'push' })).toBe('vpush')
    expect(familyOf({ name: 'Dominadas lastradas', pattern: 'pull' })).toBe('vpull')
    expect(familyOf({ name: 'Remo con mancuerna', pattern: 'pull' })).toBe('hpull')
    expect(familyOf({ name: 'Peso muerto rumano', pattern: 'hinge' })).toBe('hinge')
  })
  it('classifies realistic gym names', () => {
    const f = (name: string) => familyOf({ name, pattern: 'other' })
    expect(f('Press Plano')).toBe('hpush')
    expect(f('Press Inclinado')).toBe('hpush')
    expect(f('Press Militar')).toBe('vpush')
    expect(f('Remo Helms')).toBe('hpull')
    expect(f('Face Pull')).toBe('hpull')
    expect(f('Dominadas Supinas')).toBe('vpull')
    expect(f('Jalón al pecho')).toBe('vpull')
    expect(f('Peso Muerto')).toBe('hinge')
    expect(f('RDL Unipodal')).toBe('hinge')
    expect(f('Hip thrust')).toBe('hinge')
    expect(f('GHD')).toBe('hinge')
    expect(f('Sentadilla Low Bar')).toBe('squat')
    expect(f('Sentadilla con pausa en el pecho')).toBe('squat')
    expect(f('Sentadilla búlgara SSB')).toBe('lunge')
    expect(f('Step Down')).toBe('lunge')
    expect(f('Zancadas')).toBe('lunge')
    expect(f('Press de piernas')).toBe('squat')
    expect(f('Bíceps curl')).toBe('arms')
    expect(f('Tríceps francés')).toBe('arms')
    expect(f('Curl femoral')).toBe('hinge')
    expect(f('Fondos')).toBe('hpush')
    expect(f('Plancha')).toBe('core')
    expect(f('Batir la olla')).toBe('core')
    expect(f('Abdominales ruedita')).toBe('core')
    expect(f('Burpees')).toBe('other')
  })
  it('offers a superserie only for push + pull', () => {
    expect(pairing({ name: 'Z Press', pattern: 'push' }, { name: 'Dominadas', pattern: 'pull' }).superset).toBe(true)
    expect(pairing({ name: 'Press Plano', pattern: 'push' }, { name: 'Remo con barra', pattern: 'pull' }).rank).toBe(3)
  })
  it('keeps upper + lower Big Ones apart, but ranks them above same-pattern pairs', () => {
    const p = pairing({ name: 'Press Plano', pattern: 'push' }, { name: 'Peso Muerto', pattern: 'hinge' })
    expect(p.superset).toBe(false)
    expect(p.rank).toBe(1)
  })
  it('warns about the low back when a hinge meets another heavy lower lift', () => {
    expect(pairing({ name: 'Sentadilla', pattern: 'squat' }, { name: 'Peso Muerto', pattern: 'hinge' }).text).toMatch(/espalda baja/)
  })
  it('keeps two pushes (or two pulls) apart', () => {
    expect(pairing({ name: 'Press Militar', pattern: 'push' }, { name: 'Press Plano', pattern: 'push' }).superset).toBe(false)
  })
  it('keeps two heavy leg lifts apart', () => {
    const p = pairing({ name: 'Sentadilla', pattern: 'squat' }, { name: 'Peso Muerto', pattern: 'hinge' })
    expect(p.superset).toBe(false)
    expect(p.text).toMatch(/por separado/)
  })
  it('keeps two lifts of the same family apart', () => {
    expect(pairing({ name: 'Press Plano', pattern: 'push' }, { name: 'Press inclinado', pattern: 'push' }).superset).toBe(false)
  })
})

describe('pending days and the rotation', () => {
  const week = [s('2026-12-14', 'd1'), s('2026-12-15', 'd2'), s('2026-12-17', 'd3')]
  it('lists the days not trained yet in this rotation, from today on', () => {
    expect(pendingDays(routine, week, 'd5').map((d) => d.id)).toEqual(['d6', 'd4'])
  })
  it('at the turn of the rotation, every other day is ahead again', () => {
    const full = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'].map((d, k) => s(`2026-12-0${k + 1}`, d))
    expect(pendingDays(routine, full, 'd1').map((d) => d.id)).toEqual(['d2', 'd3', 'd4', 'd5', 'd6'])
  })
  it('a pulled day counts as trained', () => {
    const withPull = [...week, s('2026-12-19', 'd5', ['d4'])]
    expect(currentRotation(withPull, routine.days.map((d) => d.id)).seen.has('d4')).toBe(true)
    expect(currentRotation(withPull, routine.days.map((d) => d.id)).pulled.has('d4')).toBe(true)
    expect(pendingDays(routine, withPull, 'd6').map((d) => d.id)).toEqual([])
  })
  it('the pulled entry comes before the session that carried it', () => {
    expect(expandPulled([s('2026-12-19', 'd5', ['d4'])]).map((x) => x.dayId)).toEqual(['d4', 'd5'])
  })
  it('a combined day never turns the week early', () => {
    const cal = () => 3
    const base = { dayIds: routine.days.map((d) => d.id), calendarWeekAt: cal, since: null, today: '2026-12-20', totalWeeks: 8 }
    const sessions = expandPulled([...week, s('2026-12-19', 'd5', ['d4'])])
    expect(rotationWeek({ ...base, sessions, nextDayId: 'd6' })).toBe(3)
    // …and the week turns after d6, as usual
    const all = expandPulled([...week, s('2026-12-19', 'd5', ['d4']), s('2026-12-20', 'd6')])
    expect(rotationWeek({ ...base, sessions: all, nextDayId: 'd1', today: '2026-12-21' })).toBe(4)
  })
})

describe('mergeDay', () => {
  const today = routine.days[4]
  const plan: PullPlan = { date: '2026-12-19', dayId: 'd5', picks: [{ dayId: 'd4', exIds: ['d4-x1'] }] }
  it('leaves the day alone with no plan', () => {
    expect(mergeDay(routine, today, null)).toBe(today)
    expect(mergeDay(routine, today, { ...plan, dayId: 'd3' })).toBe(today)
  })
  it('adds the pulled Big One with its ramp, tagged with its day', () => {
    const m = mergeDay(routine, today, plan)
    const big = m.blocks.filter((b) => b.tag === 'big').flatMap((b) => b.exercises)
    expect(big.map((e) => e.id)).toEqual(['d5-x1', 'd4-x1'])
    expect(big[1].fromDay).toEqual({ id: 'd4', label: 'Día 4' })
    // the ramp row (same lift) came along; the unpicked accessories did not
    expect(m.blocks.find((b) => b.tag === 'ramp')?.exercises.map((e) => e.id)).toEqual(['d4-x0'])
    expect(m.blocks.flatMap((b) => b.exercises).some((e) => e.id === 'd4-x2')).toBe(false)
    expect(m.pulledFrom?.[0]).toMatchObject({ dayId: 'd4', big: ['d4-x1'] })
  })
  it('pairs Z press with dominadas as a superserie, unless they asked for apart', () => {
    expect(mergeDay(routine, today, plan).superset?.ids).toEqual(['d5-x1', 'd4-x1'])
    const apart = mergeDay(routine, today, { ...plan, apart: true })
    expect(apart.superset).toBeUndefined()
    expect(apart.pairText).toBeTruthy()
  })
  it('flags an accessory that repeats the other day\'s lift, and drops it on Saltear', () => {
    const r = { days: [...routine.days.slice(0, 4), day(5, 'Press Plano', ['Remo con mancuerna']), routine.days[5], day(7, 'Remo Pendlay')] }
    const t = r.days[4]
    const p: PullPlan = { date: '2026-12-19', dayId: 'd5', picks: [{ dayId: 'd7', exIds: ['d7-x1'] }] }
    expect(mergeDay(r, t, p).dups).toEqual([{ exId: 'd5-x2', because: 'Remo Pendlay', dropped: false }])
    const dropped = mergeDay(r, t, { ...p, drop: ['d5-x2'] })
    expect(dropped.blocks.flatMap((b) => b.exercises).some((e) => e.id === 'd5-x2')).toBe(false)
    expect(dropped.dups?.[0].dropped).toBe(true)
  })
  it('does not call a face pull a repeat of a row', () => {
    const r = { days: [...routine.days.slice(0, 4), day(5, 'Press Plano', ['Face Pull']), routine.days[5], day(7, 'Remo Pendlay')] }
    const p: PullPlan = { date: '2026-12-19', dayId: 'd5', picks: [{ dayId: 'd7', exIds: ['d7-x1'] }] }
    expect(mergeDay(r, r.days[4], p).dups).toBeUndefined()
  })
  it('covers a pulled day only when its Big One got a series', () => {
    const m = mergeDay(routine, today, { ...plan, picks: [{ dayId: 'd4', exIds: ['d4-x1', 'd4-x2'] }] })
    expect(coveredDays(m, () => 0)).toEqual([])
    expect(coveredDays(m, (id) => (id === 'd4-x2' ? 3 : 0))).toEqual([])
    expect(coveredDays(m, (id) => (id === 'd4-x1' ? 1 : 0))).toEqual(['d4'])
  })
})

describe('togglePick', () => {
  it('adds and removes, dropping empty days', () => {
    let p: PullPlan = { date: 'x', dayId: 'd5', picks: [] }
    p = togglePick(p, 'd4', ['d4-x1', 'd4-x2'], true)
    expect(p.picks).toEqual([{ dayId: 'd4', exIds: ['d4-x1', 'd4-x2'] }])
    p = togglePick(p, 'd4', ['d4-x1', 'd4-x2'], false)
    expect(p.picks).toEqual([])
  })
})

describe('the Inicio nudge', () => {
  const week = [s('2026-12-14', 'd1'), s('2026-12-15', 'd2'), s('2026-12-17', 'd3')]
  it('suggests the lift that pairs with today\'s when days outnumber chances', () => {
    const n = suggestPull({ routine, today: routine.days[4], sessions: week, slots: 2 })
    expect(n?.day.id).toBe('d4') // Z press pairs with dominadas; RDL would too, but push/pull wins first
    expect(n?.pending).toBe(3)
  })
  it('stays quiet when there is time for every day', () => {
    expect(suggestPull({ routine, today: routine.days[4], sessions: week, slots: 3 })).toBeNull()
  })
  it('counts the chances left: today plus the turno days ahead', () => {
    // Saturday 19/12/2026
    expect(slotsLeft({ today: '2026-12-19', trainedToday: false })).toBe(2)
    expect(slotsLeft({ today: '2026-12-19', trainedToday: true })).toBe(1)
    expect(slotsLeft({ today: '2026-12-16', turnoDays: ['2026-12-18'], trainedToday: false })).toBe(2)
  })
})
