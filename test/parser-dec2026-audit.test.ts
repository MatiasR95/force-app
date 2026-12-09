import { describe, it, expect } from 'vitest'
import { parseRoutine, parseWeekCell, parseLoad, detectVariant } from '../src/lib/parser'
import { resolveWeek } from '../src/lib/week'
import { setsReps } from '../src/components/TechniqueChips'

// Cells and layouts from the Dec 2026 gym-wide audit (159 live routines read through
// the real parser and compared against the coaches' sheets).

const cell = (raw: string, base = '') => parseWeekCell(raw, 3, 6, base)!
const triple = (raw: string) => { const c = cell(raw); return [c.reps, c.sets, c.repsRaw ?? null, c.complex] }

describe('per-side shorthand "XL" and friends', () => {
  it('"6XL x4", "12 XL x3", "14 XLx3", "5xl x 4" are reps per side × series', () => {
    expect(triple('6XL x4')).toEqual([6, 4, '6 x lado', false])
    expect(triple('12 XL x3')).toEqual([12, 3, '12 x lado', false])
    expect(triple('14 XLx3')).toEqual([14, 3, '14 x lado', false])
    expect(triple('5xl x 4')).toEqual([5, 4, '5 x lado', false])
  })
  it('keeps the weight or band behind it', () => {
    const c = cell('8XL x3 15kg')
    expect([c.reps, c.sets, c.load?.value]).toEqual([8, 3, 15])
    expect(cell('10XL x3 Violeta').load?.band).toBe('Violeta')
  })
  it('"5xlado4", "6 x lado 4", "4xlado (8)x3" and a bare "10xlado"', () => {
    expect(triple('5xlado4')).toEqual([5, 4, '5 x lado', false])
    expect(triple('6 x lado 4')).toEqual([6, 4, '6 x lado', false])
    expect(triple('4xlado (8)x3')).toEqual([4, 3, '4 x lado', false])
    expect(triple('10xlado')).toEqual([10, null, '10 x lado', false])
  })
  it('a weight after the side is not the series', () => {
    const c = cell('8 x lado 15kg')
    expect([c.reps, c.sets, c.load?.value]).toEqual([8, null, 15])
  })
  it('"(XL)" on a load means per side', () => {
    expect(parseLoad('13,75kg (XL) + Banda').perSide).toBe(true)
  })
})

describe('counted reps and labelled targets', () => {
  it('totals, steps, laps', () => {
    expect(triple('16totalesx4')).toEqual([16, 4, '16 totales', false])
    expect(triple('20 totales x3')).toEqual([20, 3, '20 totales', false])
    expect(cell('12 totales 10kg').load?.value).toBe(10)
    expect(triple('12 pasos x lado')).toEqual([12, null, '12 pasos x lado', false])
    expect(triple('8ida y vueltaX3')).toEqual([8, 3, '8 ida y vuelta', false])
  })
  it('a hold in brackets: "4 (4\\") X4"', () => {
    expect(triple('4 (4") X4')).toEqual([4, 4, '4 (4″)', false])
  })
  it('"12 con 15kg X3"', () => {
    const c = cell('12 con 15kg X3')
    expect([c.reps, c.sets, c.load?.value, c.complex]).toEqual([12, 3, 15, false])
  })
  it('parts with a side or a hold on any of them, or no series', () => {
    expect(triple('8 + 6x lado X3')).toEqual([null, 3, '8 + 6 x lado', false])
    expect(triple('7x lado + 12X3')).toEqual([null, 3, '7 x lado + 12', false])
    expect(triple('10+10 + 12"X2')).toEqual([null, 2, '10 + 10 + 12″', false])
    expect(triple('15" + 15"X3')).toEqual([null, 3, '15″ + 15″', false])
    expect(triple('14"+14"+14"x3')).toEqual([null, 3, '14″ + 14″ + 14″', false])
    expect(triple('6+6')).toEqual([null, null, '6 + 6', false])
    expect(triple('6 + 3 + 3 + 3 +3')).toEqual([null, null, '6 + 3 + 3 + 3 + 3', false])
  })
  it('a target in words or symbols, then the series', () => {
    const f = cell('4 - 6 - FX3 VERDE')
    expect([f.repsRaw, f.sets, f.load?.band]).toEqual(['4 - 6 - F', 3, 'VERDE'])
    expect(triple('80%Fx3')).toEqual([null, 3, '80%F', false])
    expect(triple('RIR:0X2')).toEqual([null, 2, 'RIR:0', false])
    expect(triple('ida, vuelta, idax3')).toEqual([null, 3, 'ida, vuelta, ida', false])
  })
  it('still leaves real prose and double schemes alone', () => {
    expect(cell('AMRAPX1+3X3').complex).toBe(true)
    expect(cell('12X + 10X2').complex).toBe(true)
    expect(cell('Naranjas').complex).toBe(true)
  })
  it('"×" is the coach\'s X, and "mismonque semana 4" is still "same as week 4"', () => {
    expect(triple('10+1"×3')).toEqual([null, 3, '10 + 1″', false])
    const m = parseWeekCell('mismonque semana 4', 6)!
    expect([m.inherit, m.inheritFrom]).toEqual([true, 4])
  })
})

