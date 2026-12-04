// New-phone restore. Rachas, the heatmap, the Panel, medals and "mis récords" are
// all built from this device's storage, so a member who changes phones opens the
// same link to a blank history — even though every check-in and session is in
// their Seguimiento log and every mark is on the gym board. This rebuilds it.

import type { Gender, RecordEntry, StreakEntry } from './records'
import { sameClient, weightClass } from './records'
import { fetchMyLog, fetchRecords, fetchStreaks, cachedStreaks, isDemo, type MyLogRow } from './api'
import {
  getToken, getClientName, getGender, getBodyweight, getCheckins, getSessions, getMyRecords,
  importHistory, localDate, markMedalsSeen, type SessionLog,
} from './store'
import { earnedMedalIds, defaultCat } from './medals'
import { currentStreakWeeks } from './metrics'

const DONE_KEY = 'force.restoredAt'
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * Seguimiento rows → check-in days + sessions. Pure (testable).
 * A `checkin` row's nota is its date. A `session` row's nota is its date on older
 * builds and the session note ("Llegó: normal.") on newer ones — then the date
 * comes from the row's timestamp, read in the phone's own timezone (a session
 * finished 22:30 in La Plata is 01:30Z the next day).
 */
export function parseMyLog(rows: MyLogRow[], toLocalDay: (ts: string) => string = tsToLocalDay): { checkins: string[]; sessions: SessionLog[] } {
  const checkins = new Set<string>()
  const sessions = new Map<string, SessionLog>()
  for (const [ts, kind, dayId, rpe, nota] of rows) {
    const noteIsDate = ISO_DAY.test(nota.trim())
    const date = noteIsDate ? nota.trim() : toLocalDay(ts)
    if (!ISO_DAY.test(date)) continue
    if (kind === 'checkin') { checkins.add(date); continue }
    if (kind !== 'session' || !dayId) continue
    const s: SessionLog = { date, dayId }
    if (typeof rpe === 'number' && rpe >= 1 && rpe <= 10) s.rpe = rpe
    if (!noteIsDate && nota.trim()) s.note = nota.trim()
    sessions.set(`${date}|${dayId}`, s) // a re-saved session: the last row wins
    checkins.add(date) // finishing a session checks the day in (logSessionFinish does the same)
  }
  return { checkins: [...checkins].sort(), sessions: [...sessions.values()] }
}

function tsToLocalDay(ts: string): string {
  const d = new Date(ts)
  return Number.isNaN(d.getTime()) ? '' : localDate(d)
}

/** A device with a token and (almost) no sessions → worth asking the server. "Almost":
 *  a member may train once or twice on the new phone before anyone notices the blank
 *  history — the merge keeps whatever is local. Tried once per device; the Perfil
 *  button forces it again. */
export const shouldAutoRestore = (): boolean => {
  if (isDemo() || !getToken() || getSessions().length > 3) return false
  try { return !localStorage.getItem(DONE_KEY) } catch { return false }
}

export interface RestoreResult { checkins: number; sessions: number; records: number }

/**
 * Pull the member's own history from the server and merge it into this device.
 * `planStart` (YYYY-MM-DD, current routine's start) keeps earlier cycles out of
 * the Plan matrix. Medals earned by the restored history are marked as already
 * celebrated — a new phone must not replay months of unlock cards at once.
 */
export async function restoreFromServer(planStart?: string | null): Promise<RestoreResult> {
  const token = getToken()
  if (isDemo() || !token) return { checkins: 0, sessions: 0, records: 0 }
  const [log, board, streaks] = await Promise.all([
    fetchMyLog(token),
    fetchRecords(token),
    fetchStreaks(token).catch(() => cachedStreaks() ?? []), // best streak is a nice-to-have
  ])
  const name = getClientName() ?? ''
  const mine: RecordEntry[] = name ? board.filter((e) => sameClient(e.client, name)) : []
  const { checkins, sessions } = parseMyLog(log.rows)

  // staff-set gender is the trusted one; else what the member's own marks say
  const gender: Gender | null = log.genero || mine[0]?.gender || null
  const streak: StreakEntry | undefined = streaks.find((s) => sameClient(s.client, name))

  const out = importHistory({ checkins, sessions, records: mine, gender, maxStreak: streak?.max ?? 0, planStart })
  try { localStorage.setItem(DONE_KEY, new Date().toISOString()) } catch { /* quota */ }

  const g = getGender()
  if (g) {
    const cat = (weightClass(g, getBodyweight())?.key ?? defaultCat(g)) as never
    markMedalsSeen(earnedMedalIds(getMyRecords(), g, cat, currentStreakWeeks(getCheckins()), getSessions().length))
  }
  return out
}
