// FORCE routine domain model.
// The Apps Script backend returns each routine sheet as a raw 2D array of cell
// strings (Sheet.getDataRange().getValues()). All structuring happens here so the
// parser is fully unit-testable in the repo and the backend stays thin.

export type SectionTag =
  | 'warmup'      // the free-text WARM-UP line
  | 'ramp'        // warm-up ramp sets before THE BIG ONE (ordinal series 1°, 2°)
  | 'big'         // THE BIG ONE — the main lift
  | 'accessory'   // ACCS / ACCESORIOS
  | 'finisher'    // FINISHERS
  | 'core'        // CORE / Zona Media
  | 'hiit'        // HIIT / metabólico
  | 'other'

// Per-week override read from the "Semana N" columns to the right of the base
// (Week 1) block. e.g. "10X3" → reps 10 × sets 3; "2X4 28,75kg x lado" adds load.
export interface WeekCell {
  week: number
  reps: number | null
  sets: number | null
  load: Load | null   // weight override if the cell carried one
  raw: string         // original cell text (always kept; shown when complex)
  complex: boolean    // couldn't be cleanly split into reps×sets (e.g. "3X1+2X3")
  inherit: boolean    // "Mismo semana ant." → use the previous week's prescription
  inheritFrom?: number // "Mismo semana 4" → use week 4's prescription, not week N-1's
  col: number         // 0-based sheet column of this "Semana N" cell (for writeback)
  plan?: number[]     // non-linear per-series reps: "4X1+3X3"→[4,3,3,3]; "10-10-8-8"→[10,10,8,8]
  planKg?: number[]   // the load of EACH series: "3X3 50kg + 5X1 45kg" → [50,50,50,45]
  specs?: Technique[] // how to do it this week: "Tempo 3¨", "Pausa 2¨", "c/1¨", "1,5 reps"
  repsRaw?: string    // reps label when it isn't one number: "6+6" (per side / two parts), "10 + 5″" (hold)
  timeSec?: number | null // HIIT/timed override work-time in seconds: "25¨X4"→25 (with sets=4)
  name?: string       // a DIFFERENT exercise prescribed for this week only
                      // ("Semana 4: 8X5 Polea Pronado 27,5kg x lado" — a variation week)
  variant?: boolean   // `name` is the SAME lift with another implement/range ("Bench Press Mancuernas")
  variation?: boolean // this week is a whole-plan variation week (most lifts swapped for one week)
}

export type MovementPattern =
  | 'squat' | 'hinge' | 'push' | 'pull' | 'core' | 'carry' | 'other'

export interface Load {
  value: number | null     // numeric kg if present
  perSide: boolean         // "x lado" → loaded per side
  unit: 'kg'
  band?: string            // e.g. "Banda Roja", "Gris"
  label?: string           // a load with no kilos of its own: "5 ladrillos", "5 kg + semana 1"
  shown?: string           // the coach gave more than one number: "8/9", "10 + 9". `value` is one of them
  none?: boolean           // "sin carga" / "sin peso": the coach took the weight OFF
  delta?: boolean          // written as an INCREMENT ("+5kg", "↑2,5kg") over last week
  raw: string              // original OBSERVACIONES text (always kept)
}

export type Technique =
  | { type: 'tempo'; value: string }       // "3:1:0", or "3″" when the coach names only the way down
  | { type: 'pause'; seconds: number }      // "+2\""
  | { type: 'oneHalf' }                      // "1,5 reps": one and a half reps
  | { type: 'myoreps' }
  | { type: 'cluster'; restSeconds: number | null }
  | { type: 'band'; color: string }
  | { type: 'perSide' }
  | { type: 'amrap' }

export interface ExerciseRow {
  id: string                 // stable per day (slug + index)
  row: number                // 0-based sheet row index (for writeback to the routine sheet)
  name: string               // display name (raw, as the coach wrote it)
  slug: string               // normalized key for media lookup
  pattern: MovementPattern
  section: SectionTag
  isWarmupRamp: boolean
  reps: number | null        // leading numeric reps
  repsRaw: string
  timeSec: number | null     // work time in seconds (HIIT / isometrics) instead of reps
  sets: number | null        // numeric work sets (null for ordinal ramp rows)
  setsRaw: string            // "4", "1°", "2°"
  setOrdinal: number | null  // 1, 2 … for ramp sets
  rampPos?: number           // its real place in the ramp (coaches type "1° 2° 2°")
  plan: number[] | null      // base non-linear per-series reps: "3X2+2X2"→[3,3,2,2]
  load: Load
  techniques: Technique[]
  how?: Technique[]          // tempo / pausa / 1½ reps asked for outside the reps cell: part of the lift's title
  notes: string              // OBSERVACIONES minus the parsed load (free coaching note)
  weeks: Record<number, WeekCell> // per-week overrides (week 2+); week 1 = base fields
  raw: { exercise: string; reps: string; series: string; obs: string }
  baseCol?: number           // sheet column of the REPS cell (default 2 = C); 3 in the block-code layout
  nameCol?: number           // sheet column of the exercise NAME cell (default 1 = B) — where "lo que hizo" notes hang
  weekCols?: Record<number, number> // every "Semana N" column of this day, blank cells included (writeback target)
  done?: Record<number, DoneEntry>  // what the member really did per week, read back from the sheet note
  swappedFrom?: string       // set by liftOfWeek: the base lift a variation week replaced ("Z Press")
  fromDay?: { id: string; label: string } // pulled into today's session from another day (see pull.ts)
  inPlaceOf?: { id: string; name: string } // ...and trained IN PLACE OF this lift of today's (it takes its slot)
}

/** One week of "what I really did" for one exercise. The strings are the app's own
 *  prescription format ("10×3 · 27,5 kg") so they read the same in the app and in
 *  the coach's sheet note; `plan` is the coach's ORIGINAL prescription. */
export interface DoneEntry {
  week: number
  date: string       // YYYY-MM-DD
  plan?: string
  did?: string
  series?: string    // per-series breakdown "1ª 100×4 · 2ª 105×3"
  comment?: string
}

export interface Block {
  tag: SectionTag
  title: string              // human label: "The Big One", "Accesorios"…
  circuit: boolean           // exercises performed together as rounds (superset/circuit/big pair)
  rounds: number | null      // number of rounds (= series count)
  timed: boolean             // HIIT / time-based (seconds, not reps)
  exercises: ExerciseRow[]
}

export interface RoutineDay {
  id: string
  label: string              // "DÍA 1"
  index: number
  warmup: string             // free-text warm-up line
  weeks: number[]            // week numbers available for this day (incl. 1)
  blocks: Block[]
}

export interface RoutineMeta {
  sessionsPerWeek: string    // "4 x semana"
  startDate: string          // raw "12 de enero de 2026" (the latest of the tabs, see planStart.ts)
  firstTabStart?: string     // the first tab's date, when it disagrees with startDate
  weeks: string              // "8 semanas"
  goal: string               // "Fuerza+hipertrofia"
}

export interface Routine {
  title: string              // sheet title, e.g. "Enero 2026"
  meta: RoutineMeta
  days: RoutineDay[]
  weeksAvailable: number[]   // union of week numbers across all days (incl. 1)
  totalWeeks: number         // from meta "8 semanas" (fallback: max weeksAvailable)
  style: 'weekly' | 'daily'  // weekly = powerlifting (per-week columns); daily = day-by-day
  parsedWarnings: string[]   // anything the parser couldn't structure (still shown raw)
}