describe('a cell that only moves the weight', () => {
  it('keeps reps and series and is not "complex"', () => {
    const c = cell('52,5kg x lado')
    expect([c.reps, c.sets, c.load?.value, c.load?.perSide, c.complex]).toEqual([null, null, 52.5, true, false])
    expect(cell('con 25 kg').load?.value).toBe(25)
    expect(cell('con 23,75').load?.value).toBe(23.75)
    // a lone number is not a weight
    expect(cell('1').complex).toBe(true)
  })
  it('resolves on top of the previous week', () => {
    const r = parseRoutine([
      ['DÍA 1', '', '', '', '', 'Semana 2', 'Semana 3'],
      ['', 'EJERCICIO', 'REPETICIONES', 'SERIES', 'OBSERVACIONES'],
      ['THE BIG ONE', 'Sentadillas', '5', '4', '10kg x lado', '15kg x lado', '6X4'],
    ])
    const ex = r.days[0].blocks[0].exercises[0]
    const w2 = resolveWeek(ex, 2)
    expect([w2.reps, w2.sets, w2.load.value, w2.complexRaw]).toEqual([5, 4, 15, null])
    expect(resolveWeek(ex, 3).load.value).toBe(15)
  })
})

describe('loads', () => {
  it('a weight only in brackets next to a scheme is the weight', () => {
    expect(cell('3X5 (40kg)').load?.value).toBe(40)
    expect(cell('4X3 (35kg dolor muñeca)').load?.value).toBe(35)
    expect(parseLoad('RIR: 2 (35kg por lado)')).toMatchObject({ value: 35, perSide: true })
    // …but a band outside still wins, and an all-bracket comment stays a comment
    expect(parseLoad('Rojas (hice fuerza alternada 6kg)')).toMatchObject({ value: null, band: 'Rojas' })
    expect(parseLoad('(pasé a barra con 7,5kg x lado e hice 8 repeticiones').value).toBeNull()
    // and a weight outside keeps winning
    expect(parseLoad('60 x lado (la próxima subí 2,5kg)').value).toBe(60)
  })
  it('a slash range starts at the first weight', () => {
    expect(parseLoad('MC 22,5/25kg').value).toBe(22.5)
    expect(parseLoad('8/10kg x lado')).toMatchObject({ value: 8, perSide: true })
  })
  it('numbers that count something else are not kilos', () => {
    expect(parseLoad('4 ladrillos').value).toBeNull()
    expect(parseLoad('5/6 ladrillos').value).toBeNull()
    expect(parseLoad('10/15segundo entre mini series').value).toBeNull()
    expect(parseLoad('30¨ X3').value).toBeNull()
    expect(parseLoad('2-0-2').value).toBeNull()
    expect(parseLoad('2 KB Amarillas - Violetas').value).toBeNull()
    expect(parseLoad('14 con violetas,14 sin').value).toBeNull()
  })
  it('dumbbell prefix, lost comma, half kilo', () => {
    expect(parseLoad('MC: 17,5').value).toBe(17.5)
    expect(parseLoad('MC 20/KB Violeta').value).toBe(20)
    expect(parseLoad('3 75 x lado')).toMatchObject({ value: 3.75, perSide: true })
    expect(parseLoad('12 1/2').value).toBe(12.5)
    // unchanged
    expect(parseLoad('25 x lado').value).toBe(25)
    expect(parseLoad('20k (falte dos semanas)').value).toBe(20)
  })
  it('a loaded hold keeps its weight', () => {
    const c = cell('15" 17,5kg x lado')
    expect([c.timeSec, c.load?.value, c.load?.perSide]).toEqual([15, 17.5, true])
  })
})

describe('swaps and variants', () => {
  it('"sin cajón" is the lift WITHOUT the box', () => {
    expect(detectVariant('2X3 sin cajón', 'Dominadas Supinas')).toBe('sin cajón')
  })
  it('"Flex. Brazo" names a lift', () => {
    expect(cell('12X4 Flex. Brazo KB Alternadas', 'Apertura Plana').name).toBe('Flex. Brazo KB Alternadas')
  })
})

