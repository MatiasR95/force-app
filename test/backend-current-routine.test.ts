import { describe, it, expect } from 'vitest'
import codeGs from '../apps-script/Code.gs?raw'

// The Apps Script backend isn't a module — pull the pure helpers out of Code.gs and
// evaluate them, so the "which sheet is the current routine" rule is tested on the
// real code that runs on the gym account.
const src = codeGs.replace(/\r\n/g, '\n')
const grab = (name: string) => {
  const i = src.indexOf(`function ${name}(`)
  if (i < 0) throw new Error(`${name} not found in Code.gs`)
  const j = src.indexOf('\n}\n', i)
  return src.slice(i, j + 2)
}
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const titleMonthKey = new Function(
  `${grab('editDistance_')}\n${grab('monthIndex_')}\n${grab('titleMonthKey_')}\nreturn titleMonthKey_`,
)() as (name: string, now?: Date) => number

const NOV_2026 = new Date(2026, 10, 27)
const key = (y: number, m: number) => y * 12 + m

describe('titleMonthKey_ — which loose sheet is the current plan', () => {
  it('reads the usual cycle titles', () => {
    expect(titleMonthKey('Noviembre 2026', NOV_2026)).toBe(key(2026, 10))
    expect(titleMonthKey('Rutina Julio 2026', NOV_2026)).toBe(key(2026, 6))
    expect(titleMonthKey('Agosto 2026 (v2)', NOV_2026)).toBe(key(2026, 7))
    expect(titleMonthKey('Setiembre 2026', NOV_2026)).toBe(key(2026, 8))
  })

  it('a yearless month is never read as ~10 months in the future', () => {
    // real case, Agustín Aguirre: "Febrero" (Feb 2026) beat "Abril 2026" in November
    expect(titleMonthKey('Febrero', NOV_2026)).toBe(key(2026, 1))
    expect(titleMonthKey('Febrero', NOV_2026)).toBeLessThan(titleMonthKey('Abril 2026', NOV_2026))
    // next month's plan written in late November
    expect(titleMonthKey('DICIEMBRE', NOV_2026)).toBe(key(2026, 11))
    // a December leftover in January is last December
    expect(titleMonthKey('Diciembre', new Date(2027, 0, 10))).toBe(key(2026, 11))
  })

  it('tolerates the misspellings coaches actually typed', () => {
    for (const t of ['Novimebre 2026', 'Noviemre 2026', 'Novimbre 2026', 'DIciembre 2025'])
      expect(titleMonthKey(t, NOV_2026)).toBeGreaterThan(0)
    expect(titleMonthKey('Novimebre 2026', NOV_2026)).toBeGreaterThan(titleMonthKey('Octubre 2026', NOV_2026))
  })

  it('reads Drive copies and frequency tags', () => {
    expect(titleMonthKey('Copia de Junio 2026', NOV_2026)).toBe(key(2026, 5))
    expect(titleMonthKey('Diciembre X4 2025', NOV_2026)).toBe(key(2025, 11))
    expect(titleMonthKey('Enero 2024 X4', NOV_2026)).toBe(key(2024, 0))
    expect(titleMonthKey('Octubre 🇪🇸 2024', NOV_2026)).toBe(key(2024, 9))
  })

  it('anything that is not a cycle name scores -1', () => {
    for (const t of ['Evaluación inicial Julio 2026', 'Test de fuerza junio 2026', 'Fernanda',
      'Charo suarez', 'Enero Vacaciones', 'Semana del 5/10', 'Martes 1/09/26', '11-8-2026'])
      expect(titleMonthKey(t, NOV_2026)).toBe(-1)
  })
})
