// Posteos del mes: every day a member says they posted (story or feed) tagging @force.ok is
// one stamp. The app can't see Instagram, so it asks; the coach checks the mention when
// the card is full. One stamp per day, so sharing twice doesn't count twice.
import { localDate } from './store'

// five in a month = a protein bar (Matías, Dec 22 2026)
export const STORY_GOAL = 5
const KEY = 'force.stories'

function all(): string[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((d) => typeof d === 'string') : [] } catch { return [] }
}
export function storiesThisMonth(today = localDate()): number {
  return new Set(all().filter((d) => d.startsWith(today.slice(0, 7)))).size
}
export const storyToday = (today = localDate()): boolean => all().includes(today)
export function addStory(today = localDate()): number {
  if (!storyToday(today)) { try { localStorage.setItem(KEY, JSON.stringify([...all(), today].slice(-60))) } catch { /* quota */ } }
  return storiesThisMonth(today)
}
