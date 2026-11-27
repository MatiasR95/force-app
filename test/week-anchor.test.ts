import { describe, it, expect } from 'vitest'
import { anchoredWeek } from '../src/lib/week'

// Real case, Matias Rossi, Nov 2026: "Noviembre 2026" (Fecha de Inicio 7/11, 12 weeks)
// was loaded days BEFORE its start. The new-cycle gate stored { week: 1, date } that
// day, so every week turned over early and on Fri 27/11 (last day of Semana 3) the
// app opened Semana 4 — the variation week: Press Hombros instead of Z Press.
const START = '2026-11-07T08:00:00.000Z'

describe('anchoredWeek — the member week anchor', () => {
  it('an anchor set before the plan starts counts from the plan start', () => {
    const a = { week: 1, date: '2026-11-03' }
    expect(anchoredWeek(a, START, 12, '2026-11-05')).toBe(1)
    expect(anchoredWeek(a, START, 12, '2026-11-13')).toBe(1)
    expect(anchoredWeek(a, START, 12, '2026-11-14')).toBe(2)
    expect(anchoredWeek(a, START, 12, '2026-11-27')).toBe(3) // was 4
    expect(anchoredWeek(a, START, 12, '2026-11-28')).toBe(4)
  })

  it('an anchor set after the start keeps counting from its own date', () => {
    // joined mid-cycle on a Wednesday: "estoy en la semana 5"
    const a = { week: 5, date: '2026-11-18' }
    expect(anchoredWeek(a, START, 12, '2026-11-24')).toBe(5)
    expect(anchoredWeek(a, START, 12, '2026-11-25')).toBe(6)
  })

  it('a stale start date (copied sheet) never overrides the anchor', () => {
    // Agosto sheet still said 30 May; member said week 1 on 1 Aug
    const a = { week: 1, date: '2026-08-01' }
    expect(anchoredWeek(a, '2026-05-30T03:00:00.000Z', 12, '2026-08-15')).toBe(3)
  })

  it('a far-future start date does not freeze the member on week 1', () => {
    const a = { week: 1, date: '2026-11-03' }
    // typo: 2027 instead of 2026 → ignored, counts from the anchor
    expect(anchoredWeek(a, '2027-11-07', 12, '2026-11-24')).toBe(4)
  })

  it('no anchor → week from the start date; clamped to the plan', () => {
    expect(anchoredWeek(null, START, 12, '2026-11-27')).toBe(3)
    expect(anchoredWeek(null, START, 12, '2026-11-28')).toBe(4)
    expect(anchoredWeek(null, START, 2, '2027-03-01')).toBe(2)
    expect(anchoredWeek({ week: 1, date: 'garbage' }, START, 12, '2026-11-27')).toBe(3)
  })
})
