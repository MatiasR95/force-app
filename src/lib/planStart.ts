// When did this plan start? The sheet says it in "Fecha de Inicio", once PER TAB, and
// coaches copy last month's file and update only some of the tabs (or none). This file
// decides which of those dates to believe. Pure: no storage, no React.

import type { Routine } from './types'

const DAY = 86_400_000

const MONTHS: Record<string, number> = {
  enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5,
  julio: 6, agosto: 7, septiembre: 8, setiembre: 8, octubre: 9, noviembre: 10, diciembre: 11,
}
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Parse "12 de enero de 2026" (rioplatense) or an ISO date/datetime → Date, or null. */
export function parseStartDate(raw: string): Date | null {
  const t = raw.trim()
  // ISO date or datetime (Sheets often stores "Fecha de Inicio" as a real date →
  // "2026-05-30T03:00:00.000Z"). Use only the calendar day at LOCAL midnight so a
  // UTC offset can't shift the week boundary by a day.
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) {
    // "13/4/0206": a mistyped year is no date at all (two live sheets, Dec 2026) — read
    // literally it put the member 1800 years in, i.e. on the last week forever.
    if (Number(iso[1]) < 2015) return null
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    if (!Number.isNaN(d.getTime())) return d
  }
  const m = plain(t).match(/(\d{1,2})\s*de\s*([a-z]+)\s*de\s*(\d{4})/)
  if (!m) return null
  const month = MONTHS[m[2]]
  if (month == null) return null
  return new Date(parseInt(m[3], 10), month, parseInt(m[1], 10))
}

/**
 * The plan's start out of every tab's "Fecha de Inicio": the LATEST one. Real case,
 * Dec 2026: Día 1 still said 7/9 (the previous cycle) and Días 2–5
 * said 2/11; reading only the first tab put the member on Semana 8 from late October on. In
 * every mixed sheet of the gym the latest date was the right one. A date more than two
 * months ahead is a typo, not a plan.
 */
export function latestStart(raws: string[], now = new Date()): string {
  let best = '', bestT = -Infinity
  for (const raw of raws) {
    const t = parseStartDate(raw)?.getTime()
    if (t == null || t > now.getTime() + 60 * DAY || t <= bestT) continue
    best = raw; bestT = t
  }
  return best || raws[0] || ''
}

/** Month named in a sheet title ("Novimbre 2026", "Diciembre X4 2025") → its first day. */
export function titleMonth(title: string): Date | null {
  const t = plain(title)
  const year = t.match(/\b(20\d{2})\b/)
  if (!year) return null
  for (const w of t.match(/[a-z]+/g) ?? []) {
    const name = w in MONTHS ? w
      // coaches misspell the long ones ("Novimbre", "Noviemre"), same as titleMonthKey_
      : w.length >= 6 ? Object.keys(MONTHS).find((m) => m.length >= 6 && distance(w, m) <= 2) : undefined
    if (name) return new Date(Number(year[1]), MONTHS[name], 1)
  }
  return null
}

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = row
  }
  return prev[b.length]
}

/**
 * When NO tab has a believable date — "Diciembre 2026" whose tabs all say 13/10 — the
 * title is the better witness: first Monday of its month. Null when the declared date
 * holds up (coaches do name a cycle after next month, so up to 5 weeks early is fine).
 */
export function estimatedStart(title: string, startRaw: string): string | null {
  const month = titleMonth(title)
  if (!month) return null
  const declared = parseStartDate(startRaw)
  if (declared && month.getTime() - declared.getTime() <= 35 * DAY) return null
  const day = 1 + ((8 - month.getDay()) % 7)
  return `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** The start date to count weeks from when the member hasn't said which week they're on. */
export const planStartRaw = (r: Pick<Routine, 'title' | 'meta'>): string =>
  estimatedStart(r.title, r.meta.startDate) ?? r.meta.startDate
