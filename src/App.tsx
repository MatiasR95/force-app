import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Routine } from './lib/types'
import { fetchRoutine, fetchRecords, isDemo, syncOutbox, cachedRoutine, adoptRoutine, AccessError } from './lib/api'
import { refreshCuenta, refreshCuentaIfStale } from './lib/useCuenta'
import { lazyScreen } from './lib/lazyScreen'
import { SavedCopy } from './components/SavedCopy'
import { runRivalWatch } from './lib/rivalWatch'
import { shouldAutoRestore, restoreFromServer } from './lib/restore'
import { getToken, setToken, getClientName, setClientName, getSessions, localDate, getGender, setGender, getStartDay, setStartDay, setStartWeek, getSessionProgress, sessionIdleMin, getIntroSeen, setIntroSeen, extractToken, routineFingerprint, legacyFingerprint, renameRoutineId, getRoutineId, setRoutineId, resetForNewRoutine, dropStaleWeekAnchor, closeAbandonedSession, closeSessionOfOldPlan, clearSessionProgress, relDay } from './lib/store'
import type { Gender } from './lib/records'
import { memberCurrentWeek, suggestedDayIndex, parseStartDate } from './lib/week'
import { planStartRaw } from './lib/planStart'
import { currentEventTheme } from './lib/eventTheme'
import { fiestas, snowing } from './lib/fiestas'
import { NavSnow } from './components/fiestas/Adornos'
import { Snowfall } from './components/fiestas/Snowfall'
import { Home } from './screens/Home'
import { Hoy } from './screens/Hoy'
import type { PanelView } from './screens/Dashboard'
import { Intro } from './screens/Intro'
import { SumarSheet } from './components/pull/SumarSheet'
import { mergeDay } from './lib/pull'
import { usePullRev } from './lib/usePull'
import { getPullPlan } from './lib/store'
import { useFriccion } from './lib/useFriccion'
import { PuertaCuota } from './components/friccion/PuertaCuota'
import { VuelveOro } from './components/friccion/VuelveOro'
import { Sellada, paseDeHoy } from './components/friccion/Sellada'
import { getOroVisto, setOroVisto, getReserva, liberarReserva } from './lib/store'
import type { RecordEntry } from './lib/records'
import { avisoPendiente } from './lib/reglamentoStore'
import { Fireworks } from './components/Fireworks'
import { seedLiftLog } from './lib/liftLog'
import { EventDecor } from './components/EventDecor'
import { RestTimerHost } from './components/RestTimerHost'
import { InstallSheet, armInstallCapture, canPromptInstall } from './components/InstallSheet'
import { installNudgeSeen } from './lib/store'
import { ErrorBoundary } from './components/ErrorBoundary'
import { HomeSkeleton } from './components/HomeSkeleton'
import { usePullToRefresh, PullDial } from './components/PullToRefresh'
import { useUiPrefs } from './lib/UiPrefsContext'
import { House, CalendarDays, LayoutGrid, BarChart3, WalletCards, Play, Check, X as XIcon } from 'lucide-react'
import emblem from './assets/logo/emblem_gold_t.png'

// Inicio and Hoy ship in the first file; everything else is its own chunk, fetched while
// the member reads Inicio (see `warm` below), so the first screen doesn't wait for the
// video recorder, the charts and the training mode to be parsed.
const Semana = lazyScreen(() => import('./screens/Semana').then((m) => ({ default: m.Semana })))
const Dashboard = lazyScreen(() => import('./screens/Dashboard').then((m) => ({ default: m.Dashboard })))
const Cuenta = lazyScreen(() => import('./screens/Cuenta').then((m) => ({ default: m.Cuenta })))
const Entrenar = lazyScreen(() => import('./screens/Entrenar').then((m) => ({ default: m.Entrenar })))
const Feriado = lazyScreen(() => import('./screens/Feriado').then((m) => ({ default: m.Feriado })))
// not lazyScreen: a notice that can't load waits for another day, it never reloads the app
const Traba = lazy(() => import('./components/traba/Traba').then((m) => ({ default: m.Traba })))
const SimpleShell = lazyScreen(() => import('./screens/simple/SimpleShell').then((m) => ({ default: m.SimpleShell })))
// training first: it is the one a member can reach in a single tap
const warm = () => { [Entrenar, Semana, Cuenta, Dashboard].reduce((p, s) => p.then(() => s.preload()), Promise.resolve<unknown>(null)).catch(() => {}) }

type Tab = 'inicio' | 'hoy' | 'semana' | 'cuenta' | 'panel'
// visual order of the bottom-nav tabs — drives the sliding indicator position and
// the direction each screen glides in from (forward = from the right).
// Récords lives inside Panel (Progreso | Récords) since Cuenta took its slot.
const TAB_ORDER: Tab[] = ['inicio', 'hoy', 'semana', 'cuenta', 'panel']
// what the sticky glass bar says once the screen's own heading has scrolled away
const TAB_TITLE: Record<Tab, string> = {
  inicio: 'Inicio', hoy: 'Hoy', semana: 'Tu ciclo', cuenta: 'Mi cuenta', panel: 'Panel',
}

// Capture the magic-link token (?t=…) synchronously, before React renders, so the
// "need link" guard below is correct on first paint. CRITICAL for iOS: an installed
// PWA has its OWN storage (it can't read the token Safari saved), and it launches at
// the URL baked into the home-screen icon. So we KEEP ?t= in the URL while in the
// browser — that way "Agregar a inicio" bakes the token into the icon and the
// installed app launches with it. Only clean the URL once already running standalone
// (no address bar there anyway).
// The last time we actually re-fetched routine + records. Refresh triggers fire on
// EVERY phone unlock (visibilitychange) — many times per workout — and all members
// share one Apps Script quota pool of 30 simultaneous executions, so reads are
// throttled; pending writes (outbox) always flush.
let lastReadAt = 0
const READ_THROTTLE_MS = 150_000 // 2.5 min

function captureToken() {
  try {
    const t = new URLSearchParams(location.search).get('t')
    if (!t) return
    setToken(t)
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches
      || (navigator as unknown as { standalone?: boolean }).standalone
    if (standalone) history.replaceState(null, '', location.pathname)
  } catch { /* no-op */ }
}
captureToken()
armInstallCapture() // catch Android's beforeinstallprompt before React mounts

