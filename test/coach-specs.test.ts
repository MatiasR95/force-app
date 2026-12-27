import { describe, it, expect, beforeEach } from 'vitest'
import { parseLoad, parseRoutine } from '../src/lib/parser'
import { liftOfWeek, resolveWeek, seriesTarget } from '../src/lib/week'
import { liftTitle, loadText, setsReps } from '../src/components/TechniqueChips'
import { seriesMismatch, unshown } from '../src/lib/coverage'
import { buildCellWrites, replaceKg, _resetWritebackMemory } from '../src/lib/sheetWrite'
import type { ExerciseRow } from '../src/lib/types'

// Dec 27 2026: Matías opened his variation week and the app said "Sentadillas" where the
// sheet said "Sentadillas Tempo 3¨". Everything a coach writes in a cell has to reach the
// screen. Formats below come from live sheets.

/** One lift with its base cells and the "Semana N" cells given (2, 3, 4…). */
function lift(name: string, reps: string, series: string, obs: string, ...weeks: string[]): ExerciseRow {
  const r = parseRoutine([
    ['DÍA 1', '', '', '', '', ...weeks.map((_, i) => `Semana ${i + 2}`)],
    ['', 'EJERCICIO', 'REPETICIONES', 'SERIES', 'OBSERVACIONES'],
    ['THE BIG ONE', name, reps, series, obs, ...weeks],
  ], 'Test')
  const ex = r.days[0].blocks.flatMap((b) => b.exercises).find((e) => e.name.startsWith(name.slice(0, 5)))
  if (!ex) throw new Error('lift not parsed')
  return ex
}
const title = (ex: ExerciseRow, w: number) => liftTitle(liftOfWeek(ex, w))
const load = (ex: ExerciseRow, w: number) => loadText(liftOfWeek(ex, w), w)

describe('the coach says how, the lift says it too', () => {
  const squat = lift('Sentadillas', '5', '4', '42,5kg x lado',
    '5X4 45kg x lado Sentadillas Tempo 3¨', '3X5 42,5kg x lado Sentadillas Pausa 2¨', '4X4 37,5kg x lado Sentadillas 1,5 reps', '5X4 50kg x lado')
  it('puts tempo, pause and one-and-a-half reps in the name', () => {
    expect(title(squat, 2)).toBe('Sentadillas · Tempo 3″')
    expect(title(squat, 3)).toBe('Sentadillas · Pausa 2″')
    expect(title(squat, 4)).toBe('Sentadillas · 1½ reps')
  })
  it('keeps it to its own week', () => {
    expect(title(squat, 1)).toBe('Sentadillas')
    expect(title(squat, 5)).toBe('Sentadillas')
  })
  it('a swapped lift brings its own pause and drops the other lift’s weight', () => {
    const calf = lift('Gemelos 1 pie', '15', '4', 'Violeta', '12X4 Gemelos SSB+2¨', '10X3 Reverse Hyper')
    expect(title(calf, 2)).toBe('Gemelos SSB · Pausa 2″')
    expect(load(calf, 3)).not.toContain('Violeta')
  })
})

describe('two loads in one cell', () => {
  const ex = lift('Sentadillas', '5', '4', '42,5kg x lado', '3X3 50kg + 5X1 45kg x lado')
  it('gives each series its own target', () => {
    const r = resolveWeek(ex, 2)
    expect([0, 1, 2, 3].map((i) => seriesTarget(r, i))).toEqual([
      { reps: 3, kg: 50 }, { reps: 3, kg: 50 }, { reps: 3, kg: 50 }, { reps: 5, kg: 45 }])
    expect(load(ex, 2)).toBe('50 → 45 kg /lado')
    expect(seriesMismatch(ex, 2)).toBe(null)
  })
  it('an edit rewrites the heaviest one only', () => {
    _resetWritebackMemory()
    expect(buildCellWrites(ex, 2, { kg: 52.5 })[0].value).toBe('3X3 52,5kg + 5X1 45kg x lado')
  })
})

describe('loads with more than one number', () => {
  const text = (obs: string) => load(lift('Press Hombros', '8', '4', obs), 1)
  it('shows a range and a drop set whole', () => {
    expect(text('8/9kg x lado')).toBe('8/9 kg /lado')
    expect(text('12,5 - 10 kg x lado')).toBe('12,5/10 kg /lado')
    expect(text('9+8kg x lado')).toBe('9 + 8 kg /lado')
    expect(text('10kg+9kg')).toBe('10 + 9 kg')
    expect(text('Rosa/Celeste')).toBe('Rosa/Celeste')
  })
  it('"5kg + semana 1" is a difference, never a 5 kg lift', () => {
    expect(parseLoad('5kg + semana 1').value).toBe(null)
    expect(text('5kg + semana 1')).toBe('5 kg + semana 1')
    expect(text('2kg - Semana 1')).toBe('2 kg – semana 1')
  })
  it('does not mistake other numbers for the weight', () => {
    expect(parseLoad('RIR:1 - 32 1/2kg').value).toBe(32.5)
    expect(parseLoad('Mismos kg semana 1/ 30 kg por lado').value).toBe(30)
    expect(parseLoad('10kg x 3-4').shown).toBeUndefined()
    expect(parseLoad('Banda Verde+10kg').delta).toBeUndefined()
    expect(parseLoad('+5kg').delta).toBe(true)
  })
  it('"sin carga" takes the weight off, a longer note does not', () => {
    const ex = lift('Dominadas', '5', '4', '2,5kg', '8x4 sin carga')
    expect(load(ex, 2)).toBe('Sin peso')
    expect(parseLoad('c/kg, sin kg e iso.').none).toBeUndefined()
  })
})

describe('what was done goes back to the sheet readable', () => {
  beforeEach(() => _resetWritebackMemory())
  it('replaces the whole load, not its last number', () => {
    expect(replaceKg('8/9kg x lado', 10)).toBe('10kg x lado')
    expect(replaceKg('5X4 25/27,5kg x lado', 30)).toBe('5X4 30kg x lado')
    expect(replaceKg('5kg + semana 1', 100)).toBe('100kg')
  })
  it('an increment becomes the weight lifted ("+65kg" would add 65 again)', () => {
    expect(replaceKg('5X4 +5kg', 65)).toBe('5X4 65kg')
    expect(replaceKg('Banda Verde+10kg', 12.5)).toBe('Banda Verde+12,5kg')
  })
})

describe('coverage: the net under the parser', () => {
  it('is silent when the screen says it all', () => {
    const ex = lift('Sentadillas', '5', '4', '42,5kg x lado', '5X4 45kg x lado Sentadillas Tempo 3¨', 'Mismo semana ant.', '10 xladox3 20 kg')
    for (const w of [1, 2, 3, 4]) expect(unshown(ex, w)).toBe(null)
  })
  it('hands over the coach’s words when it does not', () => {
    const ex = lift('Subidas al cajón', '5', '4', 'Celestes', '5X4 MAS PESO', '8X4 Celestes (sin apoyar atrás)')
    expect(unshown(ex, 2)?.raw).toBe('5X4 MAS PESO')
    expect(unshown(ex, 3)?.words).toContain('apoyar')
    expect(setsReps(liftOfWeek(ex, 2), 2)).toBe('5 × 4')
  })
})
