import { describe, it, expect, beforeEach } from 'vitest'
import { addMyRecord, getMyRecords, getOutbox, getReserva, sendable, retractRecord, retractSet, logSet, getSetLog, newId } from '../src/lib/store'
import type { RecordEntry } from '../src/lib/records'

const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v) },
  removeItem: (k: string) => { store.delete(k) },
  clear: () => store.clear(), key: () => null, length: 0,
} as Storage

const rec = (id: string): RecordEntry =>
  ({ id, client: 'Vos', gender: 'M', lift: 'press-banca', kg: 80, reps: 3, ts: new Date().toISOString() })

describe('ids', () => {
  it('two records landing in the same tick never share an id', () => {
    const ids = Array.from({ length: 500 }, () => newId('r-'))
    expect(new Set(ids).size).toBe(500)
    expect(ids[0].startsWith('r-')).toBe(true)
  })
})

describe('undo window', () => {
  beforeEach(() => store.clear())

  it('a held record waits in the outbox and is not sendable until the window closes', () => {
    addMyRecord(rec('a'), false, 7000)
    expect(getOutbox()).toHaveLength(1)
    expect(sendable()).toHaveLength(0)
    expect(sendable(Date.now() + 7001)).toHaveLength(1)
  })

  it('everything else goes out right away, held record or not', () => {
    addMyRecord(rec('a'), false, 7000)
    logSet({ exerciseId: 'd1-1-x1', dayId: 'd1', done: true })
    expect(sendable().map((i) => i.kind)).toEqual(['set'])
  })

  it('undoing inside the window takes the record back everywhere', () => {
    addMyRecord(rec('a'), false, 7000)
    addMyRecord(rec('b'), false, 7000)
    expect(retractRecord('a')).toBe(true)
    expect(getMyRecords().map((e) => e.id)).toEqual(['b'])
    expect(getOutbox().map((i) => (i.payload as RecordEntry).id)).toEqual(['b'])
  })

  it('once the window closed the mark stands: it may already be on the gym board', () => {
    addMyRecord(rec('a'), false, 7000)
    expect(retractRecord('a', Date.now() + 7001)).toBe(false)
    expect(getMyRecords()).toHaveLength(1)
    addMyRecord(rec('b')) // sent with no window (the sweep before the finish screen)
    expect(retractRecord('b')).toBe(false)
  })

  it('a record in reserva never left the phone, so it can always be taken back', () => {
    addMyRecord(rec('a'), true, 7000)
    expect(getOutbox()).toHaveLength(0)
    expect(retractRecord('a', Date.now() + 60_000)).toBe(true)
    expect(getReserva()).toEqual([])
    expect(getMyRecords()).toEqual([])
  })

  it('reopening a lift drops its pending row, and only its own', () => {
    logSet({ exerciseId: 'x1', dayId: 'd1', done: true })
    logSet({ exerciseId: 'x2', dayId: 'd1', done: true })
    retractSet('x1')
    expect(getSetLog('x1')).toBeUndefined()
    expect(getOutbox().map((i) => (i.payload as { exerciseId: string }).exerciseId)).toEqual(['x2'])
  })
})