export default function App() {
  // the copy saved on this phone paints on the very first frame; `load` refreshes it
  const [routine, setRoutine] = useState<Routine | null>(() => cachedRoutine(getToken())?.routine ?? null)
  const [error, setError] = useState<string | null>(null)
  // the last read failed and the screen shows this phone's copy, read at `savedAt`
  const [savedAt, setSavedAt] = useState<number | null>(null)
  // an app left open overnight must know it's another day even if the sheet didn't change
  const [today, setToday] = useState(localDate)
  // coming back from the Reglamento (a page of its own, linked in Cuenta) lands on Cuenta again
  const [tab, setTab] = useState<Tab>(() => {
    try { return sessionStorage.getItem('force.volverA') === 'cuenta' ? 'cuenta' : 'inicio' } catch { return 'inicio' }
  })
  useEffect(() => { try { sessionStorage.removeItem('force.volverA') } catch { /* no storage */ } }, [])
  const [navDir, setNavDir] = useState(0) // -1 back, +1 forward, 0 first paint
  const [panelView, setPanelView] = useState<PanelView>('progreso')
  const [pagarAlAbrir, setPagarAlAbrir] = useState(false) // Cuenta opens on the back of the pass
  const [feriado, setFeriado] = useState(false) // holiday sign-up sheet
  const [lensMoving, setLensMoving] = useState(false)
  // all tab changes go through here: sets the glide direction + a tiny haptic tick
  const go = (t: Tab) => {
    if (t === tab) return
    setNavDir(Math.sign(TAB_ORDER.indexOf(t) - TAB_ORDER.indexOf(tab)))
    setTab(t)
    setLensMoving(true); window.setTimeout(() => setLensMoving(false), 560)
    // leaving Plan drops its browse week, so Plan reopens on today's cell
    if (tab === 'semana') setWeek(null)
    try { navigator.vibrate?.(8) } catch { /* no-op */ }
  }
  const [week, setWeek] = useState<number | null>(null)
  const [training, setTraining] = useState<{ dayIdx: number; week: number } | null>(null)
  // A different plan arriving mid-workout waits for the session to end: swapping the
  // sheet under a member who is lifting would move their marks to other exercises.
  const shown = useRef({ routine, training })
  shown.current = { routine, training }
  const waiting = useRef<Routine | null>(null)
  const openToday = () => { const p = getSessionProgress(); return p?.date === localDate() && Object.values(p.done ?? {}).some((n) => n > 0) }
  const land = (r: Routine) => {
    const now = shown.current
    if (now.routine && routineFingerprint(r) !== routineFingerprint(now.routine)) {
      // closed with the X but not finished counts as open: it resumes on its own plan
      if (openToday()) { waiting.current = r; return }
      // opened on the saved copy of last month's plan and nothing is marked yet: better
      // to step back to the new one now than to train a whole day of the old one
      if (now.training) { clearSessionProgress(); setTraining(null) }
    }
    waiting.current = null
    adoptRoutine(r)
    setRoutine(r)
  }
  // Sumar de otro día: today's plan re-merges the training day whenever it changes;
  // `sumarEnHoy` opens the sheet on Hoy (from Inicio's "Elegir otro")
  const pullRev = usePullRev()
  const [sumarEntrenar, setSumarEntrenar] = useState(false)
  const [sumarEnHoy, setSumarEnHoy] = useState(false)
  const [resume, setResume] = useState<{ dayIdx: number; week: number; label: string } | null>(null)
  // An unfinished session from an EARLIER day — offered for closing, not for resuming.
  const [orphan, setOrphan] = useState<{ dayIdx: number; date: string; label: string } | null>(null)
  // Modo Simple: a separate 2-destination shell, entered ONLY by the member flipping
  // the switch in Apariencia. Off, the app below behaves exactly as it always has.
  const { prefs } = useUiPrefs()
  // Escalera de cuota (lib/friccion.ts): la puerta antes de Entrenar, el "sin brillo",
  // los récords en reserva y, al pagar, "vuelve el oro".
  const fr = useFriccion()
  const [puerta, setPuerta] = useState<{ dayIdx: number; week: number } | null>(null)
  const [oro, setOro] = useState<RecordEntry[] | null>(null)
  const [, setPaseRev] = useState(0)
  const startTraining = (dayIdx: number, week: number) => {
    // nivel 4: el ciclo está sellado; Hoy ofrece el pase del día
    if (fr.sellada && !paseDeHoy()) { go('hoy'); return }
    const hoy = localDate()
    const vista = (() => { try { return localStorage.getItem('force.puertaVista') } catch { return null } })()
    if (fr.puerta === 'siempre' || (fr.puerta === 'diaria' && vista !== hoy)) {
      try { localStorage.setItem('force.puertaVista', hoy) } catch { /* no-op */ }
      setPuerta({ dayIdx, week })
      return
    }
    setTraining({ dayIdx, week })
  }
  useEffect(() => {
    if (fr.nivel > 0) { if (getOroVisto().nivel !== fr.nivel) setOroVisto(fr.nivel); return }
    if (!fr.pagado) return
    // al día: los récords en reserva se publican, y si venía de la escalera, el oro vuelve
    const venia = getOroVisto().nivel
    const reserva = getReserva().length ? liberarReserva() : []
    if (reserva.length) syncOutbox(getToken()).catch(() => {})
    if (venia > 0) { setOroVisto(0); setOro(reserva) }
  }, [fr.nivel, fr.pagado])
  const resumeChecked = useRef(false)
  const [askGender, setAskGender] = useState(!getGender())
  // `?intro` on the URL replays the opening screen (demo / QA) without waiting out the 6h gap
  const [intro, setIntro] = useState(() => !getIntroSeen() || new URLSearchParams(location.search).has('intro'))
  const [slow, setSlow] = useState(false)
  const [askStartDay, setAskStartDay] = useState(getStartDay() == null && getSessions().length === 0)
  const [newCycle, setNewCycle] = useState(false)
  const [showInstall, setShowInstall] = useState(false)

  // A NEW routine arrived (the coach loaded next month's plan). Everything the app
  // remembers per exercise is keyed by a POSITION in the plan ("d1-1-x3"), and the
  // week anchor belongs to the cycle that just ended — carrying either one over shows
  // the member the previous plan's weights on their new plan. Reset that state and
  // ask again which day/week they're starting on (defaulting to week 1).
  useEffect(() => {
    if (!routine || routine.days.length === 0) return
    // Never mid-workout: the gate would cover the training screen and the reset would
    // drop the sets/weights of the session in progress. (A session left unfinished on
    // an EARLIER day is stale and must not block this forever.)
    if (training != null || getSessionProgress()?.date === localDate()) return
    const fp = routineFingerprint(routine)
    const prev = getRoutineId()
    if (prev !== fp && prev === legacyFingerprint(routine)) { renameRoutineId(prev, fp); seedLiftLog(routine); return }
    setRoutineId(fp)
    if (prev == null) {
      // first run on this build: no fingerprint stored yet, so we can't compare — but
      // an anchor set well before the plan started belongs to a previous cycle. Ask
      // rather than silently moving them, since we can't tell which plan it was for.
      if (dropStaleWeekAnchor(parseStartDate(routine.meta.startDate)?.getTime() ?? null)) {
        setWeek(null); setNewCycle(true); setAskStartDay(true)
      }
      seedLiftLog(routine)
      return
    }
    if (prev === fp) { seedLiftLog(routine); return }
    // a session left unfinished on the old plan is registered before that plan goes
    if (closeSessionOfOldPlan()) syncOutbox(getToken()).catch(() => {})
    setOrphan(null)
    resetForNewRoutine()
    seedLiftLog(routine) // after the reset: the old plan's positions name other lifts here
    setWeek(null)
    setNewCycle(true)
    setAskStartDay(true)
  }, [routine, training])

  // New phone: rachas, Panel, medals and "mis récords" read this device's storage,
  // which starts empty — rebuild it from the server once (see lib/restore). Bumping
  // histRev remounts the screens so they re-read what was restored.
  const [histRev, setHistRev] = useState(0)
  const restoreTried = useRef(false)
  useEffect(() => {
    if (!routine || restoreTried.current || !shouldAutoRestore()) return
    restoreTried.current = true
    const start = parseStartDate(planStartRaw(routine))
    restoreFromServer(start ? localDate(start) : null)
      .then((n) => {
        if (!n.checkins && !n.sessions && !n.records) return
        if (getGender()) setAskGender(false)
        if (n.sessions && !newCycle) setAskStartDay(false) // the day now follows her last session
        setHistRev((v) => v + 1)
      })
      .catch(() => { restoreTried.current = false }) // offline / old backend: try on the next load
  }, [routine, newCycle])

  // The screen locking mid-session is normal; iOS THROWING AWAY the page while it's
  // locked is what hurts — a relaunch is a cold start with `training` back to null,
  // stranding the member on Inicio mid-workout. Their sets are safe in localStorage,
  // so put them back where they were: straight into Entrenar if they were there
  // minutes ago, otherwise a card they can tap (opening a full-screen training
  // overlay hours later would feel like the app trapping them). Runs once per load —
  // the routine refetches on every focus, and leaving Entrenar must never re-open it.
  useEffect(() => {
    if (!routine || routine.days.length === 0 || resumeChecked.current) return
    resumeChecked.current = true
    const p = getSessionProgress()
    if (!p) return
    const dayIdx = routine.days.findIndex((d) => d.id === p.dayId)
    if (dayIdx < 0) return
    // An unfinished session from an EARLIER day used to be dropped on the floor: the
    // member had marked their sets and logged their weights, but never reached the
    // finish screen (the phone died, they walked out, iOS killed the page), so no
    // session was ever registered — no attendance, no racha, no tonnage — and they
    // had to "re-do" the day just to have it counted. Now we offer to close it FOR
    // ITS OWN DATE. Nothing was marked = nothing to close; just clear it.
    if (p.date !== localDate()) {
      if (Object.values(p.done ?? {}).some((n) => n > 0)) {
        setOrphan({ dayIdx, date: p.date, label: routine.days[dayIdx].label })
      } else {
        clearSessionProgress()
      }
      return
    }
    const w = p.week ?? memberCurrentWeek(routine)
    if (sessionIdleMin(p) <= 45) setTraining({ dayIdx, week: w })
    else setResume({ dayIdx, week: w, label: routine.days[dayIdx].label })
  }, [routine])

  // Close of a training session → if they just finished their first one and we can
  // still install, offer the branded "add to home" nudge (once, at peak goodwill).
  const endTraining = () => {
    setTraining(null)
    if (waiting.current && !openToday()) { const r = waiting.current; waiting.current = null; adoptRoutine(r); setRoutine(r) }
    if (!installNudgeSeen() && canPromptInstall() && getSessions().length >= 1) {
      window.setTimeout(() => setShowInstall(true), 400)
    }
  }

  // One read of the coach's sheet. On failure the member keeps whatever is on screen
  // (told so by SavedCopy) unless FORCE refused the link; with nothing on screen it's
  // the error page. A failed read doesn't count for the throttle: retry when we can.
  const readRoutine = (token: string | null) => {
    lastReadAt = Date.now()
    return fetchRoutine(token)
      .then((r) => { land(r); setSavedAt(null); setError(null) })
      .catch((e) => {
        lastReadAt = 0
        const kept = e instanceof AccessError ? null : cachedRoutine(token)
        if (kept) { setSavedAt(kept.at); if (!shown.current.routine) setRoutine(kept.routine); return }
        if (e instanceof AccessError || !shown.current.routine) { setRoutine(null); setError(String(e?.message ?? e)) }
      })
  }

  // (re)load the routine — also used by the Reintentar button on the error screen
  const load = () => {
    const token = getToken()
    setError(null); setSlow(false)
    const slowTimer = setTimeout(() => setSlow(true), 9_000)
    readRoutine(token).finally(() => clearTimeout(slowTimer))
    syncOutbox(token).catch(() => {})
    // check the gym board: did a rival in my category take a record? (notify)
    fetchRecords(token).then(runRivalWatch).catch(() => {})
  }

  // Re-read the coach's sheet IN PLACE — no splash, no remount, nothing lost.
  // This is what the pull gesture and Inicio's "Actualizar" both call now; the
  // old button did `location.reload()`, which cold-started the whole PWA.
  const refreshNow = () => {
    const t = getToken()
    return Promise.allSettled([
      readRoutine(t),
      refreshCuenta(),
      syncOutbox(t),
      fetchRecords(t).then(runRivalWatch),
    ]).then(() => undefined)
  }

  // The scroller only exists once the routine has loaded (a splash renders before
  // it), so this is state, not a ref — the listeners bind on the render that
  // actually mounts the node.
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  // pull-to-refresh is a shell gesture: off inside the full-screen training overlay
  const ptr = usePullToRefresh(scroller, refreshNow, training == null)
  // a slim glass title bar fades in past the fold, so long screens never lose
  // their heading (and the member always knows which tab they're reading)
  const [scrolled, setScrolled] = useState(false)
  useLayoutEffect(() => {
    if (!scroller) return
    const onScroll = () => setScrolled(scroller.scrollTop > 96)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => scroller.removeEventListener('scroll', onScroll)
  }, [scroller])
  // a new screen always starts at the top — and with the bar hidden
  useEffect(() => { scroller?.scrollTo({ top: 0 }); setScrolled(false) }, [tab, scroller])

  useEffect(() => {
    // demo: seed a friendly client name so the greeting feels real
    if (!getClientName() && isDemo()) setClientName('Agu Rivera')
    load()

    // Keep the routine fresh: re-read the live sheet whenever the app regains
    // focus (so a coach's edit appears without a restart), and flush the offline
    // outbox to Seguimiento when connectivity returns. Silent — never flashes the
    // splash, never clobbers the screen if the network momentarily fails.
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      const t = getToken()
      setToday(localDate())
      refreshCuentaIfStale().catch(() => {})
      // writes first, always: flushing the outbox is a no-op when it's empty and
      // must never wait behind the read throttle (a logged set could get stuck).
      syncOutbox(t).catch(() => {})
      if (Date.now() - lastReadAt < READ_THROTTLE_MS) return
      readRoutine(t)
      fetchRecords(t).then(runRivalWatch).catch(() => {})
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    // also poll every 5 min while open, so a coach's edit (weights, added weeks…)
    // shows up even if the member never backgrounds the app.
    const poll = window.setInterval(refresh, 5 * 60_000)
    const idle = window.setTimeout(warm, 1200)
    return () => {
      window.clearTimeout(idle)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
      window.clearInterval(poll)
    }
  }, [])

  // live build but no access token (e.g. the iOS home-screen app was opened without
  // the magic link): guide the member to open their link instead of showing the demo.
  const trainingDay = useMemo(() => {
    const d = training != null ? routine?.days[training.dayIdx] : undefined
    return routine && d ? mergeDay(routine, d, getPullPlan(d.id)) : null
  }, [routine, training, pullRev])

  // La traba: the yearly reglamento notice (lib/reglamento.ts). One per day, only over
  // Inicio (or Modo Simple) with nothing else on screen. A day that began with the first-run
  // questions, or that already had training in it, is left alone.
  const trabaPrueba = useMemo(() => Number(new URLSearchParams(location.search).get('traba')) || 0, [])
  const [traba, setTraba] = useState<{ n: number; cerrada?: boolean } | null>(null)
  const [trabaDia, setTrabaDia] = useState<{ dia: string; salio: boolean } | null>(null)
  const diaOcupado = useRef<string | null>(null)
  if (training != null || askGender || askStartDay) diaOcupado.current = today
  const trabaLibre = !!routine?.days.length && !error && (prefs.simple || tab === 'inicio') && !intro && !feriado && !puerta && !oro && !showInstall
    && (diaOcupado.current !== today || (trabaPrueba > 0 && training == null && !askGender && !askStartDay))
  useEffect(() => {
    if (!trabaLibre || traba || trabaDia?.dia === today) return
    const n = trabaPrueba ? Math.min(3, trabaPrueba) : avisoPendiente(today)
    if (n) setTraba({ n }); else setTrabaDia({ dia: today, salio: false })
  }, [trabaLibre, traba, trabaDia, today, trabaPrueba])

  if (!isDemo() && !getToken()) return <NeedLink />
  if (error) return <LoadError detail={error} onRetry={load} />
  if (!routine) return <Loading slow={slow} onRetry={load} />
  // empty plan (no days parsed): show a calm, on-brand message instead of letting
  // a day-indexing screen crash. The nav/screens below all assume routine.days[0].
  if (routine.days.length === 0)
    return <Splash sub={'Tu rutina todavía no tiene días cargados.\nAvisale a tu coach y volvé a entrar.'} onRetry={load} retryLabel="Volver a buscar" />

  // the member's current week: from their chosen start-week anchor (advancing each
  // real week), else the plan's start date. `week` is a transient manual override.
  const currentWk = memberCurrentWeek(routine)
  // `week` is Plan's BROWSE week (a tap on the cycle matrix). It must never leak
  // into what the member trains: Inicio used to read it, so peeking at S3 in Plan
  // turned Inicio into "Semana 3" and trained (and wrote back to) week 3.
  const wk = week ?? currentWk

  // during an event window, expose its accent as a CSS var so the chrome (nav
  // hairline, active tab) picks it up. Falls back to brand gold on ordinary days.
  const eventTheme = currentEventTheme()
  // Only SET the var during an event. Left unset, every `var(--event-accent, …)`
  // falls back to the theme's own readable gold — and the light theme can darken
  // event accents (celeste is ≈2:1 on paper) without touching ordinary days.
  const fireworks = eventTheme?.effect === 'fireworks'
  const eventAccent = eventTheme?.accent
  // Dec 8 → Jan 6 the whole app is dressed for Christmas (lights, baubles, hats,
  // the advent calendar). Components read it from `[data-fiestas]` in CSS.
  const season = fiestas()

  // Suggested day = the plan advancing ONE day at a time, in sequence (see
  // suggestedDayIndex). The old logic ("first day not trained in the last 7 days")
  // ignored order and jumped to whatever single day was still "undone".
  // `currentWk` above follows the same rotation, so day and week never disagree.
  const suggestedDay = suggestedDayIndex(routine)

  return (
    <div data-event={eventTheme?.id} data-fiestas={season?.phase} data-sin-brillo={fr.sinBrillo ? '' : undefined} className="fixed inset-x-0 top-0 max-w-[448px] mx-auto overflow-hidden flex flex-col"
      style={{ height: 'var(--app-vh, 100vh)', background: 'var(--grad-dark-stage)', ...(eventAccent ? { ['--event-accent' as string]: eventAccent } : {}) }}>
      {/* The app's OWN full-screen container paints the brand gradient edge-to-edge —
          incl. UNDER the Dynamic Island, since the status bar is black-translucent. */}
      {/* iOS PWA layout. black-translucent boots a SHORT, STALE viewport that clips the
          bottom nav until a rotation; main.tsx counters it with a viewport-meta re-parse
          (mimics a rotation) + `--app-vh` = window.innerHeight, so the shell fills the full
          screen. The shell is a FLEX COLUMN: scroll area (flex-1) + bottom nav (shrink-0),
          so the nav is a real flex child pinned to the shell's true bottom; the nav clears
          the home indicator via pb-[env(safe-area-inset-bottom)]. html/body are locked in
          index.css so the only scrolling element is `.app-scroll`. */}
      {/* ambient mesh: a slow event-accent blob drifting behind everything (reads
          --event-accent from this container → blue on 9 de Julio, gold otherwise) */}
      <div className="aurora-mesh" aria-hidden />
      {/* Christmas snow falls behind the glass cards, so it never sits on top of text */}
      {snowing(season) && training == null && <div className="absolute inset-0 z-0 pointer-events-none" aria-hidden><Snowfall className="fx-snow-soft" /></div>}
      {fireworks && training == null && <div className="absolute inset-0 z-0 pointer-events-none" aria-hidden><Fireworks className="fx-fireworks" /></div>}
      {prefs.simple && <EventDecor />}
      {prefs.simple ? (
        <Suspense fallback={null}>
          <SimpleShell key={histRev} routine={routine} week={currentWk} suggestedDay={suggestedDay}
            onTrain={startTraining} />
        </Suspense>
      ) : (
        <>
      <div ref={setScroller} className="app-scroll relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <PullDial dist={ptr.dist} refreshing={ptr.refreshing} armed={ptr.armed} />
        {/* sticky glass title bar — zero layout cost (it's pulled out of flow with
            a negative margin) and only visible once the member scrolls past the fold */}
        {/* aria-hidden: it repeats the screen's own <h1>, so it's reinforcement for
            the eye only — a second announcement would just be noise. */}
        <div className="screen-top flex items-center" data-on={scrolled ? '1' : '0'} aria-hidden
          style={{
            paddingTop: 'var(--safe-top)',
            height: 'calc(var(--safe-top) + 2.75rem)',
            marginBottom: 'calc(-1 * (var(--safe-top) + 2.75rem))',
          }}>
          <span className="spine h-4 mr-2.5 shrink-0" aria-hidden />
          <span className="heading text-sm text-white truncate">{TAB_TITLE[tab]}</span>
          {routine.style === 'weekly' && routine.totalWeeks > 1 && (
            <span className="ml-auto text-[0.6rem] font-black uppercase tracking-micro text-gold/90 tabular-nums shrink-0">Sem {tab === 'semana' ? wk : currentWk}</span>
          )}
        </div>
        <EventDecor />
        <RestTimerHost showPill={training == null} />
        {isDemo() && (
          <div className="text-center text-[0.6rem] uppercase tracking-micro font-bold text-gold/80
            bg-gold/10 border-b border-gold/20 py-1">
            Modo demo · datos de ejemplo
          </div>
        )}

        <ErrorBoundary key={`${tab}-${histRev}`}>
          <Suspense fallback={null}>
          <div className={navDir === 0 ? 'screen-in' : navDir > 0 ? 'screen-in-right' : 'screen-in-left'}>
            {tab === 'inicio' && <Home routine={routine} week={currentWk} suggestedDay={suggestedDay} onTrain={startTraining}
              onSumar={(sheet) => { if (sheet) setSumarEnHoy(true); go('hoy') }} onGoRecords={() => { setPanelView('records'); go('panel') }} onGoCuenta={() => go('cuenta')} onPagar={() => { setPagarAlAbrir(true); go('cuenta') }} onFeriado={() => setFeriado(true)} onRefresh={refreshNow}
              covered={intro || feriado || askGender || (askStartDay && routine.days.length > 1) || (traba != null && !traba.cerrada)}
              quieto={trabaDia?.dia === today && trabaDia.salio} />}
            {fr.sellada && (tab === 'semana' || (tab === 'hoy' && !paseDeHoy())) ? (
              <Sellada f={fr} titulo={routine.title}
                onAbrir={() => { setPaseRev((v) => v + 1); if (tab !== 'hoy') go('hoy') }} />
            ) : <>
            {tab === 'hoy' && <Hoy routine={routine} currentWk={currentWk} suggestedDay={suggestedDay}
              openSumar={sumarEnHoy} onSumarOpened={() => setSumarEnHoy(false)}
              onPickWeek={(w) => { setStartWeek(w); setWeek(null) }}
              onTrain={startTraining} />}
            {tab === 'semana' && <Semana routine={routine} week={wk} currentWk={currentWk} setWeek={setWeek} initialDay={suggestedDay} />}
            </>}
            {tab === 'cuenta' && <Cuenta abrirPago={pagarAlAbrir} onAbierto={() => setPagarAlAbrir(false)} onFeriado={() => setFeriado(true)} />}
            {tab === 'panel' && <Dashboard routine={routine} view={panelView} onView={setPanelView} />}
          </div>
          </Suspense>
        </ErrorBoundary>
      </div>

      {/* no signal: the app keeps working on the saved copy, and says so once, quietly */}
      {savedAt != null && training == null && !resume && !orphan && <SavedCopy at={savedAt} onRetry={refreshNow} />}

      {/* An unfinished session from earlier today: one tap back in, nothing lost.
          Sits above the nav so it reads as a temporary state of the app, not a screen. */}
      {resume && training == null && (
        <div className="shrink-0 relative z-30 px-3 pb-2">
          <div className="flex items-center gap-3 rounded-card border border-gold/30 bg-gold/[0.10] backdrop-blur px-3 py-2.5">
            <span className="grid place-items-center h-9 w-9 shrink-0 rounded-full bg-gold-fill text-ink"><Play size={16} /></span>
            <div className="flex-1 min-w-0">
              <div className="text-white font-bold text-sm truncate">Seguí tu entrenamiento</div>
              <div className="text-white/50 text-[0.68rem] truncate">{resume.label.replace('DÍA', 'Día')} · lo dejaste a medias</div>
            </div>
            <button onClick={() => { setTraining({ dayIdx: resume.dayIdx, week: resume.week }); setResume(null) }}
              className="shrink-0 rounded-full bg-gold-fill text-ink font-black uppercase text-xs tracking-wide px-4 min-h-[44px]">
              Seguir
            </button>
            <button onClick={() => setResume(null)} aria-label="Descartar"
              className="shrink-0 grid place-items-center h-11 w-11 -mr-1 text-white/40"><XIcon size={16} /></button>
          </div>
        </div>
      )}

      {/* A session from an earlier day that never reached the finish screen. Their
          sets and weights are still in storage; closing it registers the day for the
          date they actually trained, so the racha, the asistencia and the odometer
          all land on the right day instead of the member re-doing the session. */}
      {orphan && training == null && resume == null && (
        <div className="shrink-0 relative z-30 px-3 pb-2">
          <div className="flex items-center gap-3 rounded-card border border-gold/30 bg-gold/[0.10] backdrop-blur px-3 py-2.5">
            <span className="grid place-items-center h-9 w-9 shrink-0 rounded-full bg-gold-fill text-ink"><Check size={16} /></span>
            <div className="flex-1 min-w-0">
              <div className="text-white font-bold text-sm truncate">
                ¿Cerramos el {orphan.label.replace('DÍA', 'Día')}?
              </div>
              <div className="text-white/50 text-[0.68rem] truncate">
                Lo entrenaste {relDay(orphan.date)} y quedó sin registrar
              </div>
            </div>
            <button
              onClick={() => {
                closeAbandonedSession(routine.days[orphan.dayIdx])
                setOrphan(null)
              }}
              className="shrink-0 rounded-full bg-gold-fill text-ink font-black uppercase text-xs tracking-wide px-4 min-h-[44px]">
              Registrar
            </button>
            <button onClick={() => { clearSessionProgress(); setOrphan(null) }} aria-label="Descartar"
              className="shrink-0 grid place-items-center h-11 w-11 -mr-1 text-white/40"><XIcon size={16} /></button>
          </div>
        </div>
      )}

      {/* bottom nav — a flex child pinned to the shell's real bottom (not fixed).
          During an event, a hairline in the event accent sits on its top edge. */}
      <nav className="shrink-0 z-30 relative
        bg-black/80 backdrop-blur border-t border-white/10
        pb-[env(safe-area-inset-bottom)]">
        {season ? <NavSnow />
          : eventTheme && <div className="absolute inset-x-0 -top-px h-0.5" style={{ background: eventAccent, opacity: 0.7 }} />}
        <div className="relative grid grid-cols-5">
          {/* a liquid-glass lens glides under the active tab, with the gold thread on top */}
          <span aria-hidden className="nav-lens" data-moving={lensMoving ? '1' : '0'}
            style={{ translate: `${TAB_ORDER.indexOf(tab) * 100}% 0` }} />
          <span aria-hidden className="nav-thread"
            style={{ transform: `translateX(${TAB_ORDER.indexOf(tab) * 100}%)` }} />
          <NavBtn active={tab === 'inicio'} onClick={() => go('inicio')} icon={<House size={19} />} label="Inicio" />
          <NavBtn active={tab === 'hoy'} onClick={() => go('hoy')} icon={<CalendarDays size={19} />} label="Hoy" />
          <NavBtn active={tab === 'semana'} onClick={() => go('semana')} icon={<LayoutGrid size={19} />} label="Plan" />
          <NavBtn tab="cuenta" active={tab === 'cuenta'} onClick={() => go('cuenta')} icon={<WalletCards size={19} />} label="Cuenta" />
          <NavBtn active={tab === 'panel'} onClick={() => go('panel')} icon={<BarChart3 size={19} />} label="Panel" />
        </div>
      </nav>
        </>
      )}

      {training != null && trainingDay && (
        <ErrorBoundary onReset={() => setTraining(null)}>
          <Suspense fallback={<div className="fixed inset-0 z-40 bg-dark-stage max-w-[448px] mx-auto" />}>
          <Entrenar
            day={trainingDay}
            week={training.week}
            lastWeek={routine.totalWeeks > 1 && training.week >= routine.totalWeeks}
            onClose={endTraining}
            onSumar={() => setSumarEntrenar(true)}
            routine={routine}
          />
          </Suspense>
          <SumarSheet open={sumarEntrenar} onClose={() => setSumarEntrenar(false)}
            routine={routine} today={routine.days[training.dayIdx]} week={training.week} />
        </ErrorBoundary>
      )}

      {puerta && training == null && (
        <PuertaCuota f={fr} onCerrar={() => setPuerta(null)}
          onEntrenar={() => { setTraining(puerta); setPuerta(null) }} />
      )}
      {oro && training == null && <VuelveOro mes={fr.mesPagado} reserva={oro} onClose={() => setOro(null)} />}

      {feriado && training == null && (
        <ErrorBoundary onReset={() => setFeriado(false)}>
          <Suspense fallback={null}><Feriado onClose={() => setFeriado(false)} /></Suspense>
        </ErrorBoundary>
      )}

      {traba && (
        <ErrorBoundary silent onReset={() => { setTrabaDia({ dia: today, salio: false }); setTraba(null) }}>
          <Suspense fallback={null}>
            <Traba n={traba.n} prueba={trabaPrueba > 0} tab={prefs.simple ? 'progreso' : 'cuenta'} dondeQueda={prefs.simple ? 'Mi progreso' : 'Cuenta'}
              onCerrada={() => { setTrabaDia({ dia: today, salio: true }); setTraba((t) => t && { ...t, cerrada: true }) }}
              onFin={() => setTraba(null)}
              onFallo={() => { setTrabaDia({ dia: today, salio: false }); setTraba(null) }} />
          </Suspense>
        </ErrorBoundary>
      )}

      {showInstall && <InstallSheet onClose={() => setShowInstall(false)} />}

      {askGender && !intro && <GenderGate onPick={(g) => { setGender(g); setAskGender(false) }} />}
      {askStartDay && !askGender && !intro && routine.days.length > 1 && (
        <StartGate
          routine={routine}
          // a brand-new plan starts at week 1 — its sheet often carries the PREVIOUS
          // cycle's "Fecha de Inicio", which would otherwise open it on week 9.
          defaultWeek={newCycle ? 1 : currentWk}
          newCycle={newCycle}
          onPick={(dayId, startWeek) => {
            setStartDay(dayId)
            if (startWeek != null) { setStartWeek(startWeek); setWeek(null) }
            setAskStartDay(false); setNewCycle(false); go('inicio')
          }}
        />
      )}
      {intro && <Intro day={routine.days[suggestedDay]} days={routine.days} week={currentWk} onStart={() => { setIntroSeen(); setIntro(false) }} />}
    </div>
  )
}

