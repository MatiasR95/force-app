import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Counts the locks the "OS" is holding: the screen can only sleep at zero.
let held = 0
let requests = 0
let fire: (type: string) => void

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  held = 0; requests = 0
  const on = new Map<string, Set<() => void>>()
  fire = (type) => on.get(type)?.forEach((f) => f())
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    addEventListener: (t: string, f: () => void) => { on.set(t, (on.get(t) ?? new Set()).add(f)) },
    removeEventListener: (t: string, f: () => void) => { on.get(t)?.delete(f) },
  })
  vi.stubGlobal('navigator', {
    wakeLock: {
      request: async () => {
        requests++
        await new Promise((r) => setTimeout(r, 20))
        held++
        let released = false
        return { release: async () => { if (!released) { released = true; held-- } } }
      },
    },
  })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const tap = () => { fire('pointerdown'); fire('touchstart') }

describe('screenAwake', () => {
  it('a tap that fires two events never holds more than one lock', async () => {
    const { keepAwake, stopAwake } = await import('./screenAwake')
    keepAwake(30); tap()
    await vi.advanceTimersByTimeAsync(100)
    expect(requests).toBe(1)
    expect(held).toBe(1)
    stopAwake()
    expect(held).toBe(0)
  })

  it('lets the screen sleep once idle, wakes on touch, and sleeps again', async () => {
    const { keepAwake, stopAwake } = await import('./screenAwake')
    keepAwake(30)
    await vi.advanceTimersByTimeAsync(40_000)
    expect(held).toBe(0)
    tap()
    await vi.advanceTimersByTimeAsync(100)
    expect(held).toBe(1)
    await vi.advanceTimersByTimeAsync(40_000)
    expect(held).toBe(0)
    stopAwake()
  })

  it('leaving Entrenar while a request is in flight leaves nothing held', async () => {
    const { keepAwake, stopAwake } = await import('./screenAwake')
    keepAwake(30); stopAwake()
    await vi.advanceTimersByTimeAsync(100)
    expect(held).toBe(0)
  })
})
