import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Until a holiday is decided (or with a backend that doesn't know getFeriado yet) the
// sign-up must be invisible, and cheap: no days, no error, no stale cache.
const fetchFeriado = vi.fn()
const postFeriado = vi.fn()
vi.mock('../src/lib/api', () => ({ isDemo: () => false, fetchFeriado: (t: string) => fetchFeriado(t), postFeriado: (...a: unknown[]) => postFeriado(...a) }))
vi.mock('../src/lib/store', () => ({ getToken: () => 'tok' }))

describe('feriado — nothing decided', () => {
  const caja = new Map<string, string>()
  beforeEach(() => {
    vi.resetModules(); fetchFeriado.mockReset(); caja.clear()
    vi.doMock('../src/lib/feriadoSwitch', () => ({ INSCRIPCION_EN_APP: true }))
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

describe('feriado — turned off in the app', () => {
  const leer = vi.fn((_k: string) => JSON.stringify({ ahora: 1, dias: [abierto] }))
  const abierto = { evento: { fecha: '2027-02-08', cupo: 8, turnos: [] }, mio: null }
  beforeEach(() => {
    vi.resetModules(); vi.doUnmock('../src/lib/feriadoSwitch'); fetchFeriado.mockReset(); postFeriado.mockReset(); leer.mockClear()
    vi.stubGlobal('localStorage', { getItem: leer, setItem: vi.fn() })
    fetchFeriado.mockResolvedValue({ ahora: Date.now(), dias: [abierto] })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('ships off', async () => {
    expect((await import('../src/lib/feriadoSwitch')).INSCRIPCION_EN_APP).toBe(false)
  })
  it('a day opened in the Panel, or remembered by the phone, never reaches a member', async () => {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { refreshFeriado, useFeriado } = await import('../src/lib/useFeriado')
    await refreshFeriado()
    expect(fetchFeriado).not.toHaveBeenCalled()
    renderToStaticMarkup(createElement(() => { useFeriado(); return null }))
    expect(leer).not.toHaveBeenCalled() // the day this phone remembers is ignored too
  })
  it('refuses to sign anyone up', async () => {
    const { inscribirme } = await import('../src/lib/useFeriado')
    await expect(inscribirme('2027-02-08', '08:00', true)).rejects.toThrow()
    expect(postFeriado).not.toHaveBeenCalled()
  })
})
