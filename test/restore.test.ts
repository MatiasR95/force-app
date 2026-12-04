import { describe, it, expect, beforeEach, vi } from 'vitest'

// New-phone restore. Real case (Dec 2026): a member changed phones, opened the same
// link and found rachas, medals and her records blank — all of it lives in device
// storage, while every session was already in her Seguimiento log and every mark
// on the gym board.

class MemStorage {
  private m = new Map<string, string>()
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null }
  setItem(k: string, v: string) { this.m.set(k, String(v)) }
  removeItem(k: string) { this.m.delete(k) }
  clear() { this.m.clear() }
}
const mem = new MemStorage()
vi.stubGlobal('localStorage', mem)
vi.stubEnv('VITE_FORCE_API', 'https://script.google.com/macros/s/test/exec')

const store = await import('../src/lib/store')
const { parseMyLog, restoreFromServer, shouldAutoRestore } = await import('../src/lib/restore')
type Row = import('../src/lib/api').MyLogRow

beforeEach(() => { mem.clear() })

// fixed UTC-3 (La Plata) so the test doesn't depend on the CI machine's zone
const arDay = (ts: string) => {
  const ms = Date.parse(ts)
  return Number.isNaN(ms) ? '' : new Date(ms - 3 * 3_600_000).toISOString().slice(0, 10)
}

describe('parseMyLog', () => {
  it('reads the date from nota on old rows and from the timestamp on new ones', () => {
    const rows: Row[] = [
      ['2026-07-27T23:56:47.755Z', 'checkin', '', '', '2026-07-27'],
      ['2026-07-27T23:57:34.504Z', 'session', 'd3-3', 7, '2026-07-27'],
      // 23:21 in La Plata is already the 11th in UTC — must stay the 10th
      ['2026-09-11T02:21:04.995Z', 'session', 'd3-3', 9, 'Llegó: normal.'],
    ]
    const { checkins, sessions } = parseMyLog(rows, arDay)
    expect(checkins).toEqual(['2026-07-27', '2026-09-10'])
    expect(sessions).toEqual([
      { date: '2026-07-27', dayId: 'd3-3', rpe: 7 },
      { date: '2026-09-10', dayId: 'd3-3', rpe: 9, note: 'Llegó: normal.' },
    ])
  })

  it('a session saved twice the same day keeps one entry (the last)', () => {
    const rows: Row[] = [
      ['2026-09-08T22:00:00Z', 'session', 'd2-2', 8, '2026-09-08'],
      ['2026-09-08T22:05:00Z', 'session', 'd2-2', 9, '2026-09-08'],
    ]
    expect(parseMyLog(rows, arDay).sessions).toEqual([{ date: '2026-09-08', dayId: 'd2-2', rpe: 9 }])
  })

  it('skips rows without a usable date or day', () => {
    const rows: Row[] = [
      ['basura', 'session', 'd1-1', '', 'nota'],
      ['2026-09-08T22:00:00Z', 'session', '', 8, '2026-09-08'],
    ]
    const out = parseMyLog(rows, arDay)
    expect(out.sessions).toEqual([])
    expect(out.checkins).toEqual([]) // a malformed session row proves nothing
  })
})

describe('importHistory', () => {
  it('merges without enqueueing anything (no duplicate rows for the coach)', () => {
    store.importHistory({
      checkins: ['2026-11-01'], sessions: [{ date: '2026-11-01', dayId: 'd1-1' }],
      records: [], gender: 'F', maxStreak: 12,
    })
    expect(store.getOutbox()).toEqual([])
    expect(store.getGender()).toBe('F')
    expect(store.getMaxStreak()).toBe(12)
  })

  it('keeps what the phone already has and never overrides its gender', () => {
    store.setGender('M')
    store.logSession({ date: '2026-12-04', dayId: 'd1-1', rpe: 8, week: 2, durationMin: 60 })
    const n = store.importHistory({
      checkins: [], gender: 'F', maxStreak: 0, records: [],
      sessions: [{ date: '2026-12-04', dayId: 'd1-1', rpe: 5 }, { date: '2026-12-01', dayId: 'd3-3' }],
    })
    expect(n.sessions).toBe(1)
    expect(store.getSession('2026-12-04', 'd1-1')?.durationMin).toBe(60) // local, richer, wins
    expect(store.getGender()).toBe('M')
  })

  it('earlier cycles fall behind the cycle baseline', () => {
    store.importHistory({
      checkins: [], records: [], gender: null, maxStreak: 0, planStart: '2026-11-07',
      sessions: [
        { date: '2026-12-01', dayId: 'd1-1' },
        { date: '2026-10-20', dayId: 'd1-1' },
        { date: '2026-11-03', dayId: 'd2-2' },
      ],
    })
    expect(store.getCycleBaseline()).toBe(2)
    expect(store.getSessions().slice(store.getCycleBaseline()).map((s) => s.date)).toEqual(['2026-12-01'])
  })
})

describe('restoreFromServer', () => {
  it('rebuilds sessions, the member\'s own marks, gender and best streak', async () => {
    store.setToken('tok')
    store.setClientName('Mili franco')
    globalThis.fetch = (async (url: string) => {
      const action = new URL(url).searchParams.get('action')
      const body =
        action === 'getMyLog' ? { genero: '', rows: [
          ['2026-12-03T21:44:46.029Z', 'checkin', '', '', '2026-12-03'],
          ['2026-12-03T21:44:54.718Z', 'session', 'd3-3', 8, 'Llegó: cansado.'],
        ] }
        : action === 'getRecords' ? [
          { id: 'r1', client: 'Mili franco ', gender: 'F', lift: 'peso-muerto', kg: 93, reps: 4, ts: '2026-12-03T20:35:11.017Z', wc: 'f56-65' },
          { id: 'r2', client: 'Otra persona', gender: 'F', lift: 'sentadilla', kg: 80, reps: 3, ts: '2026-12-01T20:00:00Z', wc: 'f56-65' },
        ]
        : action === 'getStreaks' ? [{ client: 'Mili franco ', weeks: 0, max: 12 }]
        : { error: 'unknown' }
      return new Response(JSON.stringify(body), { status: 200 })
    }) as unknown as typeof fetch

    expect(shouldAutoRestore()).toBe(true)
    const n = await restoreFromServer('2026-11-07')
    expect(n).toEqual({ checkins: 1, sessions: 1, records: 1 })
    expect(store.getMyRecords().map((e) => e.id)).toEqual(['r1'])
    expect(store.getGender()).toBe('F') // from her own marks (staff column empty)
    expect(store.getMaxStreak()).toBe(12)
    expect(store.getSessions()[0].note).toBe('Llegó: cansado.')
    expect(store.getOutbox()).toEqual([])
    expect(store.getSeenMedals().length).toBeGreaterThan(0) // no replay of old unlock cards
    expect(shouldAutoRestore()).toBe(false) // once per device
  })

  it('a backend without getMyLog fails loudly (retried later, nothing half-written)', async () => {
    store.setToken('tok')
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: 'unknown action: getMyLog' }))) as unknown as typeof fetch
    await expect(restoreFromServer(null)).rejects.toThrow()
    expect(store.getSessions()).toEqual([])
    expect(shouldAutoRestore()).toBe(true)
  })
})
