import type { ExerciseRow } from './types'
import { resolveWeek, liftOfWeek } from './week'
import { deburr } from './normalize'
import { liftTitle, setsReps, repsText, loadText, techLabel } from '../components/TechniqueChips'

// "Does the screen say everything the coach wrote?"
//
// Every parsing problem so far was found the same way: a member trained, and the app
// had quietly left out a word ("Tempo 3¨", "sin carga", a back-off set). This compares
// the coach's cell with what the app shows for it, word by word and number by number.
// Two users of the same answer: Entrenar prints the coach's own text when something is
// missing (so nothing is ever lost), and `npm run audit` lists those cells every week.

/** Words that carry no instruction once the numbers are on screen. */
const FILLER = new Set(['x', 'kg', 'kgs', 'kilos', 'lado', 'lad', 'ado', 'aldo', 'side', 'xl', 'por', 'per', 'c', 'u', 'a', 'al', 'con', 'de', 'del',
  'la', 'el', 'los', 'las', 'y', 'e', 'en', 'o', 'p', 's', 'mc', 'reps', 'rep', 'repes', 'serie', 'seg', 'segundo', 'pausa', 'cada', 'trabajo', 'entre', 'seri', 'normal', 'final', 'lg', 'g', 'k', 'kkg', 'b', 'kb'].map((w) => w.replace(/s$/, '')))

function tokens(text: string): string[] {
  return (deburr(text)
    .replace(/×/g, 'x').replace(/1\s*½|1\s+1\/2/g, '1.5')
    // "6xladox4", "10 xlado", "x lad o": the side mark glued to its neighbours
    .replace(/^\s*\d+(?:\s*[.)]\s*[a-z])+\s+/, '') // a block code ("3.b.a 5X4")
    .replace(/\banotar(?:\s+(?:el\s+)?peso)?\b/g, ' ') // "Anotar peso >>>": the app already asks for it
    .replace(/(\d)\s+1\/2\b/g, '$1.5').replace(/([.,]\d)0+(?=\D|$)/g, '$1')
    .replace(/c\/u/g, ' ').replace(/\bxl\s*x?(?=\s*\d|\b)/g, ' ')
    .replace(/x\s*l\s*ad\s*o|xl\s*ado/g, ' lado ')
    .replace(/([a-z]{3,})x(?=\s*\d)/g, '$1 ')
    .replace(/\bf(?=\s*x\s*\d)/g, 'f ')
    .match(/\d+(?:[.,]\d+)?|[a-zñ]+/g) ?? [])
    .map((t) => t.replace(',', '.').replace(/^(\d+)\.0+$/, '$1').replace(/^([a-zñ]{3,}?)(?:es|s)$/, '$1'))
    // a band colour reads the same in any gender: "Violetas" / "Rojo"
    .map((t) => t.replace(/^(roj|negr|amarill)[oa]$/, '$1'))
}

/** Everything the app puts on screen for this lift, this week. */
export function shownText(row: ExerciseRow, week: number): string {
  const ex = liftOfWeek(row, week)
  return [ex.name, liftTitle(ex), setsReps(ex, week), repsText(ex, week), loadText(ex, week),
    resolveWeek(ex, week).load.none ? 'sin carga' : '', ...ex.techniques.map(techLabel)].join(' ')
}

/** The coach's text for this week that the app would otherwise not show, or null.
 *  A blank or "Mismo semana ant." cell adds nothing to say. */
export function unshown(row: ExerciseRow, week: number): { raw: string; words: string[] } | null {
  const w = row.weeks[week]
  if (row.isWarmupRamp || w?.inherit) return null
  // still on the base prescription: what counts is the coach's OBSERVACIONES
  const base = !w && !Object.keys(row.weeks).some((k) => Number(k) <= week)
  const raw = (w ? w.raw : base ? row.raw.obs : '').trim()
  if (!raw || /^[-–—]+$/.test(raw)) return null
  const shown = new Set(tokens(shownText(row, week)))
  // the base lift restated in the cell ("Sentadilla +1¨ 5X4") is no news either
  for (const t of tokens(row.raw.exercise)) shown.add(t)
  const inc = w?.load?.delta // "+5kg" is on screen as last week's weight plus five
  const words = [...new Set(tokens(raw))].filter((t) => !FILLER.has(t) && !shown.has(t) && !(inc && /^\d/.test(t)))
  return words.length ? { raw, words } : null
}

/** Series the cell adds up to ("3X3 50kg + 5X1 45kg" = 4) against the ones the app
 *  counts. Null when they agree or the cell isn't a plain sum of N×M blocks. */
export function seriesMismatch(row: ExerciseRow, week: number): { cell: number; app: number } | null {
  const w = row.weeks[week]
  if (!w || w.inherit || row.isWarmupRamp) return null
  const text = w.raw.replace(/\([^)]*\)/g, ' ').replace(/×/g, 'X')
  const blocks = [...text.matchAll(/(?<![\d+]\s*)\b(\d+)\s*[xX]\s*(\d{1,2})(?![\d.,]|\s*kg)/g)]
  if (blocks.length < 2 || !/\d\s*[xX]\s*\d[^+]*\+\s*\d+\s*[xX]\s*\d/.test(text)) return null
  const cell = blocks.reduce((n, m) => n + parseInt(m[2], 10), 0)
  const r = resolveWeek(row, week)
  const app = r.plan?.length ?? r.sets ?? 0
  return cell !== app ? { cell, app } : null
}
