import type { Tier } from '../medals'
import type { YearRecap } from '../yearRecap'

export interface ShareData {
  kind: 'finish' | 'medal' | 'record' | 'recap' | 'year'
  name: string
  monthLabel?: string   // recap: "junio"
  sessions?: number     // recap: entrenamientos that month
  comparison?: string   // recap: "un auto" — what the month's tonnage weighs
  dayLabel?: string
  week?: number
  totalKg?: number
  series?: number
  streak?: number
  durationMin?: number  // finish: minutes in the room
  bigOnes?: Array<{ name: string; detail: string; record?: boolean }>
  quote?: string
  tier?: Tier
  lift?: string
  thresholdText?: string
  category?: string
  nextText?: string
  prevText?: string     // record cards: "Tu marca anterior: 95 kg × 5"
  /** la firma: kilos moved by each set of the session, in order. Drawn as a
   *  waveform — the shape belongs to that session and to no other. */
  signature?: number[]
  /** year card: the whole recap */
  year?: YearRecap
}