function GenderGate({ onPick }: { onPick: (g: Gender) => void }) {
  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center px-6 bg-black/85 backdrop-blur-sm max-w-[448px] mx-auto">
      <div className="w-full text-center">
        <img src={emblem} alt="FORCE" className="h-12 w-12 object-contain mx-auto mb-3" />
        <div className="kicker">Para los récords</div>
        <h1 className="heading text-2xl text-white mt-1 mb-5">¿En qué categoría competís?</h1>
        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => onPick('F')} className="rounded-card glass py-6 text-white font-black uppercase active:scale-[0.98]">Mujeres</button>
          <button onClick={() => onPick('M')} className="rounded-card glass py-6 text-white font-black uppercase active:scale-[0.98]">Hombres</button>
        </div>
        <p className="text-white/40 text-xs mt-4">Lo usamos solo para el ranking de récords.</p>
      </div>
    </div>
  )
}

// First-run: the member picks which DAY they're starting on, and (for multi-week
// plans) which WEEK they're on — many join mid-cycle ("arranco en la semana 5").
function StartGate({ routine, defaultWeek, newCycle = false, onPick }: {
  routine: Routine; defaultWeek: number; newCycle?: boolean
  onPick: (dayId: string, startWeek: number | null) => void
}) {
  const weekly = routine.style === 'weekly' && routine.totalWeeks > 1
  const [day, setDay] = useState<string | null>(null)
  const [wk, setWk] = useState(defaultWeek)

  // step 1: choose the day
  if (!day) {
    return (
      <GateShell
        kicker={newCycle ? `Rutina nueva · ${routine.title}` : 'Para arrancar'}
        title={newCycle ? 'Tenés rutina nueva' : '¿Con qué día arrancás hoy?'}
        sub={newCycle
          ? 'Tu coach te cargó un plan nuevo. Elegí con qué día arrancás y seguimos.'
          : 'Después la app te va guiando sola, día a día.'}>
        <div className="space-y-2 text-left">
          {routine.days.map((d) => {
            const focus = d.blocks.find((b) => b.tag === 'big')?.exercises.map((e) => e.name).join(' + ')
              || d.blocks.flatMap((b) => b.exercises)[0]?.name
            return (
              <button key={d.id} onClick={() => (weekly ? setDay(d.id) : onPick(d.id, null))}
                className="w-full rounded-card glass px-4 py-3.5 text-left active:scale-[0.99] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-black text-white uppercase">{d.label.replace('DÍA', 'Día')}</div>
                  {focus && <div className="text-gold/85 text-sm font-bold truncate">{focus}</div>}
                </div>
                <span className="text-white/30 shrink-0">›</span>
              </button>
            )
          })}
        </div>
      </GateShell>
    )
  }

  // step 2 (weekly plans): choose the starting week
  return (
    <GateShell title="¿En qué semana estás?"
      sub={newCycle
        ? 'Arrancás un ciclo nuevo: normalmente es la semana 1. Si no, elegí la tuya.'
        : 'Si arrancás el ciclo a mitad de camino, elegí tu semana. Va a avanzar sola cada semana.'}>
      <div className="flex items-center justify-center gap-4 my-2">
        <button onClick={() => setWk((w) => Math.max(1, w - 1))} disabled={wk <= 1}
          className="h-12 w-12 grid place-items-center rounded-full bg-white/8 border border-white/10 text-white text-2xl font-black disabled:opacity-30 active:scale-90">−</button>
        <div className="text-center min-w-[5rem]">
          <div className="text-gold text-4xl font-black tabular-nums leading-none">{wk}</div>
          <div className="text-[0.6rem] uppercase tracking-micro text-white/45 font-bold mt-1">de {routine.totalWeeks}</div>
        </div>
        <button onClick={() => setWk((w) => Math.min(routine.totalWeeks, w + 1))} disabled={wk >= routine.totalWeeks}
          className="h-12 w-12 grid place-items-center rounded-full bg-white/8 border border-white/10 text-white text-2xl font-black disabled:opacity-30 active:scale-90">+</button>
      </div>
      <button onClick={() => onPick(day, wk)}
        className="btn-glow w-full rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide py-3.5 mt-4 active:scale-[0.98]">
        Empezar
      </button>
    </GateShell>
  )
}

