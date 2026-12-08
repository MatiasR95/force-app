import { describe, it, expect } from 'vitest'
import { parseRoutine, parseWeekCell, parseLoad } from '../src/lib/parser'
import { resolveWeek } from '../src/lib/week'
import { buildCellWrites, _resetWritebackMemory } from '../src/lib/sheetWrite'

// Cells and layouts from the Nov 2026 gym-wide audit of every live routine.

describe('week cells seen in real sheets', () => {
  it('"10X 25kg" is 10 reps at 25 kg, not 25 series (Agu Rivera, Mili Franco)', () => {
    const c = parseWeekCell('10X 25kg', 8)!
    expect(c.reps).toBe(10)
    expect(c.sets).toBeNull()
    expect(c.load?.value).toBe(25)
  })

  it('"5X427kg x lado" = 5×4 @ 27 kg per side, never 427 kg (Agustín Spinedi)', () => {
    const c = parseWeekCell('5X427kg x lado', 4)!
    expect([c.reps, c.sets, c.load?.value, c.load?.perSide]).toEqual([5, 4, 27, true])
  })

  it('a load written before the scheme (Celina Consigliere)', () => {
    const c = parseWeekCell('32,5kg x lado 2X5', 7)!
    expect([c.reps, c.sets, c.load?.value, c.complex]).toEqual([2, 5, 32.5, false])
  })

  it('three-part reps × series', () => {
    const c = parseWeekCell('6+6+6X3', 7)!
    expect([c.repsRaw, c.sets, c.complex]).toEqual(['6+6+6', 3, false])
    expect(parseWeekCell('5 + 5 + 5 X3', 2)!.repsRaw).toBe('5+5+5')
  })

  it('a percentage is not a weight (Macarena Martínez)', () => {
    expect(parseLoad('80% (32,5kg x lado)').value).toBe(32.5)
    expect(parseLoad('85%').value).toBeNull()
    // the bracketed-comment rule still holds when a real weight is outside
    expect(parseLoad('60 x lado (la próxima subí 2,5kg)').value).toBe(60)
  })
})

describe('warm-up line under another label', () => {
  // Leandro Noya / Agustín Oliver / Bruno Martini: column A says "POTENCIA" on the
  // warm-up row, so the whole chained warm-up became an exercise
  const r = parseRoutine([
    ['DÍA 1', '', '', '', '', 'Semana 2'],
    ['POTENCIA', 'Buenos Días Barra 10 x 2 + Subidas al banco 6 x 2 + Flexiones de brazo 6 x 2'],
    ['', 'EJERCICIO', 'REPETICIONES', 'SERIES', 'OBSERVACIONES'],
    ['', 'Saltos c/ Kb', '3', '1°', 'Celestes'],
    ['', 'Saltos c/ Kb', '3', '3', 'Grises', '3X4'],
    ['THE BIG ONE', 'Sentadillas', '5', '4', '40kg x lado', '5X4 42,5kg x lado'],
  ])
  const d = r.days[0]
  it('becomes the warm-up, and the label still names the section', () => {
    expect(d.warmup).toMatch(/^Buenos Días Barra/)
    const names = d.blocks.flatMap((b) => b.exercises.map((e) => e.name))
    expect(names.some((n) => n.includes('+'))).toBe(false)
    expect(d.blocks.find((b) => b.title === 'Potencia')?.exercises[0].name).toBe('Saltos c/ Kb')
  })
  it('an unlabelled warm-up line is read too (Gonzalo Pontes, Vicky Ricetti)', () => {
    const r2 = parseRoutine([
      ['DÍA 1'],
      ['', 'Carpas 10X2 + Ranas 10X2 + MOV. 90/90 10X2'],
      ['', 'EJERCICIO', 'REPETICIONES', 'SERIES', 'OBSERVACIONES'],
      ['THE BIG ONE', 'Sentadillas', '5', '4', '40kg x lado'],
    ])
    expect(r2.days[0].warmup).toBe('Carpas 10X2 + Ranas 10X2 + MOV. 90/90 10X2')
  })
})