describe('sheet structure', () => {
  it('a SERIES cell merged down a circuit reaches every row (Rodrigo Valdovinos)', () => {
    const r = parseRoutine([
      ['DÍA 1', '', '', '', '', 'Semana 2'],
      ['', 'EJERCICIO', 'REPETICIONES', 'SERIES', 'OBSERVACIONES'],
      ['ACCESORIOS', 'Kodama Press MC', '8', '3', '25kg', '8x4'],
      ['', 'Remo Polea 1B (sentado)', '6 XL', '', '10kg x lado', '6XL x4'],
      ['', 'Puente Gluteo', '8', '', '30kg x lado', '8x4'],
    ])
    const exs = r.days[0].blocks[0].exercises
    expect(exs.map((e) => e.sets)).toEqual([3, 3, 3])
    expect(setsReps(exs[1], 1)).toBe('6 XL × 3')
    expect(setsReps(exs[1], 2)).toBe('6 x lado × 4')
  })
  it('paired REPS/SERIES columns are a per-series plan (Vicky Ricetti)', () => {
    const r = parseRoutine([
      ['DÍA 1'],
      ['', 'EJERCICIO', 'REPETICIONES', 'SERIES', 'OBSERVACIONES'],
      ['THE BIG ONE', 'Press Plano', '2 / 3', '3 / 2', '16,25kg x lado / 18kg x lado'],
    ])
    const ex = r.days[0].blocks[0].exercises[0]
    expect(ex.plan).toEqual([2, 2, 2, 3, 3])
    expect(ex.load.value).toBe(16.25)
    expect(resolveWeek(ex, 1).complexRaw).toBe('2 × 3 + 3 × 2')
  })
  it('an unfilled template day (warm-up, no exercises) is dropped (Julieta Garcia Torres)', () => {
    const r = parseRoutine([
      ['DÍA 1'], ['WARM-UP', 'Buenos días x2'],
      ['', 'EJERCICIO', 'REPETICIONES', 'SERIES', 'OBSERVACIONES'],
      ['THE BIG ONE', 'Sentadillas', '5', '4', '20kg x lado'],
      ['DÍA 1'], ['WARM-UP', 'Buenos días x2'],
      ['', 'EJERCICIO', 'REPETICIONES', 'SERIES', 'OBSERVACIONES'],
      ['THE BIG ONES', ''],
    ])
    expect(r.days.map((d) => d.label)).toEqual(['DÍA 1'])
    // a sheet with no exercise at all still keeps its days (nothing to crash on)
    expect(parseRoutine([['DÍA 1'], ['WARM-UP', 'Buenos días x2']]).days).toHaveLength(1)
  })
  it('weeks written past the header\'s "8 semanas" stay reachable (Candela Perea, Belu)', () => {
    const r = parseRoutine([
      ['', '', 'Semanas', '2 semanas'],
      ['DÍA 1', '', '', '', '', 'Semana 2', 'Semana 3'],
      ['', 'EJERCICIO', 'REPETICIONES', 'SERIES', 'OBSERVACIONES'],
      ['THE BIG ONE', 'Sentadillas', '5', '4', '20kg x lado', '5X4', '4X4'],
    ])
    expect(r.totalWeeks).toBe(3)
    // and the header still sets a longer cycle than the columns written
    const r2 = parseRoutine([
      ['', '', 'Semanas', '8 semanas'],
      ['DÍA 1', '', '', '', '', 'Semana 2'],
      ['THE BIG ONE', 'Sentadillas', '5', '4', '20kg x lado', '5X4'],
    ])
    expect(r2.totalWeeks).toBe(8)
  })
  it('block codes: nested "3.b.a", and a week cell that names another code (Macarena Martínez)', () => {
    const r = parseRoutine([
      ['DÍA 1', '', '', '', '', '', 'Semana 2', '', 'Semana 3'],
      ['', 'EJERCICIO', '', 'REPETICIONES', 'SERIES', 'OBSERVACIONES'],
      ['BLOQUE 3', '3.a', 'Press plano', '5', '4', '13,75kg (XL)', '5X4', '', '6X4'],
      ['', '3.b.a', 'Sentadilla Frontal', '5', '', '15kg x lado', '3.b.a 5X4', '', '3.b.b 10X4'],
      ['', '3.b.b', 'Puente de gluteos BR', '8 (1")', '', '30kg x lado'],
    ])
    const exs = r.days[0].blocks.flatMap((b) => b.exercises)
    expect(exs.map((e) => e.name)).toEqual(['Press plano', 'Sentadilla Frontal', 'Puente de gluteos BR'])
    const sq = exs[1]
    const w2 = resolveWeek(sq, 2)
    expect([w2.name, w2.reps, w2.sets, w2.load.value]).toEqual(['Sentadilla Frontal', 5, 4, 15])
    const w3 = resolveWeek(sq, 3)
    expect([w3.name, w3.substitution, w3.reps, w3.sets, w3.load.value]).toEqual(['Puente de gluteos BR', true, 10, 4, 30])
  })
})