function GateShell({ title, sub, kicker = 'Para arrancar', children }: {
  title: string; sub: string; kicker?: string; children: React.ReactNode
}) {
  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center px-6 bg-black/85 backdrop-blur-sm max-w-[448px] mx-auto">
      <div className="w-full max-h-full overflow-y-auto py-6 text-center">
        <img src={emblem} alt="FORCE" className="h-12 w-12 object-contain mx-auto mb-3" />
        <div className="kicker">{kicker}</div>
        <h1 className="heading text-2xl text-white mt-1 mb-1">{title}</h1>
        <p className="text-white/45 text-xs mb-5">{sub}</p>
        {children}
      </div>
    </div>
  )
}

function NavBtn({ tab, active, onClick, icon, label }: {
  tab?: string; active: boolean; onClick: () => void; icon: React.ReactNode; label: string
}) {
  return (
    <button onClick={onClick} data-tab={tab} aria-current={active ? 'page' : undefined}
      className="relative flex flex-col items-center gap-1 py-2.5 transition active:scale-90"
      style={{ color: active ? 'var(--nav-active-ink)' : 'rgb(var(--fg-rgb) / 0.62)' }}>
      {active ? <span className="nav-pop inline-flex">{icon}</span> : icon}
      <span className={`text-[length:min(0.6rem,3vw)] uppercase tracking-micro whitespace-nowrap ${active ? 'font-black' : 'font-bold'}`}>{label}</span>
    </button>
  )
}

