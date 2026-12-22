import React from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import { RotateGuard } from './components/RotateGuard'
import { ErrorBoundary } from './components/ErrorBoundary'
import { applyUiPrefs, readUiPrefs, subscribeUiPrefs } from './lib/uiPrefs'
import { UiPrefsProvider } from './lib/UiPrefsContext'
import './styles/index.css'

// Keep the installed PWA current. iOS keeps a home-screen PWA suspended on its OLD
// service worker for a long time, so a deployed fix (e.g. the bottom-nav layout) may
// never reach the phone — the member keeps seeing a stale build. We take explicit
// control and re-check for a new build every time the app regains focus (plus an
// hourly poll while open); the autoUpdate service worker then swaps in the new
// assets and reloads on its own, no reinstall needed.
registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, r) {
    if (!r) return
    const check = () => { if (document.visibilityState === 'visible') r.update() }
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    window.setInterval(check, 60 * 60 * 1000)
  },
})

// iOS standalone PWAs boot with a STALE layout viewport: the document lays out short
// (documentElement.clientHeight lags the real height) so the app paints ~top-inset px
// short and the bottom nav floats high — until a geometry change (a device rotation)
// forces WebKit to re-measure. Worse: on some cold starts even `window.innerHeight`
// stays stale past our early retries, so pinning to it alone can STILL leave the nav
// floating. The ground truth that can never be stale is the PHYSICAL SCREEN: in
// standalone (black-translucent, full-bleed) the app must occupy the entire screen,
// so we clamp `--app-vh` to `screen.height` (portrait; `screen.width` in landscape —
// iOS reports screen.* orientation-independent). In-browser we keep innerHeight (the
// screen would overshoot past Safari's chrome there).
//
// ANDROID MUST NOT GET THAT CLAMP. Chrome's installed PWA is NOT full-bleed: the system
// status bar and the navigation/gesture bar are real chrome that `screen.height` still
// counts but `innerHeight` (correctly) excludes. Clamping there made the shell taller
// than the visible viewport, so the bottom nav — the last flex child of the shell —
// was pushed off-screen behind the system nav bar: members saw no Inicio/Hoy/Récords
// icons at all in the installed app while the browser (no standalone, no clamp) was
// fine. The screen clamp and the viewport re-parse are both WebKit workarounds, so
// they now only run on iOS; everywhere else innerHeight is the truth.
const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  (navigator as unknown as { standalone?: boolean }).standalone === true

// iPadOS 13+ reports itself as "Macintosh"; touch points disambiguate it from a Mac.
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

function targetHeight(): number {
  let h = window.innerHeight
  if (isIOS && isStandalone()) {
    const portrait = !window.matchMedia || window.matchMedia('(orientation: portrait)').matches
    const full = portrait ? Math.max(screen.height, screen.width) : Math.min(screen.height, screen.width)
    if (full > h) h = full
  }
  return h
}

function syncAppHeight() {
  const h = targetHeight()
  if (h > 0) document.documentElement.style.setProperty('--app-vh', h + 'px')
  // Installed? Then `--safe-top` gets a floor (index.css): Android's installed PWA
  // paints under the system status bar but reports a zero top inset,
  // which put close buttons under the clock. Re-evaluated on every geometry sync
  // because display-mode can change (installed app opened, then sent to a tab).
  document.documentElement.dataset.standalone = isStandalone() ? '1' : '0'
}
// Force iOS to recompute the standalone viewport geometry — the same thing a device
// rotation does, which is what "unsticks" the stale short viewport under a
// black-translucent status bar. Briefly flip viewport-fit cover→contain→cover so WebKit
// re-parses the meta and re-measures, then re-pin the height.
function nudgeViewport() {
  if (!isIOS) return // WebKit-only bug; on Android the re-parse just churns layout
  const vp = document.querySelector('meta[name="viewport"]')
  if (!vp) return
  const base = vp.getAttribute('content') || ''
  if (!base.includes('viewport-fit=cover')) return
  vp.setAttribute('content', base.replace('viewport-fit=cover', 'viewport-fit=contain'))
  requestAnimationFrame(() => {
    vp.setAttribute('content', base)
    requestAnimationFrame(syncAppHeight)
  })
}
syncAppHeight()
;[0, 50, 150, 300, 600, 1000].forEach((ms) => window.setTimeout(syncAppHeight, ms))
requestAnimationFrame(syncAppHeight)
// run the geometry nudge a couple of times on launch so a stale cold-start viewport
// settles to the full screen without the user having to rotate the phone
window.setTimeout(nudgeViewport, 120)
window.setTimeout(nudgeViewport, 500)
window.addEventListener('resize', syncAppHeight)
window.addEventListener('orientationchange', syncAppHeight)
window.visualViewport?.addEventListener('resize', syncAppHeight)
window.addEventListener('pageshow', () => { syncAppHeight(); nudgeViewport() })
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { syncAppHeight(); nudgeViewport() }
})
// Watchdog: for the first ~8s of a standalone launch, keep re-checking. If the layout
// viewport is still short of the pinned height (the stale-boot signature), fire the
// rotation-mimicking nudge again. Covers cold starts where the stale window outlives
// the fixed retry schedule above.
if (isIOS && isStandalone()) {
  let ticks = 0
  const watchdog = window.setInterval(() => {
    syncAppHeight()
    if (document.documentElement.clientHeight < targetHeight() - 1) nudgeViewport()
    if (++ticks >= 16) window.clearInterval(watchdog)
  }, 500)
}

// Appearance prefs BEFORE the first paint: a member on 1.45 / light must never see
// a frame at the default size or in the wrong theme. `--app-vh` above is in px and
// is independent of the font scale — but taller chrome changes the usable viewport,
// so re-run the geometry sync (and the iOS nudge) whenever the scale changes.
applyUiPrefs(readUiPrefs())
let lastScale = readUiPrefs().fontScale
subscribeUiPrefs((p) => {
  if (p.fontScale === lastScale) return
  lastScale = p.fontScale
  syncAppHeight()
  window.setTimeout(nudgeViewport, 60)
})

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <UiPrefsProvider>
        <App />
      </UiPrefsProvider>
    </ErrorBoundary>
    <RotateGuard />
  </React.StrictMode>,
)
