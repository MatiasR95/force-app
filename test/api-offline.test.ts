import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ENERO_2026 } from '../src/data/fixtureEnero2026'

// The phone side of a bad connection: what paints, what waits, what is never sent twice.
const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v) },
  removeItem: (k: string) => { store.delete(k) },
  clear: () => store.clear(), key: () => null, length: 0,
} as Storage
vi.stubEnv('VITE_FORCE_API', 'https://script.google.com/macros/s/test/exec')

const boot = async () => {
  vi.resetModules()
  return { api: await import('../src/lib/api'), st: await import('../src/lib/store') }
}
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response
const sheet = (planId = 'p1', title = 'Rutina Enero') => ({ title, values: ENERO_2026, planId, nombre: 'Agu' })
type Call = { action: string; method: string; body?: Record<string, unknown> }
let calls: Call[] = []
/** answers by action; anything not listed fails like no signal */
const server = (answers: Record<string, unknown>) => {
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined
    const action = String(body?.action ?? new URL(url).searchParams.get('action'))
    calls.push({ action, method: init?.method ?? 'GET', body })
    if (!(action in answers)) throw new TypeError('Failed to fetch')
    return ok(answers[action])
  }))
}
const sent = (action: string) => calls.filter((c) => c.action === action)

beforeEach(() => store.clear())
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('the routine saved on this phone', () => {
  it('paints on the next launch with no network, for the same link only', async () => {
    server({ getRoutine: sheet() })
    let { api } = await boot()
    api.adoptRoutine(await api.fetchRoutine('tok'))
    server({})
    ;({ api } = await boot())
    const c = api.cachedRoutine('tok')
    expect(c?.routine.days.length).toBeGreaterThan(0)
    expect(c?.routine.title).toBe('Rutina Enero')
    expect(api.cachedRoutine('otro')).toBeNull()
    await expect(api.fetchRoutine('tok')).rejects.toThrow()
    expect(api.cachedRoutine('tok')).not.toBeNull() // a failed read doesn't touch it
  })

  it('a refused link drops it; any other server error does not', async () => {
    server({ getRoutine: sheet() })
    const { api } = await boot()
    api.adoptRoutine(await api.fetchRoutine('tok'))
    server({ getRoutine: { error: 'Error: Service invoked too many times' } })
    await expect(api.fetchRoutine('tok')).rejects.not.toBeInstanceOf(api.AccessError)
    expect(api.cachedRoutine('tok')).not.toBeNull()
    server({ getRoutine: { error: 'Error: token no reconocido' } })
    await expect(api.fetchRoutine('tok')).rejects.toBeInstanceOf(api.AccessError)
    expect(api.cachedRoutine('tok')).toBeNull()
  })

  it('a new plan only stamps cell edits once it is the one on screen', async () => {
    server({ getRoutine: sheet('p1') })
    const { api } = await boot()
    api.adoptRoutine(await api.fetchRoutine('tok'))
    server({ getRoutine: sheet('p2', 'Rutina Febrero') })
    const next = await api.fetchRoutine('tok') // lands mid-session: App holds it back
    expect(JSON.parse(store.get('force.planKey')!)).toBe('p1')
    expect(api.cachedRoutine('tok')?.routine.title).toBe('Rutina Enero')
    api.adoptRoutine(next)
    expect(JSON.parse(store.get('force.planKey')!)).toBe('p2')
    expect(api.cachedRoutine('tok')?.routine.title).toBe('Rutina Febrero')
  })

  it('the same sheet read twice is the same object: nothing re-renders', async () => {
    server({ getRoutine: sheet() })
    const { api } = await boot()
    expect(await api.fetchRoutine('tok')).toBe(await api.fetchRoutine('tok'))
  })
})

describe('outbox', () => {
  it('a POST that never answers ends, and the next flush can run', async () => {
    vi.useFakeTimers()
    const { api, st } = await boot()
    st.logSet({ exerciseId: 'x1', dayId: 'd1', done: true })
    vi.stubGlobal('fetch', vi.fn((_u: string, init?: RequestInit) => new Promise((_r, rej) => {
      init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))
    })))
    const stuck = api.syncOutbox('tok').then(() => 'ok', (e: Error) => e.message)
    await vi.advanceTimersByTimeAsync(46_000)
    expect(await stuck).toMatch(/sin respuesta/)
    expect(st.getOutbox()).toHaveLength(1)
    server({ logInput: { ok: true } })
    await api.syncOutbox('tok')
    expect(st.getOutbox()).toHaveLength(0)
  })

  it('a record inside its undo window stays home, then goes once', async () => {
    vi.useFakeTimers()
    const { api, st } = await boot()
    server({ postRecord: { ok: true } })
    st.addMyRecord({ id: 'r1', client: 'Agu', gender: 'M', lift: 'press-banca', kg: 80, reps: 3, ts: new Date().toISOString() }, false, 7000)
    await api.syncOutbox('tok')
    expect(sent('postRecord')).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(7_100)
    await api.syncOutbox('tok'); await api.syncOutbox('tok')
    expect(sent('postRecord')).toHaveLength(1)
    expect(st.getOutbox()).toHaveLength(0)
  })
})

describe('reads that Inicio repeats', () => {
  it('news: a failed read is not "there are none"', async () => {
    const { api } = await boot()
    server({})
    expect(await api.fetchNews('tok')).toBeNull()
    server({ getNews: [] })
    expect(await api.fetchNews('tok')).toEqual([])
  })

  it('birthdays: one read per half hour, our own date only when it changed', async () => {
    const { api } = await boot()
    server({ getBirthdays: [{ client: 'Agu', mmdd: '03-10' }], postBirthday: { ok: true } })
    const me = { client: 'Agu', mmdd: '03-10' }
    await api.fetchBirthdays('tok', me)
    await new Promise((r) => setTimeout(r, 5))
    await api.fetchBirthdays('tok', me)
    expect(sent('getBirthdays')).toHaveLength(1)
    expect(sent('postBirthday')).toHaveLength(1)
    await api.fetchBirthdays('tok', { client: 'Agu', mmdd: '04-10' })
    expect(sent('postBirthday').at(-1)?.body?.mmdd).toBe('04-10')
  })

  it('streak: the same number travels once a day', async () => {
    const { api } = await boot()
    server({ getStreaks: [], postStreak: { ok: true } })
    const mine = { client: 'Agu', weeks: 4, max: 6 }
    await api.syncStreak('tok', mine)
    await new Promise((r) => setTimeout(r, 5))
    await api.syncStreak('tok', mine)
    expect(sent('postStreak')).toHaveLength(1)
    await api.syncStreak('tok', { ...mine, weeks: 5 })
    expect(sent('postStreak')).toHaveLength(2)
  })
})