function Splash({ sub, onRetry, retryLabel = 'Reintentar', pulse = true }: {
  sub: string; onRetry?: () => void; retryLabel?: string; pulse?: boolean
}) {
  return (
    <div className="fixed inset-0 max-w-[448px] mx-auto overflow-y-auto flex flex-col items-center justify-center gap-4 px-8 py-8 text-center">
      <img src={emblem} alt="FORCE" className={`h-16 w-16 object-contain ${pulse ? 'animate-pulse' : ''}`} />
      <div className="heading text-xl text-white">FORCE</div>
      <p className="text-white/50 text-sm whitespace-pre-line">{sub}</p>
      {onRetry && (
        <button onClick={onRetry}
          className="btn-glow mt-1 inline-flex items-center gap-2 rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide px-7 py-3 active:scale-[0.98]">
          {retryLabel}
        </button>
      )}
    </div>
  )
}

// No access token in a live build — most often the iOS home-screen app was opened
// without the magic link (its storage is isolated from Safari's). Instead of a
// dead-end, let the member PASTE their access link right here: we pull the token
// out, save it into THIS app's own storage and reload — so it sticks for good,
// even if iOS relaunches the app cold. This is the reliable way out of "Activá
// tu acceso" inside the installed app.
function NeedLink() {
  const [val, setVal] = useState('')
  const [err, setErr] = useState(false)
  const submit = () => {
    const tok = extractToken(val)
    if (!tok) { setErr(true); return }
    setToken(tok)
    location.reload()
  }
  return (
    <div className="fixed inset-0 max-w-[448px] mx-auto overflow-y-auto flex flex-col items-center justify-center gap-4 px-8 py-8 text-center">
      <img src={emblem} alt="FORCE" className="h-16 w-16 object-contain" />
      <div className="heading text-xl text-white">Activá tu acceso</div>
      <p className="text-white/60 text-sm leading-relaxed max-w-xs">
        Pegá acá el <b className="text-white">link de acceso</b> que te pasó FORCE y entrá. Queda guardado para siempre.
      </p>
      <div className="w-full max-w-xs flex flex-col gap-2">
        <input
          value={val}
          onChange={(e) => { setVal(e.target.value); setErr(false) }}
          onKeyDown={(e) => { if (e.key === 'Enter') submit() }}
          inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          placeholder="Pegá tu link de acceso acá"
          className={`w-full rounded-card bg-white/5 border p-3 text-white text-sm text-center placeholder:text-white/30 outline-none focus:border-gold/50 ${err ? 'border-red-400/60' : 'border-white/10'}`}
        />
        {err && <p className="text-red-300/80 text-xs">No reconocimos ese link. Pegá el link completo que te pasó FORCE.</p>}
        <button onClick={submit}
          className="btn-glow rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide py-3 active:scale-[0.98]">
          Entrar
        </button>
      </div>
      <p className="text-white/40 text-xs leading-relaxed max-w-xs">
        En iPhone, para que quede como app: abrí tu link en Safari y, <b className="text-white/70">desde esa pantalla</b>,
        tocá Compartir → <b className="text-white/70">Agregar a inicio</b>.
      </p>
    </div>
  )
}

