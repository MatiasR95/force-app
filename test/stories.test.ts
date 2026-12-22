import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { addStory, storiesThisMonth, storyToday, STORY_GOAL } from '../src/lib/stories'

const mem = new Map<string, string>()
beforeEach(() => { mem.clear(); vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) } }) })
afterEach(() => vi.unstubAllGlobals())

describe('historias del mes', () => {
  it('one stamp per day, five for the prize, and each month starts empty', () => {
    expect(STORY_GOAL).toBe(5)
    expect(addStory('2026-12-20')).toBe(1)
    expect(addStory('2026-12-20')).toBe(1)
    expect(addStory('2026-12-22')).toBe(2)
    expect(storyToday('2026-12-22')).toBe(true)
    expect(storiesThisMonth('2027-01-02')).toBe(0)
  })
  it('survives garbage in storage', () => {
    mem.set('force.stories', '{oops')
    expect(storiesThisMonth('2026-12-22')).toBe(0)
    expect(addStory('2026-12-22')).toBe(1)
  })
})
