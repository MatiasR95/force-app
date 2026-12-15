import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Until a holiday is decided (or with a backend that doesn't know getFeriado yet) the
// sign-up must be invisible, and cheap: no days, no error, no stale cache.
const fetchFeriado = vi.fn()
vi.mock('../src/lib/api', () => ({ isDemo: () => false, fetchFeriado: (t: string) => fetchFeriado(t), postFeriado: vi.fn() }))
vi.mock('../src/lib/store', () => ({ getToken: () => 'tok' }))

describe('feriado — switched off', () => {
  const caja = new Map<string, string>()
  beforeEach(() => {
    vi.resetModules(); fetchFeriado.mockReset(); caja.clear()
    vi.stubGlobal('localStorage', { getItem: (k: string) => caja.get(k) ?? null, setItem: (k: string, v: string) => caja.set(k, v) })
  })
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ['an old backend', () => Promise.resolve({ error: 'unknown action: getFeriado' })],
    ['no connection', () => Promise.reject(new Error('offline'))],
  ])('%s: nothing is stored and nothing throws', async (_n, answer) => {
    fetchFeriado.mockImplementation(answer)
    const { refreshFeriado } = await import('../src/lib/useFeriado')
    await expect(refreshFeriado()).resolves.toBeUndefined()
    expect(caja.size).toBe(0)
  })
  it('a holiday taken back in the Panel clears what the phone remembered', async () => {
    caja.set('force.cache.feriado', JSON.stringify({ ahora: 1, dias: [{ evento: { fecha: '2027-02-08' }, mio: null }] }))
    fetchFeriado.mockResolvedValue({ ahora: Date.now(), dias: [] })
    const { refreshFeriado } = await import('../src/lib/useFeriado')
    await refreshFeriado()
    expect(JSON.parse(caja.get('force.cache.feriado')!).dias).toEqual([])
  })
})