// Loading: a shimmering skeleton of Home while the routine loads (feels like the
// app is assembling it, not stuck). After ~9s with no response, swap to a way out
// so a slow/stuck backend never traps the member on an endless screen.
function Loading({ slow, onRetry }: { slow: boolean; onRetry: () => void }) {
  if (!slow) return (
    <div className="fixed inset-x-0 top-0 max-w-[448px] mx-auto overflow-hidden" style={{ height: 'var(--app-vh, 100vh)', background: 'var(--grad-dark-stage)' }}>
      <div className="h-full overflow-y-auto"><HomeSkeleton /></div>
    </div>
  )
  return (
    <div className="fixed inset-0 max-w-[448px] mx-auto overflow-y-auto flex flex-col items-center justify-center gap-4 px-8 py-8 text-center">
      <img src={emblem} alt="FORCE" className="h-16 w-16 object-contain animate-pulse" />
      <div className="heading text-xl text-white">FORCE</div>
      <p className="text-white/50 text-sm">Está tardando más de lo normal…</p>
      <div className="flex flex-col gap-2 w-full max-w-xs">
        <button onClick={onRetry}
          className="btn-glow inline-flex items-center justify-center gap-2 rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide px-7 py-3 active:scale-[0.98]">
          Reintentar
        </button>
        <button onClick={() => location.reload()}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-white/5 border border-white/10 text-white/80 font-bold px-7 py-3 active:scale-[0.98]">
          Recargar la app
        </button>
      </div>
    </div>
  )
}

