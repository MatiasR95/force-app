// "Tu año en FORCE": the yearly recap, computed from what the phone already
// keeps (sessions + personal records). Pure — no storage access — so it can be
// tested and fed demo data. The story UI lives in components/year/.

import type { SessionLog } from './store'
import type { RecordEntry } from './records'
import { liftLabel } from './records'
import { tonnageComparison } from './metrics'
import type { IconName } from './share/canvas'

export interface Archetype {
  key: 'construccion' | 'remontada' | 'ascenso' | 'fondista' | 'metronomo' | 'usina' | 'constante'
  title: string
  line: string
  icon: IconName
}

export interface YearRecap {
  year: number
  name: string
  sessions: number
  /** distinct trained dates (YYYY-MM-DD) inside the year, sorted */
  days: string[]
  /** dates a personal record fell on */
  recordDays: string[]
  firstDate: string | null
  hours: number | null
  /** 90-minute football matches the hours add up to */
  matches: number | null
  kg: number
  comparison: string | null
  weekday: { idx: number; label: string; plural: string; share: number; counts: number[] } | null
  bestMonth: { idx: number; label: string; count: number; counts: number[] } | null
  streak: { weeks: number; from: string } | null
  records: {
    count: number
    progress: { lift: string; from: number; to: number; points: number[] } | null
    heaviest: { lift: string; kg: number; reps: number } | null
  }
  /** the Big One trained most often */
  signature: { name: string; count: number } | null
  archetype: Archetype
}

export const WEEKDAY_SHORT = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const WEEKDAY_PLURAL = ['los lunes', 'los martes', 'los miércoles', 'los jueves', 'los viernes', 'los sábados', 'los domingos']
export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