describe('block-code layout (Macarena Martínez, Oct 2026)', () => {
  // an extra column holds "1.a", "2.b"…; the name moves to C, reps to D, series to E,
  // obs to F; meta labels sit in D; the "Semana N" headers have a row of their own
  const rows = [
    ['DÍA 1'],
    ['', '', '', 'Fecha de Inicio', '2026-08-26T03:00:00.000Z'],
    ['', '', '', 'Semanas', '6 Semanas'],
    ['', '', '', 'DÍA 2', '', 'True', 'Semana 2', 'True', 'Semana 3'],
    ['WARM-UP', '', '', 'Mov. 90/90 10x2 + Carpas 10x2'],
    ['', 'EJERCICIO', '', 'REPETICIONES', 'SERIES', 'OBSERVACIONES'],
    ['', 'Sentadillas', '', '6', '1°', '15kg x lado'],
    ['BLOQUE 1', '1.a', 'Sentadillas', '5 / 4', '2 / 1', '80% (32,5kg x lado)', '4X4 82% (2 de 32,5 / 2 de 30)', '', '3X3 31,5kg x lado'],
    ['', '1.b', 'Dominadas Neutras', '3', '4', '5kg / 2,5kg', '3X4 2,5kg', '', '3X5 3kg'],
    ['', '', 'Pall OFF PBD', "20''", '', '20kg x lado'],
  ]
  const r = parseRoutine(rows)
  const ex = r.days[0].blocks.flatMap((b) => b.exercises)
  it('reads names, reps, series and loads from the shifted columns', () => {
    expect(ex.map((e) => e.name)).toEqual(['Sentadillas', 'Sentadillas', 'Dominadas Neutras', 'Pall OFF PBD'])
    const sq = ex[1]
    expect(sq.load.value).toBe(32.5)
    expect(resolveWeek(sq, 2).sets).toBe(4)
    expect(resolveWeek(sq, 3).load.value).toBe(31.5)
    expect(resolveWeek(ex[2], 3).reps).toBe(3)
    expect(resolveWeek(ex[2], 3).sets).toBe(5)
  })
  it('reads the shifted meta and the separate week-header row', () => {
    expect(r.meta.startDate).toBe('2026-08-26T03:00:00.000Z')
    expect(r.totalWeeks).toBe(6)
    expect(r.style).toBe('weekly')
    expect(r.days[0].warmup).toBe('Mov. 90/90 10x2 + Carpas 10x2')
  })
  it('writes an edited weight back to the shifted OBSERVACIONES cell', () => {
    _resetWritebackMemory()
    const w = buildCellWrites(ex[3], 1, { kg: 22.5 })
    expect(w).toEqual([{ row: 9, col: 5, value: '22,5kg x lado', prev: '20kg x lado', tint: true }])
  })
})

describe('variation-week swap names what it replaces (Matias, Noviembre 2026 Día 5)', () => {
  const W = ['Semana 2', 'Semana 3', 'semana 4', 'Semana 5']
  const r = parseRoutine([
    ['DAY 5', '', '', '', '', ...W],
    ['', 'EJERCICIO', 'REPETICIONES', 'SERIES', 'OBSERVACIONES'],
    ['THE BIG ONE', 'Z Press', '5', '5', '10kg x lado', '6X5', '', '6X5 27,5kg x lado Press Hombros', '7X5'],
    ['ACCESORIOS', 'Kodama Press', '6', '', '20kg x lado', '7X4', '8X4', '8X4 25kg Press Plano 1 brazo', ''],
  ])
  const [z] = r.days[0].blocks.flatMap((b) => b.exercises)
  it('week 3 is still Z Press; week 4 is Press Hombros "en lugar de Z Press"', async () => {
    const { liftOfWeek } = await import('../src/lib/week')
    expect(liftOfWeek(z, 3).name).toBe('Z Press')
    expect(liftOfWeek(z, 3).swappedFrom).toBeUndefined()
    const w4 = liftOfWeek(z, 4)
    expect(w4.name).toBe('Press Hombros')
    expect(w4.swappedFrom).toBe('Z Press')
    // resolving twice (Entrenar resolves an already-swapped row) keeps the original
    expect(liftOfWeek(w4, 4).swappedFrom).toBe('Z Press')
    expect(liftOfWeek(z, 5).name).toBe('Z Press')
  })
})