function LoadError({ detail, onRetry }: { detail: string; onRetry: () => void }) {
  return (
    <div className="fixed inset-0 max-w-[448px] mx-auto overflow-y-auto flex flex-col items-center justify-center gap-4 px-8 py-8 text-center">
      <img src={emblem} alt="FORCE" className="h-16 w-16 object-contain" />
      <div className="heading text-xl text-white">No pudimos cargar tu rutina</div>
      <p className="text-white/50 text-sm">Probá de nuevo; si sigue pasando, recargá la app o avisale a tu coach.</p>
      <div className="flex flex-col gap-2 w-full max-w-xs">
        <button onClick={onRetry}
          className="btn-glow inline-flex items-center justify-center gap-2 rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide px-7 py-3 active:scale-[0.98]">
          Reintentar
        </button>
        <button onClick={() => location.reload()}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-white/5 border border-white/10 text-white/80 font-bold px-7 py-3 active:scale-[0.98]">
          Recargar la app
        </button>
      </div>
      <details className="mt-1 text-left max-w-xs w-full">
        <summary className="text-white/30 text-[0.65rem] uppercase tracking-micro font-bold cursor-pointer">Detalle técnico</summary>
        <p className="mt-1 text-white/40 text-xs font-mono break-words">{detail}</p>
      </details>
    </div>
  )
}
