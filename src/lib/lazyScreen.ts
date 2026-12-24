import { lazy, type ComponentType, type LazyExoticComponent } from 'react'

// React.lazy plus two things a phone app needs:
//  - `preload()`, so a screen can be fetched before anyone taps its tab;
//  - one second chance. Right after a deploy the page on screen can ask for a file the new
//    build no longer has: reload once and the member lands on the new version instead of
//    on the error screen.

const RELOADED = 'force.chunkReload'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LazyScreen<T extends ComponentType<any>> = LazyExoticComponent<T> & { preload: () => Promise<unknown> }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyScreen<T extends ComponentType<any>>(load: () => Promise<{ default: T }>): LazyScreen<T> {
  let hit: Promise<{ default: T }> | null = null
  const once = () => (hit ??= load().catch((e) => { hit = null; throw e }))
  const Screen = lazy(() => once().then((m) => {
    try { sessionStorage.removeItem(RELOADED) } catch { /* no-op */ }
    return m
  }, (e) => {
    let again = false
    try { again = !sessionStorage.getItem(RELOADED) && navigator.onLine !== false; if (again) sessionStorage.setItem(RELOADED, '1') } catch { /* no-op */ }
    if (!again) throw e
    location.reload()
    return new Promise<{ default: T }>(() => {}) // the page is going away
  })) as LazyScreen<T>
  Screen.preload = once
  return Screen
}
