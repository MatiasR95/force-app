import { getSessions, getMyRecords, getRecapSeen, setRecapSeen } from '../lib/store'
import { liftLabel } from '../lib/records'

// "Tu mes en FORCE": a story-style recap of last month (sessions, kg, best new
// record), offered ONCE when the month turns. Opt-in via a Home banner — it
// never interrupts; once seen (or dismissed) it's gone until next month.

// Data only: Inicio asks this on every open, and the story itself (with the share
// renderer behind it) is fetched when somebody opens it.

export interface RecapData {
  ym: string          // "2026-06"
  label: string       // "junio"
  sessions: number
  kg: number          // 0 when unknown (older sessions carry no kg)
  bestPr: { lift: string; kg: number; reps: number } | null
}

export function recapMonth(): RecapData | null {
  const now = new Date()
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const ym = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`
  if (getRecapSeen() === ym) return null
  const sessions = getSessions().filter((s) => s.date.startsWith(ym))
  if (sessions.length === 0) return null
  const kg = Math.round(sessions.reduce((a, s) => a + (s.kg ?? 0), 0))
  // record ts is UTC ISO — compare in LOCAL time so a 21:00 PR doesn't slide
  // into the next month (UTC-3 here)
  const prs = getMyRecords().filter((r) => {
    const d = new Date(r.ts)
    return d.getFullYear() === prev.getFullYear() && d.getMonth() === prev.getMonth()
  }).sort((a, b) => b.kg - a.kg)
  const bestPr = prs[0] ? { lift: liftLabel(prs[0].lift), kg: prs[0].kg, reps: prs[0].reps } : null
  return { ym, label: prev.toLocaleDateString('es-AR', { month: 'long' }), sessions: sessions.length, kg, bestPr }
}

/** Dismiss without watching — stops the banner until next month. */
export function dismissRecap(ym: string) { setRecapSeen(ym) }
