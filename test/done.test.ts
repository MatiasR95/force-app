import { describe, it, expect, beforeEach } from 'vitest'
import { prescriptionText, readPrescription, parseForceNote, doneNotesByRow, recordDone, doneFor, changedNumbers } from '../src/lib/done'
import { parseRoutine } from '../src/lib/parser'

const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v) },
  removeItem: (k: string) => { store.delete(k) },
  clear: () => store.clear(), key: () => null, length: 0,
} as Storage

const NOTE = `Ojo con la espalda (coach)

FORCE · lo que hizo Juan Pérez

Sem 3 · 8/12/26
Plan: 10 × 3 · 25 kg/lado
Hizo: 10 × 3 · 27,5 kg/lado
Series: 1ª 25×10 · 2ª 27,5×10
Comentario: Me sentí fuerte

Sem 2 · 1/12/26
Plan: 10 × 3 · 25 kg/lado
Hizo: 8 × 3 · 25 kg/lado`

describe('"lo que hiciste" text format', () => {
  it('writes reps × series · kg the same way the note reads it', () => {
    expect(prescriptionText({ reps: 10, sets: 3, kg: 27.5, perSide: true })).toBe('10 × 3 · 27,5 kg/lado')
    expect(prescriptionText({ reps: 8, sets: 4, kg: null })).toBe('8 × 4')
    expect(prescriptionText({ raw: '4X1+3X3', kg: 110 })).toBe('4X1+3X3 · 110 kg')
    expect(readPrescription('10 × 3 · 27,5 kg/lado')).toEqual({ reps: 10, sets: 3, kg: 27.5 })
    expect(readPrescription('4X1+3X3 · 110 kg')).toEqual({ reps: null, sets: null, kg: 110 })
  })
  it('parses the FORCE block of a note, ignoring the coach text above it', () => {
    const e = parseForceNote(NOTE)
    expect(e).toHaveLength(2)
    expect(e[0]).toEqual({
      week: 3, date: '2026-12-08', plan: '10 × 3 · 25 kg/lado', did: '10 × 3 · 27,5 kg/lado',
      series: '1ª 25×10 · 2ª 27,5×10', comment: 'Me sentí fuerte',
    })
    expect(e[1].did).toBe('8 × 3 · 25 kg/lado')
    expect(parseForceNote('una nota cualquiera del coach')).toEqual([])
  })
  it('the parser hangs the notes on the exercise of that row', () => {
    const rows = [
      ['DÍA 1', '', '', '', '', 'Semana 2', 'Semana 3'],
      ['', 'EJERCICIO', 'REPS', 'SERIES', 'OBSERVACIONES'],
      ['THE BIG ONE', '', '', '', ''],
      ['', 'Sentadilla', '10', '3', '25kg x lado', '', '10X3 27,5kg x lado'],
    ]
    const r = parseRoutine(rows, 'T', [[3, 1, NOTE]])
    const sq = r.days[0].blocks.flatMap((b) => b.exercises)[0]
    expect(sq.done?.[3]?.did).toBe('10 × 3 · 27,5 kg/lado')
    expect(sq.weekCols).toEqual({ 2: 5, 3: 6 })
    expect(sq.nameCol).toBeUndefined() // default B
  })
})

describe('local log', () => {
  beforeEach(() => store.clear())
  it('keeps the FIRST plan of a week (the coach\u2019s), updates what was done', () => {
    recordDone('x', { week: 2, date: '2026-12-01', plan: '10 × 3 · 25 kg', did: '10 × 3 · 27,5 kg' })
    recordDone('x', { week: 2, date: '2026-12-01', plan: '10 × 3 · 27,5 kg', did: '10 × 3 · 30 kg' })
    const e = doneFor({ id: 'x' }, 2)!
    expect(e.plan).toBe('10 × 3 · 25 kg')
    expect(e.did).toBe('10 × 3 · 30 kg')
    expect(changedNumbers(e)).toBe(true)
  })
  it('a comment alone never wipes the numbers, and the sheet plan wins', () => {
    recordDone('y', { week: 1, date: '2026-12-01', plan: 'local', did: '8 × 3' })
    recordDone('y', { week: 1, date: '2026-12-01', comment: 'molestó el hombro' })
    const e = doneFor({ id: 'y', done: { 1: { week: 1, date: '2026-11-30', plan: 'sheet' } } }, 1)!
    expect(e).toMatchObject({ plan: 'sheet', did: '8 × 3', comment: 'molestó el hombro' })
  })
  it('groups several notes of one row by week', () => {
    const m = doneNotesByRow([[3, 1, NOTE], [3, 4, 'FORCE · lo que hizo J\n\nSem 4 · 15/12/26\nComentario: ok']])
    expect(Object.keys(m.get(3)!)).toEqual(['2', '3', '4'])
  })
})
