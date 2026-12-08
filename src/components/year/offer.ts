import { getCheckins, getClientName, getMyRecords, getSessions, getYearRecapSeen } from '../../lib/store'
import { computeYearRecap, recapSeasonYear, RECAP_MIN_SESSIONS, type YearRecap } from '../../lib/yearRecap'

/** `?anual` (or `?anual=2026`) opens the season outside Dec/Jan — QA and demos. */
function forcedYear(): number | null {
  try {
    const q = new URLSearchParams(location.search)
    if (!q.has('anual')) return null
    const v = Number(q.get('anual'))
    return v > 2000 ? v : new Date().getFullYear()
  } catch { return null }
}

/** The recap for this season, or null outside it / with too little training. */
export function yearRecapNow(): YearRecap | null {
  const year = forcedYear() ?? recapSeasonYear()
  if (year == null) return null
  const r = computeYearRecap({ year, name: getClientName() ?? '', sessions: getSessions(), records: getMyRecords(), checkins: getCheckins() })
  return r.sessions >= RECAP_MIN_SESSIONS ? r : null
}

/** Same, but only while the Inicio banner hasn't been dismissed for that year. */
export function yearRecapBanner(): YearRecap | null {
  const r = yearRecapNow()
  return r && getYearRecapSeen() !== r.year ? r : null
}
