import { describe, it, expect, beforeEach, vi } from 'vitest'
import { estimatedStart, latestStart, parseStartDate, titleMonth } from '../src/lib/planStart'
import { anchoredWeek, rotationWeek } from '../src/lib/week'
import { parseRoutine } from '../src/lib/parser'
import { getFriccionMem, getRoutineId, legacyFingerprint, renameRoutineId, routineFingerprint, setFriccionMem, setRoutineId } from '../src/lib/store'

const NOW = new Date(2026, 11, 15)
const SEP = '2026-09-07T03:00:00.000Z', NOV = '2026-11-02T03:00:00.000Z'

const tab = (n: number, start: string) => [
  ['', '', 'Fecha de Inicio', start], ['', '', 'Semanas', '8 semanas'],
  [`DÍA ${n}`, '', '', '', '', 'Semana 2', 'Semana 3'],
  ['', 'EJERCICIO', 'REPETICIONES', 'SERIES', 'OBSERVACIONES'],
  ['THE BIG ONE', 'Peso Muerto', '3', '3', '30kg', '3x4', '4x3'],
]
// Real case, Dec 2026: "always Semana 8".
const mixed = () => parseRoutine([...tab(1, SEP), ...tab(2, NOV), ...tab(3, NOV)], 'Novimbre 2026')

describe('plan start date', () => {
  it('a stale date in the first tab does not decide the week', () => {
    const r = mixed()
    expect(r.meta.startDate).toBe(NOV)
    expect(anchoredWeek(null, SEP, 8, '2026-12-15')).toBe(8) // what the app showed
    expect(anchoredWeek(null, r.meta.startDate, r.totalWeeks, '2026-12-15')).toBe(7)
  })

  it('the latest believable date wins, wherever the stale one sits', () => {
    expect(latestStart([NOV, SEP, SEP], NOW)).toBe(NOV)
    expect(latestStart([NOV, '2027-11-02'], NOW)).toBe(NOV) // a year typo
    expect(latestStart([NOV, '#REF!'], NOW)).toBe(NOV)
    expect(latestStart(['lunes'], NOW)).toBe('lunes')
    expect(latestStart([], NOW)).toBe('')
  })

  it('a mistyped year is not a date', () => {
    expect(parseStartDate('0206-04-13T03:53:48.000Z')).toBeNull()
  })

  it('reads the month of a title, typos and tags included', () => {
    expect(titleMonth('Novimbre 2026')).toEqual(new Date(2026, 10, 1))
    expect(titleMonth('Diciembre X4 2025')).toEqual(new Date(2025, 11, 1))
    expect(titleMonth('Copia de Junio 2026')).toEqual(new Date(2026, 5, 1))
    expect(titleMonth('Rutina de Ana')).toBeNull()
  })

  it('estimates from the title only when the declared date cannot be right', () => {
    expect(estimatedStart('Diciembre 2026', '2026-10-13')).toBe('2026-12-07')
    expect(estimatedStart('Agosto 2026', '0206-07-26T03:53:48.000Z')).toBe('2026-08-03')
    expect(estimatedStart('Noviembre 2026', '2026-10-26')).toBeNull()
    expect(estimatedStart('Diciembre 2026', '2026-11-10')).toBeNull()
    expect(estimatedStart('Septiembre 2026', '2026-11-02')).toBeNull() // file reused
  })
})

describe('the plan id survives the change of date', () => {
  beforeEach(() => {
    const m = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => { m.set(k, v) },
      removeItem: (k: string) => { m.delete(k) },
    })
  })
  it('moves the stored id and the unpaid-cuota memory, so nothing resets or seals', () => {
    const r = mixed(), old = legacyFingerprint(r), now = routineFingerprint(r)
    expect(old).not.toBe(now)
    expect(old).toBe('novimbre 2026#2026-09-07t03:00:00.000z')
    setRoutineId(old)
    setFriccionMem({ deudas: { '2026-12': { rutina: old }, '2026-11': { rutina: 'otra' } } })
    renameRoutineId(old, now)
    expect(getRoutineId()).toBe(now)
    expect(getFriccionMem().deudas).toEqual({ '2026-12': { rutina: now }, '2026-11': { rutina: 'otra' } })
  })
  it('a sheet whose tabs agree keeps the id it always had', () => {
    const r = parseRoutine([...tab(1, NOV), ...tab(2, NOV)], 'Noviembre 2026')
    expect(legacyFingerprint(r)).toBe(routineFingerprint(r))
  })
})

describe('rotationWeek does not run away from the calendar', () => {
  const cal = (d: string) => anchoredWeek(null, NOV, 8, d)
  const run = (sessions: { date: string; dayId: string }[], next: string, today: string) =>
    rotationWeek({ sessions, dayIds: ['d1', 'd2', 'd3'], nextDayId: next, calendarWeekAt: cal, since: null, today, totalWeeks: 8 })
  it('a 3-day plan trained six times a week stays within one week', () => {
    const s = Array.from({ length: 18 }, (_, i) => ({ dayId: `d${(i % 3) + 1}`,
      date: new Date(Date.UTC(2026, 10, 2 + i, 12)).toISOString().slice(0, 10) }))
    expect(run(s, 'd1', '2026-11-20')).toBe(cal('2026-11-20') + 1)
  })
  it('a session saved twice the same day is one session', () => {
    const d = { dayId: 'd1', date: '2026-11-02' }
    expect(run([d, d], 'd2', '2026-11-03')).toBe(1)
  })
})