const DAY = 86_400_000
const atNoon = (d: string) => new Date(`${d}T12:00:00`)
/** Monday-first weekday 0..6 */
export const dow = (d: string) => (atNoon(d).getDay() + 6) % 7
const mondayOf = (d: string) => atNoon(d).getTime() - dow(d) * DAY
const localYmd = (iso: string) => {
  const t = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`
}
const stripEmoji = (s: string) => s.replace(/\p{Extended_Pictographic}|️|‍/gu, '').trim()

/** Which year to offer: all of December for the current year, all of January
 *  for the one that just closed. Outside that window there's no recap. */
export function recapSeasonYear(now = new Date()): number | null {
  if (now.getMonth() === 11) return now.getFullYear()
  if (now.getMonth() === 0) return now.getFullYear() - 1
  return null
}

/** Minimum sessions in the year before we offer a recap at all. */
export const RECAP_MIN_SESSIONS = 4

export function computeYearRecap(input: {
  year: number
  name: string
  sessions: SessionLog[]
  records: RecordEntry[]
  /** attendance check-ins (YYYY-MM-DD): a day counts once, from either source */
  checkins?: string[]
}): YearRecap {
  const { year } = input
  const yy = String(year)
  const ses = input.sessions.filter((s) => s.date?.startsWith(yy)).sort((p, q) => p.date.localeCompare(q.date))
  const days = [...new Set([...ses.map((s) => s.date), ...(input.checkins ?? []).filter((d) => d.startsWith(yy))])].sort()

  // time in the room: only when most sessions carry a duration — no invented hours
  const timed = ses.filter((s) => (s.durationMin ?? 0) > 0)
  const minutes = timed.reduce((n, s) => n + (s.durationMin ?? 0), 0)
  const hours = timed.length >= 3 && timed.length >= ses.length * 0.5 ? Math.round(minutes / 60) : null
  const matches = hours != null ? Math.floor(minutes / 90) : null

  // older sessions carry no tonnage: fill them with the average of the ones that
  // do (same rule as the Panel odometer), so the story never undercounts the year
  const known = ses.filter((x) => (x.kg ?? 0) > 0)
  const knownKg = known.reduce((n, x) => n + (x.kg ?? 0), 0)
  const kg = Math.round(known.length ? knownKg + (ses.length - known.length) * (knownKg / known.length) : 0)
  const cmp = tonnageComparison(kg).passed
  const comparison = cmp ? stripEmoji(cmp) : null

  const wd = [0, 0, 0, 0, 0, 0, 0]
  for (const d of days) wd[dow(d)]++
  const wIdx = wd.indexOf(Math.max(...wd))
  const weekday = days.length >= 3
    ? { idx: wIdx, label: WEEKDAY_SHORT[wIdx], plural: WEEKDAY_PLURAL[wIdx], share: wd[wIdx] / days.length, counts: wd }
    : null

  const mc = Array(12).fill(0) as number[]
  for (const d of days) mc[+d.slice(5, 7) - 1]++
  const mIdx = mc.indexOf(Math.max(...mc))
  const bestMonth = days.length >= 3 ? { idx: mIdx, label: MONTHS[mIdx], count: mc[mIdx], counts: mc } : null

  // longest run of consecutive Monday-weeks with at least one session
  let streak: YearRecap['streak'] = null
  const weeks = [...new Set(days.map(mondayOf))].sort((p, q) => p - q)
  let runStart = 0
  for (let i = 0; i < weeks.length; i++) {
    if (i > 0 && Math.round((weeks[i] - weeks[i - 1]) / DAY) !== 7) runStart = i
    const len = i - runStart + 1
    if (!streak || len > streak.weeks) {
      const from = days.find((d) => mondayOf(d) === weeks[runStart])!
      streak = { weeks: len, from }
    }
  }

  // records this year (ts is UTC ISO — read it in local time)
  const recs = input.records
    .filter((r) => localYmd(r.ts).startsWith(yy))
    .sort((p, q) => p.ts.localeCompare(q.ts))
  const recordDays = [...new Set(recs.map((r) => localYmd(r.ts)))]
  const byLift = new Map<string, RecordEntry[]>()
  for (const r of recs) byLift.set(r.lift, [...(byLift.get(r.lift) ?? []), r])
  let progress: YearRecap['records']['progress'] = null
  for (const [lift, list] of byLift) {
    if (list.length < 2) continue
    const from = list[0].kg
    const to = Math.max(...list.map((r) => r.kg))
    if (to - from <= 0) continue
    if (!progress || to - from > progress.to - progress.from) progress = { lift: liftLabel(lift), from, to, points: list.map((r) => r.kg) }
  }
  const top = [...recs].sort((p, q) => q.kg - p.kg)[0]
  const heaviest = top ? { lift: liftLabel(top.lift), kg: top.kg, reps: top.reps } : null

  // the Big One of the year
  const bo = new Map<string, { name: string; n: number }>()
  for (const s of ses) {
    const n = s.bigOne?.trim(); if (!n) continue
    const k = n.toLowerCase()
    const cur = bo.get(k)
    bo.set(k, { name: cur?.name ?? n, n: (cur?.n ?? 0) + 1 })
  }
  const topBo = [...bo.values()].sort((p, q) => q.n - p.n)[0]
  const signature = topBo && topBo.n >= 3 ? { name: topBo.name, count: topBo.n } : null

  const half = ses.filter((s) => +s.date.slice(5, 7) <= 6).length
  const archetype = pickArchetype({
    sessions: ses.length,
    firstHalf: half, secondHalf: ses.length - half,
    records: recs.length,
    gainPct: progress ? (progress.to - progress.from) / progress.from : 0,
    streak: streak?.weeks ?? 0,
    regularity: regularity(wd),
    tons: kg / 1000,
  })

  return {
    year, name: input.name, sessions: ses.length, days, recordDays,
    firstDate: days[0] ?? null, hours, matches, kg, comparison, weekday, bestMonth, streak,
    records: { count: recs.length, progress, heaviest },
    signature, archetype,
  }
}

/** Share of sessions on the member's three most-used weekdays (1 = always the same days). */
function regularity(wd: number[]): number {
  const total = wd.reduce((s, v) => s + v, 0)
  if (!total) return 0
  return [...wd].sort((p, q) => q - p).slice(0, 3).reduce((s, v) => s + v, 0) / total
}

export function pickArchetype(s: {
  sessions: number; firstHalf: number; secondHalf: number; records: number; gainPct: number
  streak: number; regularity: number; tons: number
}): Archetype {
  if (s.sessions < 12) return { key: 'construccion', title: 'En construcción', icon: 'sprout', line: 'Cada entrenamiento suma. La base del año que viene ya está puesta.' }
  if (s.secondHalf >= 15 && s.secondHalf >= s.firstHalf * 2) return { key: 'remontada', title: 'Remontada', icon: 'trending', line: 'Arrancaste despacio y cerraste el año con todo.' }
  if (s.records >= 6 || s.gainPct >= 0.15) return { key: 'ascenso', title: 'En ascenso', icon: 'mountain', line: 'Tus marcas no pararon de subir en todo el año.' }
  if (s.streak >= 12) return { key: 'fondista', title: 'Fondista', icon: 'infinity', line: 'Lo tuyo es la constancia: semana tras semana, sin aflojar.' }
  if (s.regularity >= 0.8 && s.sessions >= 40) return { key: 'metronomo', title: 'Metrónomo', icon: 'rotate', line: 'Tus días son tus días. Entrenás como un reloj.' }
  if (s.tons >= 100) return { key: 'usina', title: 'Usina', icon: 'zap', line: 'Energía no te faltó: moviste más de cien toneladas.' }
  return { key: 'constante', title: 'A tu ritmo', icon: 'sparkle', line: 'Vas a tu ritmo, y tu ritmo funciona.' }
}

/** Every day of the year as (date, weekday row, week column) for the dot grid. */
export function yearGrid(year: number): Array<{ date: string; row: number; col: number; month: number }> {
  const out: Array<{ date: string; row: number; col: number; month: number }> = []
  const jan1 = `${year}-01-01`
  const offset = dow(jan1)
  const p = (n: number) => String(n).padStart(2, '0')
  for (let t = new Date(year, 0, 1, 12); t.getFullYear() === year; t = new Date(t.getTime() + DAY)) {
    const date = `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`
    const doy = Math.round((atNoon(date).getTime() - atNoon(jan1).getTime()) / DAY)
    out.push({ date, row: dow(date), col: Math.floor((doy + offset) / 7), month: t.getMonth() })
  }
  return out
}
