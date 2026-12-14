import { describe, it, expect, beforeEach } from 'vitest'
import { addMyRecord, getOutbox, getReserva, liberarReserva, reconcileMyRecords, getMyRecords, clearRecordsLocal } from '../src/lib/store'
import type { RecordEntry } from '../src/lib/records'

const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v) },
  removeItem: (k: string) => { store.delete(k) },
  clear: () => store.clear(), key: () => null, length: 0,
} as Storage

const rec = (id: string, ts = '2026-12-01T10:00:00.000Z'): RecordEntry =>
  ({ id, client: 'Vos', gender: 'F', lift: 'sentadilla', kg: 100, reps: 3, ts }) as RecordEntry
const queuedRecords = () => getOutbox().filter((i) => i.kind === 'record').length

describe('records en reserva (escalera de cuota)', () => {
  beforeEach(() => store.clear())

  it('a reserved record is kept on the phone but not queued for the board', () => {
    addMyRecord(rec('a'), true)
    expect(getMyRecords().map((e) => e.id)).toEqual(['a'])
    expect(getReserva().map((e) => e.id)).toEqual(['a'])
    expect(queuedRecords()).toBe(0)
  })

  it('reconcile never drops a reserved record the board does not have yet', () => {
    addMyRecord(rec('a'), true)
    expect(reconcileMyRecords(new Set(), Date.parse('2026-12-20'))).toBe(0)
    expect(getMyRecords()).toHaveLength(1)
  })

  it('paying releases them to the outbox, once', () => {
    addMyRecord(rec('a'), true)
    addMyRecord(rec('b'), true)
    expect(liberarReserva()).toHaveLength(2)
    expect(queuedRecords()).toBe(2)
    expect(getReserva()).toEqual([])
    expect(liberarReserva()).toEqual([])
    expect(queuedRecords()).toBe(2)
  })

  it('a record the member wiped is not released', () => {
    addMyRecord(rec('a'), true)
    clearRecordsLocal()
    expect(liberarReserva()).toEqual([])
    expect(queuedRecords()).toBe(0)
  })

  it('normal records still queue right away', () => {
    addMyRecord(rec('a'))
    expect(queuedRecords()).toBe(1)
    expect(getReserva()).toEqual([])
  })
})
