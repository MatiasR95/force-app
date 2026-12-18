import { describe, it, expect } from 'vitest'
import { adjustedTarget, withExtra, withCut, withSkip, withSwap, hasAdjustments, entryKind, SKIP_TEXT, SWAP_PREFIX, type SessionAdjust } from './adjust'

describe('adjust — series count', () => {
  it('adds and removes series around the plan', () => {
    let a: SessionAdjust = {}
    a = withExtra(a, 'k', 1, 4)
    expect(adjustedTarget(4, a, 'k')).toBe(5)
    a = withExtra(a, 'k', -1, 4)
    expect(adjustedTarget(4, a, 'k')).toBe(4)
    expect(a.extra).toEqual({}) // back at the plan leaves no trace
  })
  it('never goes below one series', () => {
    const a = withExtra({}, 'k', -10, 3)
    expect(adjustedTarget(3, a, 'k')).toBe(1)
  })
  it('cut closes at the done count and keeps the reason', () => {
    const a = withCut({}, 'k', 2, 4, 'tiempo')
    expect(adjustedTarget(4, a, 'k')).toBe(2)
    expect(a.cut).toEqual({ k: 'tiempo' })
  })
  it('cut after added series works from the adjusted count', () => {
    let a = withExtra({}, 'k', 2, 3) // 5
    a = withCut(a, 'k', 4, 3)
    expect(adjustedTarget(3, a, 'k')).toBe(4)
    expect(a.cut).toBeUndefined() // 4 ≥ plan: not a cut
  })
  it('adding back to the plan clears a stale cut reason', () => {
    let a = withCut({}, 'k', 2, 3, 'costo')
    a = withExtra(a, 'k', 1, 3)
    expect(a.cut).toEqual({})
  })
})

describe('adjust — skip / swap', () => {
  it('skip and unskip', () => {
    let a = withSkip({}, 'k', 'maquina')
    expect(a.skipped).toEqual({ k: 'maquina' })
    expect(hasAdjustments(a)).toBe(true)
    a = withSkip(a, 'k', null)
    expect(hasAdjustments(a)).toBe(false)
  })
  it('swap and undo', () => {
    let a = withSwap({}, 'ex1', { name: 'Remo con Mancuerna', reason: 'maquina' })
    expect(a.swaps?.ex1?.name).toBe('Remo con Mancuerna')
    a = withSwap(a, 'ex1', null)
    expect(hasAdjustments(a)).toBe(false)
  })
  it('reads the kind back from the coach note', () => {
    expect(entryKind(SKIP_TEXT)).toBe('skip')
    expect(entryKind(`${SWAP_PREFIX}Prensa de Piernas`)).toBe('swap')
    expect(entryKind('10 × 3 · 20 kg')).toBeNull()
    expect(entryKind(undefined)).toBeNull()
  })
})
