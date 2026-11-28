import { describe, it, expect } from 'vitest'
import { anchoredWeek, rotationWeek } from '../src/lib/week'

// Real case, Matias Rossi, Nov 2026: "Noviembre 2026" starts Saturday 7/11, so the
// calendar turns the week every Saturday. He trains Día 1 on Sundays/Mondays and Día 6
// on Saturdays — on Sat 28/11 (Semana 3, Día 6) the app opened Semana 4, the variation
// week, because the day followed his sessions and the week followed the calendar.
const START = '2026-11-07T08:00:00.000Z'
const ANCHOR = { week: 1, date: '2026-11-03' } // picked before the plan started
const DAYS = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6']
const cal = (d: string) => anchoredWeek(ANCHOR, START, 12, d)

/** six sessions a week, Día 1 on `firstDate` (Sunday), consecutive days */
function weekOf(firstDate: string) {
  const t = Date.parse(firstDate + 'T12:00:00')
  return DAYS.map((dayId, i) => ({ dayId, date: new Date(t + i * 86_400_000).toISOString().slice(0, 10) }))
}
const W1 = weekOf('2026-11-08') // Sun 8 → Fri 13
const W2 = weekOf('2026-11-15') // Sun 15 → Fri 20
const W3 = [...weekOf('2026-11-22').slice(0, 5), { dayId: 'd6', date: '2026-11-28' }] // Día 6 on Sat 28

const run = (sessions: { date: string; dayId: string }[], nextDayId: string | null, today: string) =>
  rotationWeek({ sessions, dayIds: DAYS, nextDayId, calendarWeekAt: cal, since: ANCHOR.date, today, totalWeeks: 12 })

describe('rotationWeek — the week follows the training rotation', () => {
  it('Día 6 of Semana 3 on Saturday 28/11 stays Semana 3 (calendar says 4)', () => {
    const before = [...W1, ...W2, ...W3.slice(0, 5)]
    expect(cal('2026-11-28')).toBe(4)
    expect(run(before, 'd6', '2026-11-28')).toBe(3)
    // after finishing it, the day is still "hoy" on Semana 3
    expect(run([...W1, ...W2, ...W3], 'd6', '2026-11-28')).toBe(3)
  })

  it('the next Día 1 turns the week over', () => {
    expect(run([...W1, ...W2, ...W3], 'd1', '2026-11-29')).toBe(4)
  })

  it('a session logged under the wrong week does not push the next one ahead', () => {
    // the 28/11 session was stored as week 4 — the walk ignores stored weeks
    const w4 = weekOf('2026-11-29')
    expect(run([...W1, ...W2, ...W3, ...w4.slice(0, 2)], 'd3', '2026-12-01')).toBe(4)
  })

  it('a skipped day does not stall the week', () => {
    const noD4 = W2.filter((s) => s.dayId !== 'd4')
    expect(run([...W1, ...noD4], 'd1', '2026-11-21')).toBe(3)
  })

  it('days trained out of order inside a week stay in that week', () => {
    const swapped = [W1[0], W1[2], W1[1]].map((s, i) => ({ ...s, date: W1[i].date }))
    expect(run(swapped, 'd4', '2026-11-11')).toBe(1)
  })

  it('after a long break the week catches up with the plan', () => {
    // trained D1–D3 of Semana 2, came back on 9/12 (calendar Semana 5)
    expect(run([...W1, ...W2.slice(0, 3)], 'd4', '2026-12-09')).toBe(4)
    // a skipped week entirely: the wrap jumps to the calendar week
    expect(run([...W1], 'd1', '2026-11-23')).toBe(3)
  })

  it('no sessions yet (or a fresh re-anchor) → the calendar/anchor week', () => {
    expect(run([], 'd1', '2026-11-28')).toBe(4)
    expect(rotationWeek({ sessions: W1, dayIds: DAYS, nextDayId: 'd1', calendarWeekAt: () => 7,
      since: '2026-11-20', today: '2026-11-20', totalWeeks: 12 })).toBe(7)
  })

  it('sessions from another plan (unknown day ids) are ignored', () => {
    expect(run([{ dayId: 'old-d3', date: '2026-11-10' }], 'd1', '2026-11-10')).toBe(1)
  })

  it('never passes the plan length', () => {
    expect(rotationWeek({ sessions: W1, dayIds: DAYS, nextDayId: 'd1', calendarWeekAt: () => 1,
      since: null, today: '2026-11-20', totalWeeks: 1 })).toBe(1)
  })
})
