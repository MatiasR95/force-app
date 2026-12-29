import type { ExerciseRow, Technique } from '../lib/types'
import { resolveWeek } from '../lib/week'

export function techLabel(t: Technique): string {
  switch (t.type) {
    case 'tempo': return `Tempo ${t.value}`
    case 'pause': return `Pausa ${t.seconds}″`
    case 'oneHalf': return '1½ reps'
    case 'myoreps': return 'Myo-reps'
    case 'cluster': return t.restSeconds ? `Cluster ${t.restSeconds}″` : 'Cluster'
    case 'band': return t.color.replace(/^\w/, (c) => c.toUpperCase())
    case 'perSide': return 'Por lado'
    case 'amrap': return 'Al fallo'
  }
}

/** The lift's name as a member should READ it.
 *
 *  Coaches write the tempo inside the exercise cell ("Press Plano TEMPO 3:1:0"),
 *  which the parser also lifts out as a technique — so the screen ended up saying
 *  the same thing three times: in the title, in the chip and on the pacer. The
 *  parsed value is the one that's actionable, so the raw token comes out of the
 *  title. Only the display changes: ids, record matching and the sheet write-back
 *  all still use `ex.name`.
 */
export function liftName(ex: ExerciseRow): string {
  if (!ex.techniques.some((t) => t.type === 'tempo')) return ex.name
  return ex.name.replace(/\s*TEMPO\s*\d\s*:\s*\d\s*:\s*\d\s*/i, ' ').replace(/\s{2,}/g, ' ').trim() || ex.name
}

/** HOW the coach wants it done, when the name doesn't already say so: "Tempo 3″",
 *  "Pausa 2″ · 1½ reps". Empty for a lift with no instruction. */
export function liftSpec(ex: ExerciseRow): string {
  const name = liftName(ex)
  return (ex.how ?? []).filter((t) =>
    (t.type === 'tempo' && !/tempo/i.test(name))
    || (t.type === 'pause' && !/pausa|(?:\+|c\/|\()\s*\d+\s*["¨'’´″”]/i.test(name))
    || (t.type === 'oneHalf' && !/reps?\b/i.test(name)),
  ).map(techLabel).join(' · ')
}

/** The whole thing as one string, for tight spots: "Sentadillas · Tempo 3″". */
export const liftTitle = (ex: ExerciseRow): string => [liftName(ex), liftSpec(ex)].filter(Boolean).join(' · ')

/** The lift as it's trained: its name, and the coach's "how" beside it in gold. */
export function LiftName({ ex }: { ex: ExerciseRow }) {
  const spec = liftSpec(ex)
  return <>{liftName(ex) || '—'}{spec && <> <span className="lift-spec">{spec}</span></>}</>
}

export function TechniqueChips({ ex, week = 1 }: { ex: ExerciseRow; week?: number }) {
  // Drop the "Por lado" chip when the load already shows "/lado" (avoid the duplicate),
  // the ones the title already says in gold (LiftName), and a band that isn't this
  // week's (or is the load itself, already shown as such).
  const load = resolveWeek(ex, week).load
  const techs = ex.techniques
    .filter((t) => !ex.how?.some((h) => h.type === t.type))
    .filter((t) => !(t.type === 'perSide' && load.value != null))
    .filter((t) => !(t.type === 'band' && (load.value == null || !load.raw.toLowerCase().includes(t.color.toLowerCase()))))
  if (!techs.length) return null
  return (
    <div className="flex flex-wrap gap-1.5 mt-2">
      {techs.map((t, i) => (
        <span key={i} className="chip">{techLabel(t)}</span>
      ))}
    </div>
  )
}

// "25 s", or the coach's own split when the time comes in parts ("10\"-10\"-10\"": three
// holds of 10 s — "10 s" alone would hide two of them)
function timeLabel(r: ReturnType<typeof resolveWeek>): string {
  const parts = r.repsRaw.match(/\d+\s*(?:''|"|¨|″|”|s\b)/g)
  if (parts && parts.length > 1 && r.repsRaw.includes(String(r.timeSec))) return parts.map((p) => `${parseInt(p, 10)}″`).join(' + ')
  return `${r.timeSec} s`
}

/** "REPS × SERIES" for a given week (reps first, series second); tolerant of
 *  ramp/complex rows. e.g. "5 × 4" = 5 reps in 4 series. */
export function setsReps(ex: ExerciseRow, week = 1): string {
  if (ex.isWarmupRamp) {
    const ord = ex.setOrdinal ? `${ex.rampPos ?? ex.setOrdinal}ª` : 'aprox'
    const reps = ex.repsRaw || (ex.reps != null ? String(ex.reps) : '—')
    // "1ª · 6 · 15 kg" read as three loose numbers
    return `${ord} · ${/^\d+$/.test(reps.trim()) ? `${reps.trim()} ${reps.trim() === '1' ? 'rep' : 'reps'}` : reps}`
  }
  const r = resolveWeek(ex, week)
  // timed HIIT/isometrics: show the WEEK's work-time (Semana 6 = 25″, not the base 20″)
  if (r.timeSec != null) {
    const sets = r.sets != null ? `${r.sets}` : r.setsRaw
    return sets ? `${timeLabel(r)} × ${sets}` : timeLabel(r)
  }
  if (r.complexRaw) return r.complexRaw
  const reps = r.repsRaw || (r.reps != null ? String(r.reps) : '')
  const sets = r.sets != null ? `${r.sets}` : r.setsRaw
  if (sets && reps) return `${reps} × ${sets}`
  return reps || sets || '—'
}

/** Just the reps portion (for circuit rows where series is on the header). */
export function repsText(ex: ExerciseRow, week = 1): string {
  const r = resolveWeek(ex, week)
  if (r.timeSec != null) return timeLabel(r) // week-resolved work-time (25″ at Semana 6)
  if (r.complexRaw) return r.complexRaw
  return r.repsRaw || (r.reps != null ? String(r.reps) : '—')
}

export function loadText(ex: ExerciseRow, week = 1): string {
  const load = resolveWeek(ex, week).load
  const plan = resolveWeek(ex, week).planKg
  // a different load per block of series: "50 → 45 kg/lado"
  if (plan) return `${plan.filter((k, i) => k !== plan[i - 1]).map((k) => k.toLocaleString('es-AR')).join(' → ')} kg${load.perSide ? '/lado' : ''}`
  if (load.value != null) return `${load.shown ?? load.value.toLocaleString('es-AR')} kg${load.perSide ? '/lado' : ''}`
  // a short load written in words stays whole: "Mini-Band Negra", "KB Verde Banda Azul",
  // "Rosa (en tobillos)" lost everything but the colour
  if (load.band && load.raw.length <= 26 && !/\d/.test(load.raw)) return load.raw.replace(/[.\s]+$/, '').replace(/^\S/, (c) => c.toUpperCase())
  // "KB Roja" is a kettlebell, not a red band: keep the coach's KB in front
  if (load.band) return `${/\bkb'?s?\s*:?\s+(?:roj|verd|amarill|violet|naranj|gris|negr|azul|celest|ros|marr)/i.test(load.raw) ? 'KB ' : ''}${load.band.replace(/^\w/, (c) => c.toUpperCase())}`
  if (load.none) return 'Sin peso'
  if (load.label) return load.label
  return ex.notes || '—'
}
