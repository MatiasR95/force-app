import { useEffect, useMemo, useRef, useState } from 'react'
import type { RoutineDay, ExerciseRow, SectionTag, Block, Routine } from '../lib/types'
import { setsReps, loadText, repsText, TechniqueChips, LiftName, liftName, liftSpec, liftTitle } from '../components/TechniqueChips'
import { SheetSays } from '../components/SheetSays'
import { SeriesCells } from '../components/did/SeriesCells'
import { useSeriesLog } from '../components/did/useSeriesLog'
import { PlateCalc } from '../components/PlateCalc'
import { isDeadliftName } from '../lib/plates'
import { RestTimer } from '../components/RestTimer'
import { Dock, type DockUndo } from '../components/entrenar/Dock'
import { startRest, resetRest } from '../lib/restTimer'
import { AnimatedExercise, detectImpl } from '../components/AnimatedExercise'
import { LastTime } from '../components/LastTime'
import { TodayGains } from '../components/lift/LiftStory'
import { groupInfo } from '../components/DayView'
import { SegmentRail, BottomSheet } from '../components/ui'
import { resolveWeek, circuitRounds, liftOfWeek, seriesTarget } from '../lib/week'
import { splitWarmup } from '../lib/parser'
import { logSet, logSession, localDate, getNote, saveNote, saveNoteDraft, getActual, actualForSet, topSet, getGender, getClientName, getMyRecords, addMyRecord, getToken, getBodyweight, addCheckin, hasCheckedInToday, setLastDone, dropLastDone, getCheckins, getSessions, getSeenMedals, markMedalsSeen, getSessionProgress, saveSessionProgress, clearSessionProgress, getAwakeIdleSec, getFinishDraft, saveFinishDraft, READINESS_LABEL, type Readiness, getPullPlan, setPullPlan, getCycleBaseline, newId, retractRecord, retractSet, getRestPref, getRestAuto, type SessionMark } from '../lib/store'
import { logLift, unlogLift, type LiftSet } from '../lib/liftLog'
import { keepAwake, stopAwake } from '../lib/screenAwake'
import { useUiPrefs } from '../lib/UiPrefsContext'
import { matchRecordLift, recordKg, recordTotal, noteLoad, plausibleMax, bestOf, liftLabel, weightClass, wcLabel } from '../lib/records'
import { currentStreakWeeks } from '../lib/metrics'
import {
  type Tier, TIER_LABEL, defaultCat, strengthThresholds, strengthMedals, earnedMedalIds, STREAK_LADDER, SESSION_LADDER,
} from '../lib/medals'
import { syncOutbox } from '../lib/api'
import { DidField } from '../components/did/DidField'
import { DidSheet } from '../components/did/DidSheet'
import { Fix } from '../components/did/Correction'
import { commitComment } from '../lib/didCommit'
import { Celebration, FoilBurst } from '../components/Celebration'
import { FoilTilt } from '../components/FoilTilt'
import { NumberTicker } from '../components/NumberTicker'
import { ShareCard, type ShareData } from '../components/ShareCard'
import { useFriccion } from '../lib/useFriccion'
import { TempoPacer } from '../components/TempoPacer'
import { SeriesStrip } from '../components/adjust/SeriesStrip'
import { SeriesStepper } from '../components/adjust/SeriesStepper'
import { SwapSheet } from '../components/adjust/SwapSheet'
import { ReasonSheet } from '../components/adjust/ReasonSheet'
import {
  adjustedTarget, withExtra, withCut, withSkip, withSwap, hasAdjustments,
  noteSkip, noteUnskip, noteSeries, noteSwap, noteUnswap, REASONS, REASON_LABEL,
  type SessionAdjust, type AdjustReason, type Swap, notePulled,
} from '../lib/adjust'
import { coveredDays, pendingDays, weekLifts, replaceWith, type MergedDay, type WeekLift } from '../lib/pull'
import { X, ChevronLeft, ChevronRight, Check, Repeat, MessageSquarePlus, Trophy, Megaphone, SlidersHorizontal, Flame, ListChecks, Circle, CheckCircle2, Award, Timer, HeartPulse, ArrowLeftRight, Flag, CircleSlash, CornerDownRight, Plus, Scissors, Undo2 } from 'lucide-react'

const ORDER: SectionTag[] = ['ramp', 'big', 'accessory', 'hiit', 'finisher', 'core', 'other']

/** How long "Deshacer" stays up after a mark. A record waits a little longer than that
 *  before it goes to the gym board, so a slip never publishes one. */
const UNDO_MS = 6_000
const RECORD_HOLD_MS = UNDO_MS + 1_000
/** Two taps closer than this are one tap: a bouncing thumb must not mark two series. */
const TAP_GAP_MS = 500

type Item =
  | { type: 'warmup'; text: string }
  | { type: 'single'; ex: ExerciseRow; section: SectionTag }
  // `dup` = 1-based occurrence of this tag among the day's circuits: two same-tag
  // circuits must NOT share a progress key (marking one advanced the other).
  | { type: 'circuit'; block: Block; dup: number }

export function buildItems(day: RoutineDay, week = 1): Item[] {
  const items: Item[] = []
  // On a variation week the coach swaps the lift inside the "Semana N" cell. Resolve
  // that here, once, so every screen below (title, animation, cues, plate calc,
  // records) trains the exercise actually prescribed this week. Ids/rows are kept, so
  // set logging and sheet writeback still point at the same cell.
  const forWeek = (ex: ExerciseRow) => liftOfWeek(ex, week)
  // the day's entrada en calor is the first step — same as Hoy/Plan, so it's never
  // skipped just because the member jumped straight into "Entrenar".
  if (day.warmup) items.push({ type: 'warmup', text: day.warmup })
  const blocks = [...day.blocks]
    .filter((b) => b.exercises.length)
    .sort((a, b) => ORDER.indexOf(a.tag) - ORDER.indexOf(b.tag))
  const circuitsSeen = new Map<SectionTag, number>()
  for (const b of blocks) {
    if (b.circuit) {
      const dup = (circuitsSeen.get(b.tag) ?? 0) + 1
      circuitsSeen.set(b.tag, dup)
      items.push({ type: 'circuit', block: { ...b, exercises: b.exercises.map(forWeek) }, dup })
    } else for (const ex of b.exercises) items.push({ type: 'single', ex: forWeek(ex), section: b.tag })
  }
  return items
}

// ---- live session volume: kilos of the sets actually marked (the ticker, the
// finish screen, the Panel's odometer and the share card all read this one number) ----
function setKg(ex: ExerciseRow, week: number, setIdx: number, swap?: Swap): number {
  const r = resolveWeek(ex, week)
  // a swapped lift moves what the member typed for the substitute — never the
  // coach's prescription for the lift they didn't do
  if (swap) {
    if (swap.kg == null) return 0
    const reps = swap.reps ?? r.plan?.[setIdx] ?? r.reps ?? 0
    return reps > 0 ? recordKg(swap.kg, false, detectImpl(swap.name) === 'barbell') * reps : 0
  }
  // what the member logged for THIS series outranks the prescription — a big lift
  // whose series were edited one by one must move the ticker by the real numbers
  const a = actualForSet(getActual(ex.id), setIdx)
  const goal = seriesTarget(r, setIdx)
  const kgRaw = a.kg ?? goal.kg
  if (kgRaw == null) return 0
  const reps = a.reps ?? goal.reps ?? 0
  if (reps <= 0) return 0
  return recordKg(kgRaw, r.load.perSide, detectImpl(ex.name) === 'barbell') * reps
}
export function itemKgDone(it: Item, week: number, n: number, swaps?: SessionAdjust['swaps']): number {
  if (n <= 0 || it.type === 'warmup') return 0
  let kg = 0
  if (it.type === 'single') {
    for (let s = 0; s < n; s++) kg += setKg(it.ex, week, s, swaps?.[it.ex.id])
  } else {
    const rounds = roundsDone(it, week, n)
    for (const ex of it.block.exercises) for (let s = 0; s < rounds; s++) kg += setKg(ex, week, s, swaps?.[ex.id])
  }
  return kg
}
/** A timed block is marked once and stands for all its rounds. */
const roundsDone = (it: Extract<Item, { type: 'circuit' }>, week: number, n: number): number =>
  it.block.timed && n > 0 ? circuitRounds(it.block, week) ?? 1 : n
/** Series behind `n` marks: a round of a circuit is one series of EACH exercise. */
export function itemSeriesDone(it: Item, week: number, n: number): number {
  if (n <= 0 || it.type === 'warmup') return 0
  return it.type === 'single' ? n : roundsDone(it, week, n) * it.block.exercises.length
}

const SECTION_LABEL: Record<SectionTag, string> = {
  ramp: 'Aproximación', big: 'The Big One', accessory: 'Accesorio',
  hiit: 'HIIT', finisher: 'Finisher', core: 'Zona media', warmup: 'Calentamiento', other: 'Trabajo',
}

export function Entrenar({ day, week, lastWeek, onClose, onSumar, routine }: {
  /** today's day — with any lifts pulled in from other days (Sumar de otro día) */
  day: MergedDay; week: number; lastWeek?: boolean; onClose: () => void
  /** the whole plan: "Cambiar" offers the lifts of your other days, in the moment */
  routine?: Routine
  /** open "Sumar de otro día" from the session list */
  onSumar?: () => void
}) {
  const items = useMemo(() => buildItems(day, week), [day, week])
  // Escalera de cuota, nivel 2+: un récord se guarda pero no va a la tabla hasta pagar
  const reserva = useFriccion().recordsReserva
  // Modo Simple reuses THIS screen (never a fork): same set logging, same rest
  // timer, same locked-phone chime and wake lock. What it drops is the secondary
  // controls — RPE, observaciones, plate detail, per-set weight edits.
  const { prefs } = useUiPrefs()
  const simple = prefs.simple
  // restore an in-progress session for THIS day today (so leaving never wipes it)
  const saved = getSessionProgress()
  const restored = saved && saved.dayId === day.id && saved.date === localDate() ? saved : null
  const [i, setI] = useState(restored?.i ?? 0)
  const [done, setDone] = useState<Record<string, number>>(restored?.done ?? {})
  const [flash, setFlash] = useState(-1)
  const [pr, setPr] = useState<{ lift: string; kg: number; reps: number } | null>(null)
  const [burst, setBurst] = useState(false) // the ring of light leaving the button on a PR
  const [restSignal, setRestSignal] = useState(0)
  const [finishing, setFinishing] = useState(false)
  const [overview, setOverview] = useState(false)
  // PRs are restored too: without them a cold start (iOS drops the page while the
  // phone is locked) would reach the finish screen with nothing to celebrate.
  const [prHits, setPrHits] = useState<Set<string>>(new Set(restored?.prHits ?? [])) // exercise ids that set a PR this session
  const [prCards, setPrCards] = useState<ShareData[]>(restored?.prCards ?? []) // shareable "récord" cards, celebrated at finish
  const [gain, setGain] = useState<{ kg: number; id: number } | null>(null) // "+kg" chip on each marked set
  // the firma: one entry per marked set, the kilos it moved. Restored with the rest
  // of the session so a cold start doesn't erase the shape of what they've done.
  const [pulses, setPulses] = useState<number[]>(restored?.pulses ?? [])
  // the same marks by step, so any of them can be taken back (see unmark)
  const [marks, setMarks] = useState<SessionMark[]>(restored?.marks ?? [])
  const [undo, setUndo] = useState<(DockUndo & { key: string }) | null>(null)
  // the short hold between closing a step and moving on. While it runs the gold button
  // is deaf: a second tap used to mark the NEXT exercise, or count this one twice.
  const advance = useRef<number | null>(null)
  // records set by the mark being processed (filled by landRecord, read by onPrimary)
  const landed = useRef<Array<{ id: string; exId: string; card: ShareData; was?: ShareData }>>([])
  const lastTap = useRef(-Infinity)
  const [moving, setMoving] = useState(false) // same thing, for the button's face
  const cancelHold = () => { if (advance.current != null) window.clearTimeout(advance.current); advance.current = null; setMoving(false) }
  const hold = (f: () => void, ms: number) => {
    cancelHold(); setMoving(true)
    advance.current = window.setTimeout(() => { advance.current = null; setMoving(false); f() }, ms)
  }
  useEffect(() => () => { if (advance.current != null) window.clearTimeout(advance.current) }, [])
  // which way the member is travelling through the session, so the cut between
  // exercises moves WITH them (gold wipe + entrance both follow `dir`)
  const [dir, setDir] = useState<1 | -1>(1)
  // bumped whenever a series is edited in the ledger: the plate diagram and the
  // volume ticker live OUT here and read from storage, so they need the nudge
  const [actualRev, setActualRev] = useState(0)
  // When this session began. Restored (not reset) after a cold start, so the clock
  // keeps telling the truth about how long the member has actually been training.
  const [startedAt] = useState(() => restored?.startedAt ?? Date.now())
  // Autorregulación: how they turned up today. Asked once, on the first step.
  const [readiness, setReadiness] = useState<Readiness | null>(restored?.readiness ?? null)
  const [readyAsked, setReadyAsked] = useState(!!restored?.readiness)
  // Ajustar sobre la marcha: series added/cut, swaps, skips, early finish. Restored
  // with the rest, so a cold start never forgets that the squat rack was taken.
  const [adj, setAdj] = useState<SessionAdjust>(restored?.adjust ?? {})
  const [sheet, setSheet] = useState<null | 'skip' | 'cut' | 'end' | 'swap'>(null)
  // the lift "Cambiar" was opened on (the step's own lift, or one row of a circuit)
  const [swapEx, setSwapEx] = useState<ExerciseRow | null>(null)
  const openSwap = (ex: ExerciseRow) => { setSwapEx(ex); setSheet('swap') }

  // Sumar de otro día mid-session: the list grows (a pulled Big One slots in before
  // the accessories), so follow the step the member is ON, not its old position.
  const curKey = useRef<string | null>(null)
  useEffect(() => {
    const k = curKey.current
    if (k == null) return
    const at = items.findIndex((it) => keyOf(it) === k)
    if (at >= 0 && at !== i) setI(at)
    else if (at < 0 && i >= items.length) setI(Math.max(0, items.length - 1))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items])
  useEffect(() => { if (items[i]) curKey.current = keyOf(items[i]) }, [i, items])
  // a new step opens at its top (the superserie flips between two lifts every series,
  // and landing halfway down the other one's ledger hid its name)
  const bodyRef = useRef<HTMLDivElement>(null)
  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }) }, [i])

  // superserie: the two Big Ones alternate, one series of each
  const pairIds = day.superset?.ids
  const partnerIdx = (it: Item | undefined): number => {
    if (!pairIds || it?.type !== 'single') return -1
    const k = pairIds.indexOf(it.ex.id)
    if (k < 0) return -1
    return items.findIndex((x) => x.type === 'single' && x.ex.id === pairIds[1 - k])
  }

  // persist progress on every change so backgrounding / leaving keeps it. `week`
  // and the PR state ride along so the app can reopen this exact session after the
  // OS kills the page (see the resume path in App.tsx).
  useEffect(() => {
    if (!finishing) saveSessionProgress({ dayId: day.id, dayLabel: day.label, bigOne: day.blocks.find((b) => b.tag === 'big')?.exercises[0]?.name, date: localDate(), i, done, week, prHits: [...prHits], prCards, startedAt, pulses, marks, ...(readiness ? { readiness } : {}), ...(hasAdjustments(adj) ? { adjust: adj } : {}) })
  }, [i, done, finishing, day.id, week, prHits, prCards, startedAt, readiness, pulses, marks, adj])

  // Keep the screen awake WHILE THE MEMBER IS USING IT, then let the phone sleep.
  // Holding the lock for the whole session left the display on in their pocket.
  // Releasing mid-rest is safe: the end-of-rest chime is pre-scheduled on the audio
  // clock and the notification goes through the service worker, so the alert lands
  // with the phone locked (see restTimer.ts). "Siempre" (0) keeps the old behaviour.
  useEffect(() => {
    keepAwake(getAwakeIdleSec())
    return () => stopAwake()
  }, [])

  // Coming back from a locked screen: say plainly that nothing was lost, for 3s.
  // The one place the member could doubt it — they left, the screen went black.
  const [backRibbon, setBackRibbon] = useState(false)
  useEffect(() => {
    let hiddenAt = 0
    const onVis = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return }
      if (hiddenAt && Date.now() - hiddenAt > 20_000) {
        setBackRibbon(true)
        window.setTimeout(() => setBackRibbon(false), 3_200)
      }
      hiddenAt = 0
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  // Baseline the medal board at session START: everything already earned before
  // today is marked seen, so the end-of-session unlock celebrates ONLY medals won
  // during THIS session — never a re-run of the member's whole trophy case.
  useEffect(() => {
    const gender = getGender()
    if (!gender) return
    const cat = (weightClass(gender, getBodyweight())?.key ?? defaultCat(gender)) as never
    markMedalsSeen(earnedMedalIds(getMyRecords(), gender, cat, currentStreakWeeks(getCheckins()), getSessions().length))
  }, [])

  // the series count the member is ACTUALLY doing: the plan, plus/minus their
  // adjustments. Timed blocks and the warm-up are a single "done" — not adjustable.
  const fixedUnits = (it: Item) => it.type === 'warmup' || (it.type === 'circuit' && it.block.timed)
  const tgt = (it: Item) => fixedUnits(it) ? unitsOf(it, week) : adjustedTarget(unitsOf(it, week), adj, keyOf(it))

  if (finishing) return <Finish day={day} week={week} marked={(id) => {
      const it = items.find((x) => x.type === 'single' && x.ex.id === id)
      return it && !adj.skipped?.[keyOf(it)] && !adj.swaps?.[id] ? done[keyOf(it)] ?? 0 : 0
    }} pulledDone={items.filter((x) => x.type !== 'warmup' && (done[keyOf(x)] ?? 0) > 0 && !adj.skipped?.[keyOf(x)])
      .flatMap((x) => x.type === 'single' ? (x.section !== 'ramp' ? [x.ex] : []) : x.type === 'circuit' ? x.block.exercises : [])
      .filter((e) => !!e.fromDay)} lastWeek={lastWeek} prHits={prHits} prCards={prCards} simple={simple} startedAt={startedAt} readiness={readiness} pulses={pulses}
    names={items.flatMap((x) => (x.type === 'warmup' || !(done[keyOf(x)] ?? 0) || (x.type === 'single' && x.section === 'ramp') ? [] : x.type === 'single' ? [x.ex] : x.block.exercises))
      .map((ex) => adj.swaps?.[ex.id]?.name ?? ex.name)}
    swaps={Object.fromEntries(items.filter((x) => (done[keyOf(x)] ?? 0) > 0 && !adj.skipped?.[keyOf(x)])
      .flatMap((x) => x.type === 'single' ? [x.ex] : x.type === 'circuit' ? x.block.exercises : [])
      .flatMap((ex) => { const s = adj.swaps?.[ex.id]; return s ? [[ex.id, s]] : [] }))}
    recap={sessionRecap(items, week, done, adj, tgt, (day as MergedDay).replaced)} onClose={onClose} onBack={() => setFinishing(false)} />
  const item = items[i]
  // a day with no exercises (e.g. a tab with only a warm-up) — don't strand the
  // member on a blank overlay; give them a way back.
  if (!item) return <EmptyDay day={day} onClose={onClose} />
  const isTimed = item.type === 'circuit' && item.block.timed
  const key = keyOf(item)
  const target = tgt(item)
  const base = unitsOf(item, week)
  const doneCount = done[key] ?? 0
  const swap = item.type === 'single' ? adj.swaps?.[item.ex.id] : undefined
  const skippedWhy = adj.skipped?.[key]
  const isLast = i === items.length - 1
  // every series of this step is marked (the member came back to look, or to fix it)
  const closed = item.type !== 'warmup' && doneCount >= target
  // running total of prescription kg already moved this session (footer ticker)
  const totalKg = Math.round(items.reduce((a, it) => a + itemKgDone(it, week, done[keyOf(it)] ?? 0, adj.swaps), 0))

  // Auto-capture a record when a record-eligible lift is completed (a PR vs the
  // member's own best). No manual entry — it just happens when they finish it.
  const captureRecord = (ex: ExerciseRow, marked: number, silent = false): boolean => {
    // A swapped lift is its own lift: the coach's squat is not attempted at all,
    // and the substitute counts only if IT is record-eligible (and they logged a kg).
    const sw = adj.swaps?.[ex.id]
    const lift = matchRecordLift(sw?.name ?? ex.name)
    const gender = getGender()
    if (!lift || !gender || marked <= 0) return false
    if (sw) return sw.kg != null && landRecord(lift, gender,
      recordTotal(lift, sw.kg, false, detectImpl(sw.name) === 'barbell'),
      sw.reps ?? resolveWeek(ex, week).reps ?? ex.reps ?? 0, ex.id, silent)
    const r = resolveWeek(ex, week)
    // a band in the LOAD cell ("Dominadas Pronas · Banda Azul", "50kg x lado Violeta")
    // is assistance on a pull-up and accommodating resistance on a bar — never a mark
    if (r.load.band) return false
    const barbell = detectImpl(ex.name) === 'barbell'
    // prefer what the member actually did: explicit edit > note mention > prescription.
    // With per-series logging the record is judged on the HEAVIEST series, not on an
    // average or on the last one edited — that top set is the mark they actually hit.
    // Each series is resolved the SAME way the ledger rows are (logged value, else
    // exercise-level edit, else the per-series prescription `plan[i]`). Reading only
    // `r.reps` here lost a non-linear scheme's top series: on "3X1+2X3" (3 reps the
    // first series, 2 the rest) it judged the record at 2 reps, so 115×3 never beat
    // a standing 115×2.
    //
    // Only the series actually MARKED count: an unmarked series was never lifted, so
    // its prescription (or a later, heavier per-series target) is not a mark.
    const stored = getActual(ex.id)
    const noteKg = noteLoad(getNote(ex.id), r.load.value, r.load.perSide, barbell)
    const count = Math.min(Math.max(1, r.plan?.length ?? r.sets ?? ex.sets ?? 1), marked)
    let act: { kg?: number; reps?: number } | null = null
    for (let i = 0; i < count; i++) {
      const one = actualForSet(stored, i)
      const s = {
        kg: one.kg ?? noteKg ?? seriesTarget(r, i).kg ?? undefined,
        reps: one.reps ?? r.plan?.[i] ?? r.reps ?? ex.reps ?? undefined,
      }
      if (s.kg == null && s.reps == null) continue
      if (!act || (s.kg ?? 0) > (act.kg ?? 0) || ((s.kg ?? 0) === (act.kg ?? 0) && (s.reps ?? 0) > (act.reps ?? 0))) act = s
    }
    const reps = act?.reps ?? r.reps ?? ex.reps ?? 0
    // What the member LOGGED stands on its own. Requiring a prescription weight here
    // threw the record away whenever the week cell carried no kg (coach wrote only
    // reps, or the load lives in the observación) even though they had typed the
    // real weight into the ledger.
    const used = act?.kg ?? noteKg ?? r.load.value
    if (used == null || reps <= 0) return false
    const kg = recordTotal(lift, used, r.load.perSide, barbell)
    // Mirror the backend's own bounds (postRecord_ in Code.gs): an entry outside them
    // is rejected server-side, and would sit in the outbox retrying forever.
    if (kg <= 0 || kg > 500 || reps > 100) return false
    // Far above today's prescription = a typo or another lift, never a PR.
    if (r.load.value != null && kg > plausibleMax(recordTotal(lift, r.load.value, r.load.perSide, barbell), lift)) return false
    return landRecord(lift, gender, kg, reps, ex.id, silent)
  }

  /** The mark is measured — is it a PR? If so: board, toast, burst, share card. */
  const landRecord = (lift: string, gender: NonNullable<ReturnType<typeof getGender>>, kg: number, reps: number, exId: string, silent: boolean): boolean => {
    if (kg <= 0 || kg > 500 || reps <= 0 || reps > 100) return false
    const client = getClientName() ?? 'Vos'
    const prev = bestOf(getMyRecords().filter((e) => e.lift === lift && e.gender === gender), client)
    if (prev && (kg < prev.kg || (kg === prev.kg && reps <= prev.reps))) return false // not a PR
    const wc = weightClass(gender, getBodyweight())?.key
    const entry = { id: newId('r-'), client, gender, lift, kg, reps, ts: new Date().toISOString(), ...(wc ? { wc } : {}) }
    // `silent` = the sweep on the way to the finish screen: nothing left to undo there
    addMyRecord(entry, reserva, silent ? 0 : RECORD_HOLD_MS)
    if (!silent) window.setTimeout(() => { syncOutbox(getToken()).catch(() => {}) }, RECORD_HOLD_MS + 200)
    setPrHits((s) => new Set(s).add(exId))
    if (!silent) {
      setPr({ lift: liftLabel(lift), kg, reps })
      window.setTimeout(() => setPr(null), 3600)
      // the charged button releases: one ring of light, and a heavier haptic than a
      // normal set — the record should be felt before it's read
      setBurst(true)
      window.setTimeout(() => setBurst(false), 1700)
      try { navigator.vibrate?.([30, 60, 120]) } catch { /* no-op */ }
    }
    // stash a shareable "récord" card for the finish celebration (one per lift)
    const isDom = lift === 'dominadas'
    const fmt = (n: number) => n.toLocaleString('es-AR')
    const card: ShareData = {
      kind: 'record', name: client, lift: liftLabel(lift),
      thresholdText: `${fmt(kg)}${isDom ? ' kg lastre' : ' kg'} × ${reps}`,
      prevText: prev ? `Superaste tu marca de ${fmt(prev.kg)} kg × ${prev.reps}` : 'Tu primer récord en este movimiento',
      category: wc ? wcLabel(wc) : undefined,
    }
    landed.current.push({ id: entry.id, exId, card, was: prCards.find((c) => c.lift === card.lift) })
    setPrCards((cs) => [...cs.filter((c) => c.lift !== card.lift), card]) // keep the best/last per lift
    return true
  }

  /**
   * Last word before the finish screen: re-check every record-eligible lift the member
   * marked at least one series of. Two things this catches that per-series capture
   * can't — marking the set and THEN typing the real weight into the ledger (the
   * normal order, so capture at mark-time saw only the prescription), and a member
   * who stopped short of the prescribed series count. Silent: the Finish screen
   * celebrates what it finds, so no burst fires on a screen about to unmount.
   * `extra` carries the mark being made right now, which isn't in `done` state yet.
   */
  const sweepRecords = (extra?: Record<string, number>): void => {
    const marks = { ...done, ...extra }
    for (const it of items) {
      if (it.type === 'warmup' || !(marks[keyOf(it)] ?? 0)) continue
      const n = marks[keyOf(it)] ?? 0
      if (it.type === 'single') { if (it.section !== 'ramp') captureRecord(it.ex, n, true) }
      else it.block.exercises.forEach((ex) => captureRecord(ex, n, true))
      if (!adj.skipped?.[keyOf(it)]) snapshotItem(it, n)
    }
  }

  // Snapshot what was done for this exercise: "la vez pasada" next time, and one more
  // day in the lift's own history (lib/liftLog). Taken when the lift closes and once more
  // on the way to the finish, so a lift left short, or a weight fixed after closing it,
  // is remembered as it was.
  const snapshotItem = (it: Item, n: number) => {
    if (it.type === 'single') { if (it.section !== 'ramp') recordLastDone(it.ex, n) }
    else if (it.type === 'circuit') it.block.exercises.forEach((ex) => recordLastDone(ex, roundsDone(it, week, n)))
  }
  const recordLastDone = (ex: ExerciseRow, count: number) => {
    if (count <= 0) return
    const r = resolveWeek(ex, week)
    // "la vez pasada" belongs to the coach's lift — a swapped day says nothing about it,
    // but it IS a day of the substitute, once they typed what they moved
    const sw = adj.swaps?.[ex.id]
    unlogLift(ex.id, localDate(), sw?.name ?? ex.name)
    if (sw) {
      if (sw.kg != null || sw.reps != null) logLift(sw.name, { d: localDate(), x: ex.id, s: Array.from({ length: count }, (_, s): LiftSet => [sw.kg ?? null, sw.reps ?? seriesTarget(r, s).reps]) })
      return
    }
    const stored = getActual(ex.id)
    // Snapshot the WHOLE shape of today, not just the top set: next session's ledger
    // shows each series its own ghost. Series the member never edited are filled from
    // the prescription actually trained today, so the ghost is never half-empty.
    const perSet: Record<string, { kg?: number; reps?: number }> = {}
    for (let s = 0; s < count; s++) {
      const a = actualForSet(stored, s)
      const goal = seriesTarget(r, s)
      const k = a.kg ?? goal.kg ?? undefined
      const rp = a.reps ?? goal.reps ?? undefined
      if (k != null || rp != null) perSet[String(s)] = { ...(k != null ? { kg: k } : {}), ...(rp != null ? { reps: rp } : {}) }
    }
    // the top series of the whole lift, not only of the ones they edited
    const act = topSet(Object.keys(perSet).length ? { perSet } : stored)
    const kg = act?.kg ?? r.load.value ?? null
    const reps = act?.reps ?? r.reps ?? null
    if (kg == null && reps == null) return
    setLastDone(ex.id, { kg, reps, perSide: r.load.perSide, date: localDate(), n: ex.name, ...(Object.keys(perSet).length ? { perSet } : {}) })
    const how = liftSpec(ex)
    logLift(ex.name, { d: localDate(), x: ex.id, s: Array.from({ length: count }, (_, s): LiftSet => [perSet[s]?.kg ?? null, perSet[s]?.reps ?? null]),
      ...(r.load.perSide ? { side: 1 as const } : {}), ...(how ? { how } : {}) })
  }

  const skip = () => { cancelHold(); setDir(1); setI((n) => Math.min(items.length - 1, n + 1)) }
  const goTo = (idx: number) => { cancelHold(); setDir(idx >= i ? 1 : -1); setI(idx) }

  /** Take back the last series marked on a step: its tick, its bar in the firma, its
   *  kilos, and any record it set that hasn't left the phone. From the chip right after
   *  a slip, or from "Desmarcar" on the step at any time. */
  const unmark = (k: string) => {
    const n = done[k] ?? 0
    if (n <= 0) return
    cancelHold()
    setDone((d) => ({ ...d, [k]: n - 1 }))
    const at = marks.map((m) => m.key).lastIndexOf(k)
    if (at >= 0) {
      // a session begun on an older build has bars with no mark behind them, oldest first
      const bar = at + pulses.length - marks.length
      setPulses((ps) => ps.filter((_, j) => j !== bar))
      setMarks((ms) => ms.filter((_, j) => j !== at))
      const gone = (marks[at].recs ?? []).filter((r) => retractRecord(r.id))
      if (gone.length) {
        const still = new Set(marks.filter((_, j) => j !== at).flatMap((m) => m.recs ?? []).map((r) => r.exId))
        setPrHits((s) => new Set([...s].filter((id) => still.has(id) || !gone.some((r) => r.exId === id))))
        setPrCards((cs) => [...cs.filter((c) => !gone.some((r) => r.lift === c.lift)), ...gone.flatMap((r) => (r.was ? [r.was as ShareData] : []))])
      }
    }
    const it = items.find((x) => keyOf(x) === k)
    const rows = it?.type === 'single' ? [it.ex] : it?.type === 'circuit' ? it.block.exercises : []
    for (const ex of rows) {
      retractSet(ex.id)
      if (n === 1) { dropLastDone(ex.id); unlogLift(ex.id) } // nothing left of it today
    }
    setUndo(null); setPr(null); setBurst(false); setGain(null)
    resetRest()
    try { navigator.vibrate?.([10, 40, 10]) } catch { /* no-op */ }
    const idx = items.findIndex((it) => keyOf(it) === k)
    if (idx >= 0 && idx !== i) goTo(idx)
  }

  // One gold button: mark this set/round done, and auto-advance when the
  // exercise/round count is complete (no separate "Siguiente" press).
  const onPrimary = () => {
    const now = performance.now()
    if (advance.current != null || now - lastTap.current < TAP_GAP_MS) return
    lastTap.current = now
    // warm-up is just a "done, let's go" step — no sets, records or rest timer.
    if (item.type === 'warmup') {
      setDone((d) => ({ ...d, warmup: 1 })) // its notch on the session map fills
      try { navigator.vibrate?.(25) } catch { /* no-op */ }
      if (isLast) { sweepRecords({ warmup: 1 }); hold(() => setFinishing(true), 200) }
      else skip()
      return
    }
    // came back to a closed step: there is no series to mark, only the way on
    if (closed) { setUndo(null); next(); return }
    landed.current = []
    const n = Math.min(target, doneCount + 1)
    setDone((d) => ({ ...d, [key]: n }))
    setFlash(n - 1); window.setTimeout(() => setFlash(-1), 420)
    // float the kg this set just added over the footer volume ticker
    const delta = itemKgDone(item, week, n, adj.swaps) - itemKgDone(item, week, n - 1, adj.swaps)
    if (delta > 0) setGain({ kg: delta, id: Date.now() })
    // every marked set drops a bar on the firma — bodyweight/timed work included, at
    // a nominal height, so the session's shape has no silent gaps
    setPulses((ps) => [...ps, delta > 0 ? delta : 0])
    if (!isTimed) {
      setRestSignal((s) => s + 1) // the pause card turns to a new page
      if (getRestAuto()) startRest(getRestPref()); else resetRest()
    }
    try { navigator.vibrate?.(25) } catch { /* no-op */ }
    let record = false
    // A record is judged on EVERY series marked, not only the closing one. Waiting for
    // the full prescribed series count meant a member who worked up to a top set and
    // then stopped short (3 series of a prescribed 4) lost the PR entirely — the mark
    // was hit, the app just never looked. captureRecord only fires when the weight
    // actually beats their own best, so the extra calls are silent no-ops.
    // marking a series of a lift they'd set aside = they did it after all
    if (skippedWhy) {
      setAdj((a) => withSkip(a, key, null))
      if (item.type === 'single') noteUnskip(item.ex, week)
    }
    if (item.type === 'single') {
      logSet({ exerciseId: item.ex.id, dayId: item.ex.fromDay?.id ?? day.id, done: n >= target })
      if (item.section !== 'ramp') record = captureRecord(item.ex, n)
      if (n >= target) {
        snapshotItem(item, n)
        // more (or fewer) series than planned reaches the coach's note — never the cell
        if (target !== base) {
          if (swap) noteSwap(item.ex, week, { ...swap, sets: target })
          else noteSeries(item.ex, week, target)
        }
      }
    } else {
      item.block.exercises.forEach((ex) => {
        if (captureRecord(ex, n)) record = true
        if (n >= target) logSet({ exerciseId: ex.id, dayId: ex.fromDay?.id ?? day.id, done: true })
      })
      if (n >= target) snapshotItem(item, n)
    }
    setMarks((ms) => [...ms, { key, ...(landed.current.length ? { recs: landed.current.map((r) => ({ id: r.id, exId: r.exId, lift: r.card.lift ?? '', ...(r.was ? { was: r.was } : {}) })) } : {}) }])
    setUndo({ key, id: Date.now(), label: isTimed ? 'Bloque terminado' : `${item.type === 'circuit' && item.block.tag !== 'big' ? 'Vuelta' : 'Serie'} ${n} marcada` })
    // superserie: after a series of one, the partner's next series (until it's done)
    const pi = partnerIdx(item)
    const partner = pi >= 0 ? items[pi] : undefined
    const partnerOpen = !!partner && (done[keyOf(partner)] ?? 0) < tgt(partner) && !adj.skipped?.[keyOf(partner)]
    if (partnerOpen) {
      hold(() => goTo(pi), record ? 1400 : 420)
      return
    }
    if (n >= target) {
      // A record just landed: hold the step long enough for the charged button to
      // release its ring of light. Advancing at the usual 260ms cut the moment off
      // — the member set a PR and the screen had already moved on.
      const wait = record ? 1400 : 260
      // the pair's first lift closes before its partner: go on past BOTH
      const after = pi >= 0 ? Math.max(i, pi) + 1 : i + 1
      if (after >= items.length) { sweepRecords({ [key]: n }); hold(() => setFinishing(true), wait) }
      else hold(() => { setDir(1); setI(after) }, wait)
    }
  }

  // ---- Ajustar sobre la marcha ----------------------------------------------------
  const next = () => {
    if (isLast) { sweepRecords(); setFinishing(true) } else skip()
  }
  const changeSets = (delta: number) => setAdj((a) => withExtra(a, key, delta, base))
  // close this lift at the series already done
  const cutHere = (reason: AdjustReason) => {
    setAdj((a) => withCut(a, key, doneCount, base, reason))
    if (item.type === 'single') {
      if (swap) noteSwap(item.ex, week, { ...swap, sets: doneCount })
      else if (item.section !== 'ramp') noteSeries(item.ex, week, doneCount, reason)
      logSet({ exerciseId: item.ex.id, dayId: item.ex.fromDay?.id ?? day.id, done: true })
      snapshotItem(item, doneCount)
    }
    setSheet(null)
    hold(next, 260)
  }
  // not today: struck on the map, a reason for the coach, on to the next step
  const skipItem = (reason: AdjustReason) => {
    setAdj((a) => withSkip(a, key, reason))
    // ramp (approach) sets are the coach's warm-up for the lift — not worth a note
    if (item.type === 'single' && item.section !== 'ramp') noteSkip(item.ex, week, reason)
    setSheet(null)
    hold(next, 200)
  }
  const unskip = () => {
    setAdj((a) => withSkip(a, key, null))
    if (item.type === 'single') noteUnskip(item.ex, week)
  }
  const pickSwap = (sw: Swap) => {
    if (!swapEx) return
    setAdj((a) => withSwap(item.type === 'single' ? withSkip(a, key, null) : a, swapEx.id, sw))
    noteSwap(swapEx, week, sw)
    setSheet(null)
  }
  const undoSwap = () => {
    if (!swapEx) return
    setAdj((a) => withSwap(a, swapEx.id, null))
    // back to the coach's lift: if it's already closed at a different count, say so
    if (item.type === 'single' && doneCount >= target && target !== base) noteSeries(swapEx, week, target, adj.cut?.[key])
    else noteUnswap(swapEx, week)
    setSheet(null)
  }
  // "De tu semana": a lift of a day still to do takes this one's place for real — the
  // same plan Hoy's ⇄ writes (Sumar de otro día), so it is noted on ITS own row and
  // the list re-merges around the member, who lands on the lift they just picked.
  const ownRow = (id: string) => routine?.days.find((d) => d.id === day.id)?.blocks.flatMap((b) => b.exercises).find((e) => e.id === id)
  const swapTarget = swapEx ? (swapEx.inPlaceOf ? ownRow(swapEx.inPlaceOf.id) ?? null : swapEx) : null
  const canWeek = !!routine && !!swapTarget && !swapTarget.fromDay && item.type !== 'warmup'
    && !(item.type === 'single' && (item.section === 'big' || item.section === 'ramp'))
  // (plain, not a hook: this runs after the early returns above; cheap, and only while the sheet is open)
  const weekList: WeekLift[] = canWeek && sheet === 'swap' && routine && swapTarget
    // an accessory trades for an accessory: another day's Big One is that day's whole session, not a stand-in
    ? weekLifts(routine, day.id, swapTarget, new Set(pendingDays(routine, getSessions().slice(getCycleBaseline()), day.id).map((d) => d.id))).filter((w) => !w.big)
    : []
  const pullPlan = () => getPullPlan(day.id) ?? { date: localDate(), dayId: day.id, picks: [] }
  const pickWeek = (w: WeekLift) => {
    if (!swapEx || !swapTarget) return
    if (adj.swaps?.[swapEx.id]) setAdj((a) => withSwap(a, swapEx.id, null))
    if (item.type === 'single' && item.ex.id === swapEx.id) curKey.current = w.ex.id
    setPullPlan(replaceWith(pullPlan(), swapTarget.id, w.dayId, w.ex.id))
    setSheet(null)
  }
  const undoRelay = () => {
    if (!swapEx?.inPlaceOf) return
    if (item.type === 'single' && item.ex.id === swapEx.id) curKey.current = swapEx.inPlaceOf.id
    setPullPlan(replaceWith(pullPlan(), swapEx.inPlaceOf.id, '', null))
    setSheet(null)
  }
  const swapNumbers = (kg: number | null, reps: number | null) => {
    if (item.type !== 'single' || !swap) return
    const sw: Swap = { ...swap, ...(kg != null ? { kg } : {}), ...(reps != null ? { reps } : {}) }
    setAdj((a) => withSwap(a, item.ex.id, sw))
    noteSwap(item.ex, week, sw)
  }
  // a swapped row of a circuit: its numbers belong to the substitute, never to the
  // coach's lift (whose cell must not receive another exercise's weight)
  const circuitSwapNumbers = (ex: ExerciseRow, kg: number | null, reps: number | null) => {
    const cur = adj.swaps?.[ex.id]
    if (!cur) return
    const sw: Swap = { ...cur, ...(kg != null ? { kg } : {}), ...(reps != null ? { reps } : {}) }
    setAdj((a) => withSwap(a, ex.id, sw))
    noteSwap(ex, week, sw)
  }
  // "Terminar acá": everything still open is closed honestly — a lift with series
  // done ends at that count, one never started is marked undone — then the finish.
  const endHere = (reason: AdjustReason) => {
    let a: SessionAdjust = { ...adj, endedEarly: reason }
    for (const it of items) {
      if (it.type === 'warmup') continue
      const k = keyOf(it)
      const d = done[k] ?? 0
      if (d >= tgt(it) || a.skipped?.[k]) continue
      const sw = it.type === 'single' ? a.swaps?.[it.ex.id] : undefined
      const noted = it.type === 'single' && it.section !== 'ramp'
      if (d === 0) {
        a = withSkip(a, k, reason)
        if (noted) noteSkip(it.ex, week, reason)
        // a circuit row swapped earlier ("Cambió por …") never got trained: say so on its row
        if (it.type === 'circuit') for (const ex of it.block.exercises) if (a.swaps?.[ex.id]) noteSkip(ex, week, reason)
      } else if (!fixedUnits(it)) {
        a = withCut(a, k, d, unitsOf(it, week), reason)
        if (it.type === 'single' && sw) noteSwap(it.ex, week, { ...sw, sets: d })
        else if (noted) noteSeries(it.ex, week, d, reason)
      }
    }
    setAdj(a)
    setSheet(null)
    sweepRecords()
    setFinishing(true)
  }
  const left = items.filter((it) => it.type !== 'warmup' && (done[keyOf(it)] ?? 0) < tgt(it) && !adj.skipped?.[keyOf(it)]).length

  // the record charge on the primary button (single, non-ramp lifts only)
  const charge = !closed && !simple && !swap && item.type === 'single' && item.section !== 'ramp'
    ? prCharge(item.ex, week, doneCount, target)
    : null

  const markWord = item.type === 'circuit' && item.block.tag !== 'big' ? 'vuelta' : 'serie'
  const remaining = target - doneCount
  const primary = closed && moving ? {
    label: '¡Hecho!', onClick: onPrimary, icon: <Check size={18} strokeWidth={3} />,
  } : closed ? {
    label: isLast ? 'Terminar' : 'Siguiente', onClick: onPrimary, quiet: true,
    icon: isLast ? <Flag size={18} /> : <ChevronRight size={18} />,
  } : {
    label: item.type === 'warmup' ? 'Calentamiento listo' : isTimed ? 'Finalizado' : remaining <= 1 ? `Marcar ${markWord} hecha` : `Marcar ${markWord} (${doneCount + 1}/${target})`,
    onClick: onPrimary,
    icon: item.type === 'warmup' ? <Flame size={18} /> : <Check size={18} />,
  }

  return (
    <div className="fixed inset-0 z-40 bg-dark-stage flex flex-col max-w-[448px] mx-auto">
      {/* Header on two lines: the controls and the session map get the full width
          (the counter used to squeeze the rail down to a stub on small phones),
          and the meta line below carries where-you-are + how long you've been at it. */}
      <div className="px-4 pt-[calc(var(--safe-top)+0.75rem)] pb-2.5">
        <div className="flex items-center gap-2">
          <button onClick={onClose} aria-label="Salir del entrenamiento"
            className="h-11 w-11 -ml-2.5 grid place-items-center text-white/60 active:scale-90"><X size={22} /></button>
          {/* session map: one notch per item so the whole session's shape is visible */}
          <div className="flex-1 min-w-0">
            <SegmentRail current={i}
              segments={items.map((it) => (done[keyOf(it)] ?? 0) / Math.max(1, tgt(it)))}
              struck={items.map((it) => !!adj.skipped?.[keyOf(it)])} />
          </div>
          <button onClick={() => setOverview(true)} aria-label="Ver toda la sesión"
            className="h-11 w-11 -mr-2.5 grid place-items-center text-white/60 active:scale-90"><ListChecks size={20} /></button>
        </div>
        <div className="flex items-center justify-between mt-1 text-[0.62rem] font-bold tabular-nums">
          <span className="text-white/45">Sem {week} · paso {i + 1} de {items.length}</span>
          <SessionClock from={startedAt} />
        </div>
      </div>

      {overview && (
        <OverviewSheet items={items} week={week} done={done} current={i} tgt={tgt} adj={adj} left={left}
          onSumar={onSumar ? () => { setOverview(false); onSumar() } : undefined}
          onPick={(idx) => { goTo(idx); setOverview(false) }} onClose={() => setOverview(false)}
          onEnd={() => { setOverview(false); setSheet('end') }} />
      )}

      {/* PR toast — the kg count up so a record feels like it lands */}
      {pr && (
        <div className="mx-4 mb-2 rounded-card border border-gold/50 bg-gold/[0.14] px-3 py-2 flex items-center gap-2 animate-[pop_.3s_ease]">
          <Trophy size={16} className="text-gold shrink-0" />
          <span className="text-gold font-bold text-sm">
            ¡Récord! {pr.lift}: <NumberTicker value={pr.kg} decimals={pr.kg % 1 ? 1 : 0} className="font-black" /> kg × {pr.reps}
            {reserva && <span className="block text-white/60 font-normal text-[0.7rem]">Lo guardamos. Se publica en la tabla cuando tu cuota esté al día.</span>}
          </span>
        </div>
      )}

      {backRibbon && !pr && (
        <div className="mx-4 mb-2 rounded-card border border-white/12 bg-white/[0.06] px-3 py-2 text-white/70 text-xs font-bold
          animate-[pop_.3s_ease] motion-reduce:animate-none">
          Seguimos donde estabas: {item.type === 'single' ? item.ex.name : item.type === 'circuit' ? item.block.title : 'la entrada en calor'}
          {item.type !== 'warmup' && <> · serie {Math.min(doneCount + 1, target)}</>}
        </div>
      )}

      <div ref={bodyRef} className="flex-1 overflow-y-auto px-5" data-sheet-lock>
        {/* Autorregulación, asked once at the top of the session: how you arrived
            decides how hard today should feel. It never rewrites the plan — it gives
            the member a cue and travels to the coach with the session note. */}
        {!simple && i === 0 && (
          readyAsked
            ? readiness && <ReadinessCue r={readiness} />
            : <ReadinessAsk onPick={(r) => { setReadiness(r); setReadyAsked(true); try { navigator.vibrate?.(10) } catch { /* no-op */ } }}
                onSkip={() => setReadyAsked(true)} />
        )}
        {/* the cut: a gold light crosses in the direction of travel, once per step */}
        <div key={`wipe-${i}`} className={`step-wipe ${dir < 0 ? 'step-wipe--back' : ''}`} aria-hidden />
        <div key={i} className={dir < 0 ? 'step-in-back' : 'step-in-fwd'}>
        {skippedWhy && (
          <div className="adj-banner mb-3 rounded-card border border-white/12 bg-white/[0.05] px-3 py-2 flex items-center gap-2.5">
            <CircleSlash size={16} className="text-white/50 shrink-0" />
            <span className="flex-1 min-w-0 text-xs font-bold text-white/70">Marcado como no hecho · {REASON_LABEL[skippedWhy].toLowerCase()}</span>
            <button onClick={unskip} className="press shrink-0 min-h-[36px] px-3 rounded-full bg-gold/15 border border-gold/40 text-gold text-xs font-black">Hacerlo igual</button>
          </div>
        )}
        {item.type === 'single'
          ? <SingleView ex={item.ex} dayId={item.ex.fromDay?.id ?? day.id} dayLabel={item.ex.fromDay?.label.replace('Día', 'DÍA') ?? day.label} section={item.section}
              pair={(() => { const pi = partnerIdx(item); const p = pi >= 0 ? items[pi] : undefined
                return p?.type === 'single' ? { pos: pairIds![0] === item.ex.id ? 'A1' : 'A2', partner: liftName(p.ex) || p.ex.name } as const : undefined })()} week={week} done={doneCount} target={target} base={base} flash={flash} simple={simple} onEdit={() => setActualRev((n) => n + 1)}
              swap={swap} onSwap={() => openSwap(item.ex)} onSwapNumbers={swapNumbers}
              onChange={changeSets} onClose={cutHere}
              onSets={(n) => setAdj((a) => withExtra(a, key, n - adjustedTarget(base, a, key), base))} />
          : item.type === 'warmup'
            ? <WarmupView text={item.text} parts={(day as MergedDay).warmParts} />
            : <CircuitView swaps={adj.swaps} onSwapNumbers={circuitSwapNumbers} onSwapEx={simple ? undefined : openSwap} block={item.block} dayId={day.id} dayLabel={day.label} noteId={`${day.id}-${item.block.tag}${item.dup > 1 ? `-${item.dup}` : ''}`} week={week} round={doneCount} rounds={target} base={base} flash={flash} timed={isTimed} simple={simple} onEdit={() => setActualRev((n) => n + 1)}
                onChange={changeSets} onClose={cutHere} />}
        </div>

        {/* the long way back, for a slip noticed later than the chip lasts */}
        {item.type !== 'warmup' && doneCount > 0 && (
          <button onClick={() => unmark(key)}
            className="press mt-1 min-h-[44px] -ml-2 px-2 flex items-center gap-2 text-white/55 text-sm font-bold">
            <Undo2 size={16} className="text-gold/70" /> {isTimed ? 'Desmarcar el bloque' : `Desmarcar la última ${markWord}`}
          </button>
        )}

        {item.type !== 'warmup' && !isTimed && <div className="mt-4"><RestTimer startSignal={restSignal} /></div>}

        {!simple && !swap && item.type === 'single' && singleLoad(item.ex, week) && (() => {
          // this lift's per-side loads across today's items: earlier sets feed the
          // "only add plates" plan; the day max decides if 20s are allowed (DL >50).
          const prior: number[] = []
          let dayMax = 0
          items.forEach((it, k) => {
            if (it.type !== 'single' || it.ex.slug !== item.ex.slug) return
            const l = resolveWeek(it.ex, week).load
            if (l.value == null || !l.perSide) return
            dayMax = Math.max(dayMax, l.value)
            if (k < i) prior.push(l.value)
          })
          // The bar follows the series you're ON, not the sheet: a member working up
          // 100 → 105 → 107,5 edits each series in the ledger and the sleeve reloads
          // itself. Falls back to the prescription for any series they didn't touch.
          const goal = resolveWeek(item.ex, week)
          const presc = seriesTarget(goal, doneCount).kg ?? goal.load.value!
          const live = actualForSet(getActual(item.ex.id), doneCount).kg ?? presc
          const perSeries = live !== presc || !!goal.planKg || (getActual(item.ex.id)?.perSet != null && Object.keys(getActual(item.ex.id)!.perSet!).length > 0)
          return (
            <div className="mt-4 mb-6" data-rev={actualRev}>
              <PlateCalc perSideKg={live} deadlift={isDeadliftName(item.ex.name)}
                priorLoads={prior} dayMaxKg={Math.max(dayMax, live)}
                forLabel={perSeries && target > 1 ? `serie ${Math.min(doneCount + 1, target)}` : undefined} />
            </div>
          )
        })()}

        {/* what's coming: prep the head (and the equipment) for the next station */}
        {!isLast && (
          <div className="mt-4 flex items-center justify-center gap-1.5 text-xs">
            <span className="text-[0.55rem] uppercase tracking-micro font-bold text-white/35">Después</span>
            <ChevronRight size={12} className="text-gold/60 shrink-0" />
            <span className="font-bold text-white/60 truncate max-w-[65%]">{itemLabel(items[i + 1])}</span>
          </div>
        )}
        <div className="h-4" />
      </div>

      <Dock primary={primary} charge={charge} burst={burst} big={simple}
        onBack={i === 0 ? undefined : () => goTo(i - 1)}
        onSkip={item.type !== 'warmup' ? () => setSheet('skip') : !isLast ? skip : undefined}
        skipLabel={item.type === 'warmup' ? 'Saltar la entrada en calor' : 'Saltar este ejercicio'}
        showRest={item.type !== 'warmup' && !isTimed}
        totalKg={totalKg} pulses={pulses} gain={gain}
        undo={undo} onUndo={() => undo && unmark(undo.key)} onUndoGone={() => setUndo(null)} undoMs={UNDO_MS} />

      {/* the adjust sheets — one place, so only one is ever open */}
      <ReasonSheet open={sheet === 'skip'} onClose={() => setSheet(null)}
        kicker={`Paso ${i + 1} de ${items.length}`} title={itemLabel(item)}
        body={doneCount > 0 ? `Ya hiciste ${doneCount} de ${target}. Para cerrar acá, bajá las series con − hasta ${doneCount}.` : undefined}
        secondary={!isLast ? { label: 'Volver más tarde', hint: 'Pasás al siguiente y lo retomás desde la lista de la sesión.', icon: <CornerDownRight size={16} />,
          onClick: () => { setSheet(null); skip() } } : undefined}
        reasons={REASONS.skip} confirm="No lo hago hoy" onConfirm={skipItem} />
      <ReasonSheet open={sheet === 'end'} onClose={() => setSheet(null)}
        kicker="Terminar acá" title={left === 1 ? 'Te queda 1 ejercicio' : `Te quedan ${left} ejercicios`}
        body="Se anotan como no hechos, así tu coach sabe cómo fue de verdad. Lo que ya hiciste cuenta igual."
        reasons={REASONS.end} confirm="Terminar la sesión" onConfirm={endHere} />
      {swapEx && (
        <SwapSheet open={sheet === 'swap'} onClose={() => setSheet(null)}
          original={liftName(swapEx) || swapEx.name} pattern={swapEx.pattern} current={adj.swaps?.[swapEx.id]}
          onPick={pickSwap} onUndo={undoSwap}
          week={weekList} week_n={week} onPickWeek={pickWeek}
          relay={swapEx.inPlaceOf?.name} onUndoRelay={undoRelay} />
      )}
    </div>
  )
}

function unitsOf(it: Item, week: number): number {
  if (it.type === 'warmup') return 1
  if (it.type === 'single') return resolveWeek(it.ex, week).sets ?? 1
  if (it.block.timed) return 1 // HIIT: one "Finalizado", not round-by-round
  return circuitRounds(it.block, week) ?? 1
}

const singleLoad = (ex: ExerciseRow, week: number) => {
  const l = resolveWeek(ex, week).load
  return l.value != null && l.perSide
}

/** The tempo the coach wrote for this lift ("3:1:0"), if any. */
const tempoOf = (ex: ExerciseRow): string | null =>
  ex.techniques.find((t): t is Extract<typeof t, { type: 'tempo' }> => t.type === 'tempo')?.value ?? null

// How long you've been training. Sessions drift — you talk, a machine is busy,
// you scroll — and nothing on screen used to say it. Elapsed time is also what
// makes the density number at the end (kg per minute) mean anything.
function SessionClock({ from }: { from: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const iv = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(iv)
  }, [])
  const s = Math.max(0, Math.floor((now - from) / 1000))
  return (
    <span className="flex items-center gap-1 text-white/45" aria-label={`Llevás ${Math.floor(s / 60)} minutos`}>
      <Timer size={12} className="text-gold/70" />
      {String(Math.floor(s / 60)).padStart(2, '0')}:{String(s % 60).padStart(2, '0')}
    </span>
  )
}

const READY_CUE: Record<Readiness, string> = {
  alta: 'Buen día para ir por la carga de arriba del rango. Técnica primero, siempre.',
  media: 'Seguí el plan tal cual está. La constancia gana más que los días heroicos.',
  baja: 'Vení tranquilo: bajá un poco la carga y mantené las series. Entrenar hoy ya suma.',
}

// One question, three taps, once per sesión. Autorregulación is standard S&C
// practice and the coach reads the answer next to the session note.
function ReadinessAsk({ onPick, onSkip }: { onPick: (r: Readiness) => void; onSkip: () => void }) {
  const opts: Readiness[] = ['alta', 'media', 'baja']
  return (
    <div className="rounded-card glass p-4 mb-4">
      <div className="flex items-center gap-2 mb-2 -mt-2">
        <HeartPulse size={16} className="text-gold shrink-0" />
        <p className="flex-1 min-w-0 text-white text-sm font-bold">¿Cómo llegás hoy?</p>
        <button onClick={onSkip} className="-mr-2 shrink-0 whitespace-nowrap min-h-[44px] px-2 text-white/55 text-xs font-bold">Ahora no</button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {opts.map((r) => (
          <button key={r} onClick={() => onPick(r)}
            className="min-h-[44px] rounded-full border border-white/12 bg-white/5 text-white/85 text-[min(.875rem,4vw)] font-black
              active:scale-95 active:border-gold/50">
            {READINESS_LABEL[r]}
          </button>
        ))}
      </div>
    </div>
  )
}

function ReadinessCue({ r }: { r: Readiness }) {
  return (
    <div className="rounded-card border border-gold/25 bg-gold/[0.07] p-3 mb-4 flex gap-2.5">
      <HeartPulse size={15} className="text-gold shrink-0 mt-0.5" />
      <p className="text-white/85 text-sm leading-snug">
        <b className="text-gold">{READINESS_LABEL[r]}.</b> {READY_CUE[r]}
      </p>
    </div>
  )
}

/**
 * The series ledger — one editable row per SERIES.
 *
 * A big lift written "4X1+3X3" is one row in the coach's sheet but four different
 * efforts: 1 rep at the top weight, then three triples, usually at three different
 * loads. The old screen offered a single "Ajustar lo que hiciste" for the whole
 * block, so a member who worked up 100 → 105 → 107,5 could only record one number
 * and the other three series were a fiction. Here every series carries its own kg
 * and reps, prefilled with what the coach prescribed for THAT series.
 *
 * It replaces the dot row for these lifts (the dots are still the completion state:
 * rows before `done` are ticked, the row at `done` is the one you're on), and it
 * replaces the exercise-level adjust field, which cannot express four numbers.
 * The rows and the save live in useSeriesLog, shared with the paired Big Ones
 * (SeriesCells).
 */
function SetLedger({ ex, dayId, dayLabel, week, count, planCount, done, flash, readOnly = false, onEdit, onChange, onClose }: {
  ex: ExerciseRow; dayId: string; dayLabel: string; week: number
  count: number; planCount: number; done: number; flash: number; readOnly?: boolean; onEdit?: () => void
  onChange: (delta: number) => void; onClose: (reason: AdjustReason) => void
}) {
  const { r, rows, open, setOpen, sheet } = useSeriesLog({ ex, dayId, dayLabel, week, count, onEdit })
  const perSide = r.load.perSide
  const fmtN = (n: number) => n.toLocaleString('es-AR')

  return (
    /* NO `key={rev}` here: remounting on every save reset `open` to null, so the
       series' steppers slammed shut after a single ± tap and a member working up
       5 kg had to reopen the row four times. The state bump alone re-renders and
       `stored` is re-read on that render. */
    <div className="mt-5">
      <div className="flex items-baseline justify-between mb-2">
        <span className="kicker">Tus series</span>
        {!readOnly && <span className="text-[0.58rem] text-white/35 font-bold">tocá una para editarla</span>}
      </div>
      {!readOnly && <div className="-mt-1 mb-2.5"><SeriesStepper n={count} planN={planCount} done={done} onChange={onChange} onClose={onClose} /></div>}
      <div className="space-y-1.5">
        {rows.map(({ i, kg, reps, plan, prev, edited }) => {
          const complete = i < done
          const current = i === done
          // the ghost: what THIS series was last time, and how today compares
          const delta = prev?.kg != null && kg != null ? Math.round((kg - prev.kg) * 100) / 100 : null
          return (
            <div key={i}
              className={`rounded-card border transition ${complete ? 'border-gold/30 bg-gold/[0.07]' : current ? 'border-gold/50 bg-gold/[0.10]' : i >= planCount ? 'ledger-add border-gold/35 bg-white/[0.02]' : 'border-white/10 bg-white/[0.03]'} ${i === flash ? 'dot-pop' : ''} ${i >= planCount ? 'ledger-row--extra' : ''}`}>
              <button onClick={() => !readOnly && setOpen(open === i ? null : i)}
                disabled={readOnly}
                aria-label={`Serie ${i + 1}`} aria-expanded={open === i}
                className="w-full min-h-[52px] flex items-center gap-3 px-3 py-2 text-left">
                <span className={`h-8 w-8 shrink-0 grid place-items-center rounded-full border-2 font-black text-xs
                  ${complete ? 'bg-gold border-gold text-ink' : current ? 'border-gold text-gold' : 'border-white/20 text-white/40'}`}>
                  {complete ? <Check size={15} /> : i + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="font-black text-white tabular-nums flex items-baseline gap-1.5 flex-wrap">
                    {reps != null ? <Fix plan={edited ? plan.reps : null} did={reps} unit="reps" delta={false} /> : '—'}
                    {kg != null && <><span className="text-white/30">·</span><Fix plan={edited ? plan.kg : null} did={kg} unit={perSide ? 'kg/lado' : 'kg'} delta={false} className={edited ? '' : 'text-gold'} /></>}
                  </div>
                  {/* la sombra: this series, last time — the number to beat, on the
                      row where they'll type today's. Silent when nothing changed. */}
                  {prev && (prev.kg != null || prev.reps != null) && (
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[0.62rem] text-white/30 tabular-nums truncate">
                        antes {prev.kg != null ? `${fmtN(prev.kg)} kg` : '—'}{prev.reps != null ? ` × ${fmtN(prev.reps)}` : ''}
                      </span>
                      {delta != null && delta !== 0 && (
                        <span className={`shrink-0 rounded-chip px-1.5 py-px text-[0.55rem] font-black tabular-nums
                          ${delta > 0 ? 'bg-gold/15 text-gold' : 'bg-white/8 text-white/45'}`}>
                          {delta > 0 ? '+' : '−'}{fmtN(Math.abs(delta))}
                        </span>
                      )}
                    </div>
                  )}
                  {current && <div className="text-[0.55rem] uppercase tracking-micro font-black text-gold">Acá vas</div>}
                </div>
                {!readOnly && (
                  edited
                    ? <span className="shrink-0 text-[0.55rem] uppercase tracking-micro font-black text-gold/90">Tuyo</span>
                    : i >= planCount
                      ? <span className="shrink-0 text-gold" aria-label="Serie extra"><Plus size={15} strokeWidth={3} /></span>
                      : <SlidersHorizontal size={15} className="shrink-0 text-white/30" />
                )}
              </button>
            </div>
          )
        })}
      </div>
      {!readOnly && (
        <p className="text-[0.62rem] text-white/40 mt-2">
          Cada serie va con su peso y sus reps. Lo que cambies queda en tu planilla y lo ve el coach.
        </p>
      )}
      {sheet}
    </div>
  )
}

// Per-exercise observación (e.g. "no pude terminar", "bajé el peso"). Saved to Seguimiento.
function NoteField({ id, dayId, name, dayLabel, ex, week }: {
  id: string; dayId: string; name?: string; dayLabel?: string
  /** when it's one lift's note, it also hangs on that lift in the coach's sheet */
  ex?: ExerciseRow; week?: number
}) {
  const [open, setOpen] = useState(() => !!getNote(id))
  const [text, setText] = useState(() => getNote(id))
  const textRef = useRef(text)
  textRef.current = text
  const syncedRef = useRef(text) // last value sent to the coach (outbox)

  // The screen can lock (and iOS can kill the page) mid-sentence. Keep the text
  // locally on a short debounce so nothing is lost, and do the coach-facing save
  // when they leave the field or the app goes to the background — once, not once
  // per keystroke (every saveNote queues an outbox write).
  useEffect(() => {
    const t = window.setTimeout(() => saveNoteDraft(id, textRef.current), 400)
    return () => window.clearTimeout(t)
  }, [text, id])

  const commit = () => {
    if (textRef.current === syncedRef.current) return
    syncedRef.current = textRef.current
    saveNote(id, dayId, textRef.current, { exName: name, dayLabel })
    if (ex && week != null) commitComment(ex, week, textRef.current)
  }
  const commitRef = useRef(commit)
  commitRef.current = commit

  useEffect(() => {
    const flush = () => commitRef.current()
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    // `pagehide` is the reliable teardown hook on iOS — `beforeunload` often never fires
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onHide)
      flush() // leaving the exercise saves too
    }
  }, [])

  if (!open) {
    return (
      <button onClick={() => setOpen(true)}
        className="mt-3 min-h-[44px] -ml-2 px-2 flex items-center gap-2 text-white/55 text-sm font-bold active:scale-95">
        <MessageSquarePlus size={16} className="text-gold/70" /> Agregar observación
      </button>
    )
  }
  return (
    <div className="mt-5">
      <div className="kicker mb-1.5">Tu observación (la ve el coach)</div>
      <textarea value={text} rows={2} onChange={(e) => setText(e.target.value)} onBlur={commit}
        placeholder="Ej: no pude terminar la última serie / bajé a 25 kg / molestó el hombro"
        className="w-full rounded-card bg-white/5 border border-white/10 p-3 text-white text-sm placeholder:text-white/30 focus:border-gold/40 outline-none resize-none" />
    </div>
  )
}


// The day's entrada en calor as the opening step. Split the "A + B + C" line the
// coach writes into a short checklist so it reads clearly before the first lift.
function WarmupView({ text, parts: tagged }: { text: string; parts?: Array<{ text: string; from?: string }> }) {
  const parts = tagged ? tagged.flatMap((t) => splitWarmup(t.text)) : splitWarmup(text)
  const fromOf = (i: number) => tagged?.flatMap((t) => splitWarmup(t.text).map(() => t.from))[i]
  return (
    <>
      <div className="kicker flex items-center gap-1.5"><Flame size={13} className="text-gold" /> Entrada en calor</div>
      <h1 className="heading ent-title text-white mt-1 mb-1">Calentamiento</h1>
      <p className="text-white/50 text-sm mb-4">Activá antes de la primera serie. Hacelo completo, sin apuro.</p>
      <div className="space-y-2">
        {(parts.length ? parts : [text]).map((p, i) => (
          <div key={i} className="flex items-center gap-3 rounded-card bg-white/[0.04] border border-white/10 p-3">
            {parts.length > 1 && <span className="text-gold/70 font-black text-sm w-3 shrink-0">{i + 1}</span>}
            <div className="flex-1 text-white/85 text-sm leading-snug">{p}</div>
            {fromOf(i) && <span className="pull-tag shrink-0">{fromOf(i)}</span>}
          </div>
        ))}
      </div>
    </>
  )
}

/**
 * Can this exercise beat the member's own mark today, and how close are they to the
 * series that would do it? Returns the charge (0→1) the primary button fills with,
 * and how many series are left before the record is on the line.
 *
 * The charge tracks progress through the lift; the record itself can land on ANY
 * series (see `captureRecord`), so there is never a charged button on a set that
 * can't set anything, and the ring fills as the lift is worked through.
 */
/** The same rule `landRecord` applies: more kilos, or the same kilos for more reps.
 *  Matching a mark used to light the whole "Récord en esta serie" and then nothing
 *  happened, on every remaining series of a lift whose record had just landed. */
export function beatsMark(kg: number, reps: number, prev: { kg: number; reps: number }): boolean {
  return kg > prev.kg || (kg === prev.kg && reps > prev.reps)
}
const dayReps = (r: ReturnType<typeof resolveWeek>): number => (r.plan?.length ? Math.max(...r.plan) : r.reps ?? 0)

function prCharge(ex: ExerciseRow, week: number, done: number, target: number): { pct: number; left: number } | null {
  const lift = matchRecordLift(ex.name)
  const gender = getGender()
  if (!lift || !gender || target <= 0) return null
  const r = resolveWeek(ex, week)
  const prev = bestOf(getMyRecords().filter((e) => e.lift === lift && e.gender === gender), getClientName() ?? 'Vos')
  if (!prev || prev.kg <= 0) return null
  // the heaviest they've logged today, else the closing series' own edit, else the
  // prescription — a lift with no prescribed kg still charges once they log one
  const act = getActual(ex.id)
  const used = topSet(act)?.kg ?? actualForSet(act, target - 1).kg ?? r.load.value
  if (used == null) return null
  const today = recordTotal(lift, used, r.load.perSide, detectImpl(ex.name) === 'barbell')
  if (!beatsMark(today, topSet(act)?.reps ?? dayReps(r), prev)) return null // not a record day for this lift — no charge
  return { pct: Math.min(1, done / target), left: Math.max(0, target - done) }
}

// How close today's prescription is to the member's own record for this lift —
// a quiet motivator ("estás al 87%"), gold call-out when today can beat it.
function PrProximity({ ex, week }: { ex: ExerciseRow; week: number }) {
  const lift = matchRecordLift(ex.name)
  const gender = getGender()
  const r = resolveWeek(ex, week)
  if (!lift || !gender || r.load.value == null) return null
  const prev = bestOf(getMyRecords().filter((e) => e.lift === lift && e.gender === gender), getClientName() ?? 'Vos')
  if (!prev || prev.kg <= 0) return null
  const today = recordTotal(lift, r.load.value, r.load.perSide, detectImpl(ex.name) === 'barbell')
  if (today <= 0) return null
  const pct = Math.min(100, Math.round((today / prev.kg) * 100))
  const atPr = beatsMark(today, dayReps(r), prev)
  const kg = (n: number) => n.toLocaleString('es-AR')
  return (
    <div className="mt-3">
      <div className="flex items-baseline justify-between gap-2 text-[0.6rem] font-bold">
        <span className="uppercase tracking-micro text-white/40">Hoy vs tu récord</span>
        <span className={atPr ? 'text-gold' : 'text-white/50'}>
          {atPr ? `¡Podés superar tus ${kg(prev.kg)} kg!` : today === prev.kg ? `Igual a tu marca: ${kg(prev.kg)} kg × ${prev.reps}` : `${pct}% de ${kg(prev.kg)} kg`}
        </span>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
        <div className={`pr-fill h-full rounded-full ${atPr ? 'bg-gold-fill' : 'bg-gold/60'}`}
          style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

function SingleView({ ex, dayId, dayLabel, section, week, done, target, base, flash, simple, onEdit, swap, onSwap, onSwapNumbers, onChange, onClose, onSets, pair }: {
  ex: ExerciseRow; dayId: string; dayLabel: string; section: SectionTag; week: number; done: number; target: number; flash: number; simple?: boolean
  /** superserie with another Big One: which one this is, and who comes next */
  pair?: { pos: 'A1' | 'A2'; partner: string }
  /** the planned series count (target = base ± the member's adjustments) */
  base: number
  /** fired when a series is logged, so the screen's plate diagram reloads at once */
  onEdit?: () => void
  swap?: Swap; onSwap: () => void; onSwapNumbers: (kg: number | null, reps: number | null) => void
  onChange: (delta: number) => void; onClose: (reason: AdjustReason) => void
  /** the drum sheet changed the series count — the rail follows */
  onSets: (n: number) => void
}) {
  // non-linear weeks (e.g. "4X1+3X3") carry a per-series rep plan — show the reps
  // for each series and mark the current one so it's trainable, not just raw text.
  const r = resolveWeek(ex, week)
  const plan = r.plan
  // series that are NOT interchangeable: a per-series rep plan ("4X1+3X3"), or the
  // day's main lift over several series — those are the ones members work up on.
  const ledger = !swap && section !== 'ramp' && target > 1 && ((plan != null && plan.length > 1) || section === 'big')
  const canAdjust = !simple && section !== 'ramp'
  const fmtN = (n: number) => n.toLocaleString('es-AR')
  return (
    <>
      <div className="flex items-start gap-2">
        <div className="kicker flex-1 min-w-0 pt-1">
          {swap
            ? <>Cambio · en lugar de <span className="text-white/60">{liftName(ex) || ex.name}</span></>
            : <>{pair ? `Superserie · ${pair.pos}` : SECTION_LABEL[section]}{r.substitution ? (ex.swappedFrom ? ` · en lugar de ${ex.swappedFrom}` : ' · variante de esta semana') : ''}</>}
          {ex.fromDay && <span className="pull-tag ml-2 align-middle">De {ex.fromDay.label}</span>}
          {ex.inPlaceOf && !swap && <div className="relay-out mt-1 normal-case tracking-normal text-[0.7rem] font-bold text-white/45">en lugar de <s className="decoration-white/35">{ex.inPlaceOf.name}</s></div>}
        </div>
        {canAdjust && (
          <button onClick={onSwap} aria-label={swap ? 'Cambiar o volver al ejercicio del plan' : 'Cambiar ejercicio'}
            className={`swap-chip press shrink-0 mt-px min-h-[36px] px-3 rounded-full border text-xs font-bold flex items-center gap-1.5
              ${swap ? 'border-gold/50 bg-gold/12 text-gold' : 'border-white/12 text-white/55'}`}>
            <ArrowLeftRight size={13} /> {swap || ex.inPlaceOf ? 'Cambiado' : 'Cambiar'}
          </button>
        )}
      </div>
      {swap
        ? <h1 key={swap.name} className="swap-title heading ent-title text-white mt-1 mb-1">{swap.name}</h1>
        : <h1 className="heading ent-title text-white mt-1 mb-1"><LiftName ex={ex} /></h1>}
      {pair && (
        <div className="pull-pair mt-1 mb-2 flex items-center gap-2 text-xs font-bold text-white/65">
          <Repeat size={13} className="text-gold shrink-0" />
          <span>Una serie de cada uno: después de esta, <b className="text-white">{pair.partner}</b>.</span>
        </div>
      )}
      <div className="text-gold text-lg font-black">
        {swap
          ? <>{setsReps(ex, week)} · {swap.kg != null ? `${fmtN(swap.kg)} kg` : <span className="text-white/45">tu peso</span>}</>
          : <>{setsReps(ex, week)} · {loadText(ex, week)}</>}
      </div>
      {!swap && plan && plan.length > 1 && (
        <div className="text-white/60 text-sm font-bold mt-1">
          {plan.length} series · reps {plan.join(' · ')}
        </div>
      )}
      {!simple && section !== 'ramp' && <div><LastTime key={swap?.name ?? ex.id} ex={swap ? { id: '', name: swap.name } : ex} /></div>}
      {!simple && !swap && section !== 'ramp' && <PrProximity ex={ex} week={week} />}
      {!simple && !swap && <TechniqueChips ex={ex} week={week} />}
      {!swap && section !== 'ramp' && <SheetSays ex={ex} week={week} className="mt-2" />}
      <div className="mt-4 h-36"><AnimatedExercise key={swap?.name ?? ex.name} name={swap?.name ?? ex.name} pattern={ex.pattern} /></div>
      {/* the coach prescribed a tempo — make it followable instead of a dead chip */}
      {!simple && tempoOf(ex) && <div className="mt-4"><TempoPacer value={tempoOf(ex)!} /></div>}
      {/* A lift whose series differ from each other (a per-series rep plan, or any
          multi-series Big One) gets the editable ledger: one row per series, each
          with its own load. Everything else keeps the compact dot row + the single
          exercise-level adjust field — four identical rows of 10 reps would be
          noise, and that field can still write back to the coach's cell. */}
      {ledger
        ? <SetLedger ex={ex} dayId={dayId} dayLabel={dayLabel} week={week} count={target} planCount={base} done={done} flash={flash} readOnly={simple} onEdit={onEdit}
            onChange={onChange} onClose={onClose} />
        : <SeriesStrip n={target} planN={base} done={done} flash={flash} readOnly={!canAdjust}
            label={!swap && plan && plan.length > 1 ? (s) => `${plan[s] ?? plan[plan.length - 1] ?? ''}` : undefined}
            onChange={onChange} onClose={onClose} />}
      {!simple && <NoteField id={ex.id} dayId={dayId} name={ex.name} dayLabel={dayLabel} ex={ex} week={week} />}
      {/* let members log their real weight/reps — including accessories with no
          prescribed load (dumbbell curls, machine work, bodyweight + lastre) */}
      {!simple && section !== 'ramp' && !ledger && (swap
        ? <SwapDidField swap={swap} plan={{ kg: null, reps: r.reps, sets: null }} week={week} original={liftName(ex) || ex.name} onSave={onSwapNumbers} />
        : <DidField ex={ex} dayId={dayId} dayLabel={dayLabel} week={week} onSets={onSets} />)}
    </>
  )
}

/** What the member moved on the substitute lift — the same drum sheet, no plan kg
 *  (the coach never prescribed this lift), saved into the swap's note line. */
function SwapDidField({ swap, plan, week, original, onSave }: {
  swap: Swap; plan: { kg: null; reps: number | null; sets: null }; week: number; original: string
  onSave: (kg: number | null, reps: number | null) => void
}) {
  const [open, setOpen] = useState(false)
  const fmtN = (n: number) => n.toLocaleString('es-AR')
  const logged = swap.kg != null || swap.reps != null
  return (
    <>
      <button onClick={() => setOpen(true)}
        className={`press w-full text-left rounded-card border px-3 py-2.5 flex items-center gap-3 mt-3
          ${logged ? 'border-gold/25 bg-gold/[0.06]' : 'border-white/10 bg-white/[0.03]'}`}>
        <div className="flex-1 min-w-0">
          <span className="did-seal">En lugar de {original}</span>
          <div className="mt-1 font-black text-white tabular-nums">
            {logged
              ? <>{swap.kg != null ? <span className="text-gold">{fmtN(swap.kg)} kg</span> : '—'}{swap.reps != null && <span className="text-white/70"> × {fmtN(swap.reps)}</span>}</>
              : <span className="text-white/55 text-sm font-bold">Anotá el peso que usaste</span>}
          </div>
        </div>
        <SlidersHorizontal size={15} className="shrink-0 text-white/40" />
      </button>
      <DidSheet open={open} onClose={() => setOpen(false)} kicker={`Cambio · Semana ${week}`} title={swap.name}
        // kg starts at 0 (not null) so the weight drum shows even though the coach
        // never prescribed a load for this lift; a 0 left untouched means "no weight"
        plan={plan} initial={{ kg: swap.kg ?? 0, reps: swap.reps ?? plan.reps, sets: null }}
        perSide={false} showSets={false} hideWhy initialComment="" onSave={(v) => onSave(v.kg ? v.kg : null, v.reps)} />
    </>
  )
}

function CircuitView({ block, dayId, dayLabel, noteId, week, round, rounds, base, flash, timed, simple, onChange, onClose, onEdit, swaps, onSwapEx, onSwapNumbers }: {
  /** a series was logged: the screen's running total follows */
  onEdit?: () => void
  swaps?: SessionAdjust['swaps']
  onSwapNumbers: (ex: ExerciseRow, kg: number | null, reps: number | null) => void
  /** ⇄ on one row: change just that exercise of the circuit */
  onSwapEx?: (ex: ExerciseRow) => void
  block: Block; dayId: string; dayLabel: string; noteId: string; week: number; round: number; rounds: number; base: number; flash: number; timed: boolean; simple?: boolean
  onChange: (delta: number) => void; onClose: (reason: AdjustReason) => void
}) {
  const g = groupInfo(block)
  const word = g.roundWord === 'series' ? 'Serie' : 'Vuelta'
  const seriesCount = circuitRounds(block, week) ?? rounds // real series (timed completion is single)
  // same rule as a single lift's ledger: the main work, or a lift whose series differ
  // from each other, is written down series by series
  const bySeries = (ex: ExerciseRow) => !simple && !timed && rounds > 1
    && (block.tag === 'big' || (resolveWeek(ex, week).plan?.length ?? 0) > 1)
  const pair = !simple && !timed && rounds > 1 && block.tag === 'big'
  const intro = block.tag === 'big'
    ? `Una serie de cada ejercicio, alternando. Descansá entre series.${pair ? ' Tocá cualquiera para anotar lo que hiciste.' : ''}`
    : 'Hacé una serie de cada ejercicio, una atrás de otra. La pausa, al terminar la vuelta.'
  return (
    <>
      <div className="flex items-center gap-2 kicker"><Repeat size={13} /> {block.title} · {g.text}</div>
      {timed
        ? <h1 className="heading ent-title text-white mt-1 mb-1">{seriesCount} {seriesCount === 1 ? 'serie' : 'series'} por tiempo</h1>
        : <h1 className="heading ent-title text-white mt-1 mb-1">{word} {Math.min(round + 1, rounds)} <span className="text-white/30">/ {rounds}</span></h1>}
      {!timed && <p className="text-white/50 text-sm mb-4">{intro}</p>}

      {timed && (
        <div className="rounded-card border border-gold/30 bg-gold/[0.08] p-3 my-3 flex gap-2.5">
          <Megaphone size={16} className="text-gold shrink-0 mt-0.5" />
          <p className="text-white/85 text-sm leading-snug">Pedile al entrenador que arranque el programa de HIIT. Cuando termines, tocá <b className="text-gold">Finalizado</b>.</p>
        </div>
      )}

      <div className="cq space-y-2">
        {block.exercises.map((ex, idx) => {
          const sw = swaps?.[ex.id]
          const was = sw ? (liftName(ex) || ex.name) : ex.inPlaceOf?.name
          return (
          <div key={ex.id} className={`rounded-card border p-2.5 ${was ? 'relay-card bg-gold/[0.05] border-gold/30' : 'bg-white/[0.04] border-white/10'}`}>
            <div className="flex items-center gap-3">
              <span className="text-gold/70 font-black text-sm w-3 shrink-0">{idx + 1}</span>
              <span className="ex-thumb"><AnimatedExercise key={sw?.name ?? ex.name} name={sw?.name ?? ex.name} pattern={ex.pattern} size="thumb" /></span>
              <div className="flex-1 min-w-0">
                {was && <div key={`w${sw?.name ?? ''}`} className="relay-out text-[0.62rem] text-white/40 truncate"><s className="decoration-white/35">{was}</s></div>}
                <div key={sw?.name ?? ex.id} className={`flex items-start gap-1.5 min-w-0 ${was ? 'relay-in' : ''}`}>
                  <span className="font-bold text-white text-sm leading-tight line-clamp-2 min-w-0">{sw?.name ?? <LiftName ex={ex} />}</span>
                  {ex.fromDay && <span className="pull-tag shrink-0">{ex.fromDay.label}</span>}
                </div>
                <div className="text-xs text-white/55">{sw ? <span className="text-white/40">tu peso</span> : <>{repsCol(ex, week)}{loadText(ex, week) !== '—' ? ` · ${loadText(ex, week)}` : ''}</>}</div>
              </div>
              {onSwapEx && !timed && (
                <button onClick={() => onSwapEx(ex)} aria-label={`Cambiar ${sw?.name ?? liftName(ex)}`}
                  className={`swap-knob press shrink-0 h-11 w-11 grid place-items-center rounded-full border
                    ${was ? 'border-gold/60 bg-gold/15 text-gold' : 'border-white/12 bg-black/20 text-white/55'}`}>
                  <ArrowLeftRight size={16} />
                </button>
              )}
            </div>
            {/* accessories in a superset/circuit can now record the weight they used */}
            {sw
              ? <SwapDidField swap={sw} plan={{ kg: null, reps: resolveWeek(ex, week).reps, sets: null }} week={week} original={liftName(ex) || ex.name} onSave={(kg, reps) => onSwapNumbers(ex, kg, reps)} />
              : bySeries(ex)
                ? <>{!simple && <LastTime ex={ex} inline />}<SeriesCells ex={ex} dayId={ex.fromDay?.id ?? dayId} dayLabel={dayLabel} week={week} count={rounds} planCount={base} done={round} flash={flash} onEdit={onEdit} /></>
                : <DidField ex={ex} dayId={dayId} dayLabel={dayLabel} week={week} showSets={false} compact aside={simple ? undefined : <LastTime ex={ex} inline />} />}
            {!sw && <SheetSays ex={ex} week={week} className="mt-2" />}
            {!sw && pair && tempoOf(ex) && <div className="mt-2"><TempoPacer value={tempoOf(ex)!} /></div>}
          </div>
          )
        })}
      </div>
      {/* the cells above already show the series; the pair keeps only the count */}
      {pair ? <SeriesStepper n={rounds} planN={base} done={round} onChange={onChange} onClose={onClose} />
        : !timed && <SeriesStrip n={rounds} planN={base} done={round} flash={flash} label={(s) => `V${s + 1}`} readOnly={simple} unit="vuelta"
        onChange={onChange} onClose={onClose} />}
      {!simple && <NoteField id={noteId} dayId={dayId} name={block.title} dayLabel={dayLabel} />}
    </>
  )
}

function repsCol(ex: ExerciseRow, week: number): string {
  const r = repsText(ex, week)
  return ex.timeSec != null ? r : `${r} reps`
}

// A day-tab that has a warm-up (or nothing) but no logged exercises.
function EmptyDay({ day, onClose }: { day: RoutineDay; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-40 bg-dark-stage flex flex-col max-w-[448px] mx-auto">
      <div className="flex items-center px-4 pt-[calc(var(--safe-top)+0.75rem)] pb-3">
        <button onClick={onClose} className="p-1.5 text-white/60"><X size={22} /></button>
      </div>
      <div className="flex-1 flex flex-col items-center justify-center px-8 text-center gap-3">
        <h1 className="heading text-2xl text-white">{day.label.replace('DÍA', 'Día')}</h1>
        {day.warmup && <p className="text-white/70 text-sm leading-relaxed">{day.warmup}</p>}
        <p className="text-white/45 text-sm">Este día no tiene ejercicios cargados todavía. Avisale a tu coach.</p>
        <button onClick={onClose} className="btn-glow mt-2 rounded-full bg-gold-fill text-ink font-black uppercase px-8 py-3">Volver</button>
      </div>
    </div>
  )
}

// Circuit keys stay `c-<tag>` for the first circuit of a tag (so members mid-
// session across an app update keep their progress) and gain `-2`, `-3`… only
// for real duplicates, which previously collided into one shared counter.
export function keyOf(it: Item): string {
  if (it.type === 'single') return it.ex.id
  if (it.type === 'warmup') return 'warmup'
  return it.dup > 1 ? `c-${it.block.tag}-${it.dup}` : `c-${it.block.tag}`
}
function itemLabel(it: Item): string {
  return it.type === 'warmup' ? 'Entrada en calor' : it.type === 'single' ? (liftTitle(it.ex) || '—') : it.block.title
}
function itemSub(it: Item, week: number): string {
  if (it.type === 'warmup') return 'Antes de arrancar'
  if (it.type === 'single') { const l = loadText(it.ex, week); return `${setsReps(it.ex, week)}${l !== '—' ? ` · ${l}` : ''}` }
  const r = circuitRounds(it.block, week)
  return `${it.block.exercises.length} ejercicios${r ? ` · ${r} vueltas` : ''}`
}

// See the whole session at a glance (to prep equipment for what's next) and jump
// to any step — WITHOUT leaving Entrenar or losing progress.
function OverviewSheet({ items, week, done, current, tgt, adj, left, onPick, onClose, onEnd, onSumar }: {
  items: Item[]; week: number; done: Record<string, number>; current: number
  tgt: (it: Item) => number; adj: SessionAdjust; left: number
  onPick: (idx: number) => void; onClose: () => void; onEnd: () => void
  onSumar?: () => void
}) {
  return (
    <BottomSheet open onClose={onClose} label="Tu sesión de hoy">
      <div className="px-5 pb-8 pt-1">
        <div className="kicker mb-1">Tu sesión de hoy</div>
        <p className="text-white/45 text-xs mb-3">Mirá lo que viene y preparate. Tocá para saltar a un ejercicio.</p>
        <div className="space-y-1.5">
          {items.map((it, idx) => {
            const k = keyOf(it)
            const complete = (done[k] ?? 0) >= tgt(it)
            const isCur = idx === current
            const skipped = adj.skipped?.[k]
            const sw = it.type === 'single' ? adj.swaps?.[it.ex.id] : undefined
            const delta = it.type === 'warmup' ? 0 : tgt(it) - unitsOf(it, week)
            const sub = skipped ? `No hecho · ${REASON_LABEL[skipped].toLowerCase()}`
              : sw ? `Cambiado por ${sw.name}`
                : `${itemSub(it, week)}${delta > 0 ? ` · +${delta} ${delta === 1 ? 'serie' : 'series'}` : delta < 0 ? ` · ${tgt(it)} de ${unitsOf(it, week)} series` : ''}`
            return (
              <button key={idx} onClick={() => onPick(idx)}
                className={`w-full flex items-center gap-3 rounded-card border p-3 text-left active:scale-[0.99] ${isCur ? 'border-gold/50 bg-gold/[0.10]' : 'border-white/8 bg-white/[0.03]'}`}>
                {skipped ? <CircleSlash size={18} className="text-white/35 shrink-0" />
                  : complete ? <CheckCircle2 size={18} className="text-gold shrink-0" />
                    : sw ? <ArrowLeftRight size={18} className="text-gold/80 shrink-0" />
                      : <Circle size={18} className={`shrink-0 ${isCur ? 'text-gold' : 'text-white/25'}`} />}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`font-bold text-sm truncate min-w-0 ${complete || skipped ? 'text-white/45 line-through' : 'text-white'}`}>{idx + 1}. {itemLabel(it)}</span>
                    {it.type === 'single' && it.ex.fromDay && <span className="pull-tag shrink-0">{it.ex.fromDay.label}</span>}
                  </div>
                  <div className={`text-xs truncate ${sw || delta ? 'text-gold/75' : 'text-white/45'}`}>{sub}</div>
                </div>
                {isCur && <span className="text-[0.55rem] uppercase tracking-micro font-black text-gold shrink-0">Acá vas</span>}
              </button>
            )
          })}
        </div>
        {onSumar && (
          <button onClick={onSumar}
            className="press mt-3 w-full min-h-[52px] rounded-card border border-dashed border-gold/35 text-white font-bold text-sm flex items-center justify-center gap-2">
            <Plus size={16} className="text-gold" /> Sumar de otro día
          </button>
        )}
        {/* closing the day with work left: honest, not hidden — and only offered
            while there IS work left */}
        {left > 0 && (
          <button onClick={onEnd}
            className="press mt-4 w-full min-h-[52px] rounded-full border border-white/15 text-white/75 font-black text-sm flex items-center justify-center gap-2">
            <Flag size={16} /> Terminar acá · {left === 1 ? 'queda 1' : `quedan ${left}`}
          </button>
        )}
      </div>
    </BottomSheet>
  )
}

// rioplatense lines about showing up + finishing (for the shareable finish card)
const COMMIT_QUOTES = [
  'Viniste, la peleaste y la terminaste. Eso es lo que te hace fuerte.',
  'No fue suerte: fue que apareciste. Otro día que sumás.',
  'El que vuelve siempre, gana siempre. Bien ahí por no faltar.',
  'Lo difícil no era el peso, era venir — y viniste.',
  'Cada sesión terminada es una promesa que te cumplís. Seguí así.',
]

/** The Big One as it was done: the top series they logged, else the plan's numbers. */
type BigOneRow = { name: string; detail: string; record: boolean }
/** What the share card may claim: only the Big Ones that were trained. One that was
 *  swapped goes by the substitute's name; one that was skipped isn't there at all. */
export function bigOneRows(rows: ExerciseRow[], week: number, prHits: Set<string>, marked: (exId: string) => number, swaps?: SessionAdjust['swaps']): BigOneRow[] {
  return rows.flatMap((row) => {
    const sw = swaps?.[row.id]
    if (sw) return [{ name: sw.name, detail: sw.kg != null ? `${sw.kg.toLocaleString('es-AR')} kg${sw.reps != null ? ` × ${sw.reps}` : ''}` : sw.reps != null ? `${sw.reps} reps` : '', record: false }]
    return marked(row.id) > 0 ? [bigOneRow(row, week, prHits)] : []
  })
}
function bigOneRow(row: ExerciseRow, week: number, prHits: Set<string>): BigOneRow {
  const ex = liftOfWeek(row, week)
  const r = resolveWeek(ex, week)
  const act = topSet(getActual(ex.id))
  if (act?.kg != null) {
    const n = act.reps ?? r.reps
    return { name: liftTitle(ex), detail: `${act.kg.toLocaleString('es-AR')} kg${r.load.perSide ? '/lado' : ''}${n != null ? ` × ${n}` : ''}`, record: prHits.has(ex.id) }
  }
  const reps = r.reps != null ? `${r.reps}` : (r.plan?.length ? r.plan.join('·') : '')
  const detail = r.load.value != null
    ? `${r.load.value.toLocaleString('es-AR')} kg${r.load.perSide ? '/lado' : ''}${reps ? ` × ${reps}` : ''}`
    : setsReps(ex, week)
  return { name: liftTitle(ex), detail, record: prHits.has(ex.id) }
}

function idToCard(id: string, gender: 'M' | 'F', cat: never, records: ReturnType<typeof getMyRecords>, name: string): ShareData | null {
  if (id.startsWith('str:')) {
    const [, lift, tier] = id.split(':')
    const thr = strengthThresholds(lift, gender, cat); if (!thr) return null
    const dom = lift === 'dominadas'
    const val = thr[tier as 'bronce' | 'plata' | 'oro']
    const sm = strengthMedals(records, gender, cat).find((m) => m.lift === lift)
    const kg = (n: number) => n.toLocaleString('es-AR')
    const nextText = sm?.nextTier ? `${TIER_LABEL[sm.nextTier]} · ${dom ? '+' : ''}${kg(sm.nextAt!)} kg${dom ? ' lastre' : ''}` : undefined
    return { kind: 'medal', name, tier: tier as Tier, lift: liftLabel(lift), thresholdText: dom ? `+${kg(val)} kg de lastre` : `${kg(val)} kg`, category: wcLabel(cat), nextText }
  }
  if (id.startsWith('streak:')) { const n = +id.split(':')[1]; return { kind: 'medal', name, tier: STREAK_LADDER.find((s) => s.n === n)?.tier, lift: 'Racha', thresholdText: `${n} semanas seguidas` } }
  if (id.startsWith('sessions:')) { const n = +id.split(':')[1]; return { kind: 'medal', name, tier: SESSION_LADDER.find((s) => s.n === n)?.tier, lift: 'Entrenamientos', thresholdText: `${n} entrenamientos` } }
  return null
}

// New medals earned this session → unlock cards (ladders last, capped so it never floods).
function computeUnlockCards(): ShareData[] {
  const gender = getGender(); if (!gender) return []
  const cat = (weightClass(gender, getBodyweight())?.key ?? defaultCat(gender)) as never
  const records = getMyRecords()
  const earned = earnedMedalIds(records, gender, cat, currentStreakWeeks(getCheckins()), getSessions().length)
  const seen = getSeenMedals()
  // two tiers of one lift won with the same series are one medal to celebrate: the best
  // (ids come bronze → silver → gold; the rest are marked seen all the same)
  const best = new Map<string, string>()
  for (const id of earned) if (!seen.includes(id)) best.set(id.startsWith('str:') ? id.slice(0, id.lastIndexOf(':')) : id.slice(0, id.indexOf(':')), id)
  const fresh = [...best.values()]
  markMedalsSeen(earned)
  const name = getClientName() ?? 'Vos'
  return fresh
    .map((id) => idToCard(id, gender, cat, records, name))
    .filter((c): c is ShareData => !!c)
    .sort((a, b) => (a.lift === 'Racha' || a.lift === 'Entrenamientos' ? 1 : 0) - (b.lift === 'Racha' || b.lift === 'Entrenamientos' ? 1 : 0))
    .slice(0, 3)
}

// Full-screen "you earned it" beat: foil burst + trophy pop + the record/medal
// name(s) — the congratulation the member earns BEFORE the shareable card appears.
// Handles both personal records ('record') and unlocked medal tiers ('medal').
function MedalIntro({ cards, onContinue }: { cards: ShareData[]; onContinue: () => void }) {
  const hasRec = cards.some((c) => c.kind === 'record')
  const hasMed = cards.some((c) => c.kind === 'medal')
  const kicker = hasRec && hasMed ? '¡Lo lograste!' : hasRec ? '¡Récord nuevo!' : '¡Medalla nueva!'
  const heading = cards.length > 1
    ? `Hoy sumaste ${cards.length} logros`
    : hasRec ? '¡Rompiste tu marca!' : 'La ganaste hoy'
  return (
    <div data-theme="dark" className="fixed inset-0 z-[55] overflow-y-auto overscroll-contain bg-black/90 backdrop-blur-sm max-w-[448px] mx-auto"
      style={{ height: 'var(--app-vh, 100dvh)' }}>
      <FoilBurst />
      <div className="min-h-full flex items-center px-6 pt-[calc(var(--safe-top)+1.5rem)] pb-[calc(max(env(safe-area-inset-bottom),0.5rem)+1.5rem)]">
      <div className="relative z-[58] w-full text-center stagger">
        <div className="ring-pop mx-auto mb-4 h-24 w-24 rounded-full border-2 border-gold bg-gold/[0.12] grid place-items-center">
          <Trophy size={44} className="text-gold-pale" />
        </div>
        <div className="kicker">{kicker}</div>
        <h1 className="heading ent-title text-white mt-1 mb-5">{heading}</h1>
        <div className="space-y-2 mb-6">
          {cards.map((c, i) => (
            <FoilTilt key={i} className="rounded-card border border-gold/40 bg-gold/[0.10] px-4 py-3 flex items-center gap-3 text-left">
              {c.kind === 'record' ? <Trophy size={22} className="text-gold shrink-0" /> : <Award size={22} className="text-gold shrink-0" />}
              <div className="min-w-0">
                <div className="text-white font-black truncate">{c.kind === 'record' ? `Récord · ${c.lift}` : c.lift}</div>
                <div className="text-gold text-sm font-bold truncate">
                  {c.tier ? TIER_LABEL[c.tier] : ''}{c.tier && c.thresholdText ? ' · ' : ''}{c.thresholdText ?? ''}
                </div>
              </div>
            </FoilTilt>
          ))}
        </div>
        <button onClick={onContinue}
          className="press btn-glow w-full rounded-full bg-gold-fill text-ink font-black uppercase py-4">
          Ver y compartir
        </button>
      </div>
      </div>
    </div>
  )
}

// effort word for the RPE equalizer — mirrors how coaches talk about esfuerzo
const RPE_WORD = (v: number) =>
  v <= 2 ? 'Muy suave' : v <= 4 ? 'Cómodo' : v <= 6 ? 'Exigente' : v <= 8 ? 'Muy duro' : v === 9 ? 'Al límite' : 'Máximo'

// ---- the day as it really went (Ajustar sobre la marcha) ----
interface RecapLine { label: string; kind: 'skip' | 'swap' | 'series' | 'extra' | 'pending'; text: string }
interface Recap {
  done: number; total: number; lines: RecapLine[]; endedEarly?: AdjustReason
  /** what was actually moved / marked — the plan's numbers would overstate a short day */
  kg: number; series: number
}
function sessionRecap(items: Item[], week: number, done: Record<string, number>, adj: SessionAdjust, tgt: (it: Item) => number,
  replaced?: MergedDay['replaced']): Recap {
  const lines: RecapLine[] = []
  // Sumar de otro día: today's lifts done by another day's lift instead
  for (const r of replaced ?? []) {
    const it = items.find((x) => (x.type === 'single' && x.ex.id === r.by.id) || (x.type === 'circuit' && x.block.exercises.some((e) => e.id === r.by.id)))
    if (it && (done[keyOf(it)] ?? 0) > 0) lines.push({ label: liftName(r.out) || r.out.name, kind: 'swap', text: `cambió por ${liftName(r.by) || r.by.name} (de ${r.by.fromDay?.label ?? 'otro día'})` })
  }
  let doneN = 0, total = 0, kg = 0, series = 0
  const fmtN = (n: number) => n.toLocaleString('es-AR')
  for (const it of items) {
    if (it.type === 'warmup') continue
    total++
    const k = keyOf(it)
    const d = done[k] ?? 0
    const label = it.type === 'single' && it.section === 'ramp' ? `${itemLabel(it)} (aprox.)` : itemLabel(it)
    kg += itemKgDone(it, week, d, adj.swaps)
    series += itemSeriesDone(it, week, d)
    const skipped = adj.skipped?.[k]
    if (skipped) { lines.push({ label, kind: 'skip', text: `no lo hizo (${REASON_LABEL[skipped].toLowerCase()})` }); continue }
    if (d > 0) doneN++
    if (it.type === 'circuit') for (const ex of it.block.exercises) {
      const cs = adj.swaps?.[ex.id]
      if (cs && d > 0) lines.push({ label: liftName(ex) || ex.name, kind: 'swap', text: `cambió por ${cs.name}` })
    }
    const sw = it.type === 'single' ? adj.swaps?.[it.ex.id] : undefined
    if (sw) {
      const nums = [sw.kg != null ? `${fmtN(sw.kg)} kg` : '', sw.reps != null ? `× ${fmtN(sw.reps)}` : ''].filter(Boolean).join(' ')
      lines.push({ label, kind: 'swap', text: `cambió por ${sw.name}${nums ? ` · ${nums}` : ''}` })
    }
    const base = unitsOf(it, week)
    const t = tgt(it)
    if (d === 0) lines.push({ label, kind: 'pending', text: 'sin marcar' })
    else if (t !== base) {
      const why = adj.cut?.[k]
      lines.push(t > base
        ? { label, kind: 'extra', text: `${t} series (${t - base === 1 ? 'una' : t - base} de más)` }
        : { label, kind: 'series', text: `${t} de ${base} series${why ? ` (${REASON_LABEL[why].toLowerCase()})` : ''}` })
    }
  }
  // three approach sets of the same lift skipped together read as one line, "×3"
  const merged: Array<RecapLine & { n: number }> = []
  for (const l of lines) {
    const prev = merged[merged.length - 1]
    if (prev && prev.label === l.label && prev.text === l.text) prev.n++
    else merged.push({ ...l, n: 1 })
  }
  const out = merged.map(({ n, ...l }) => (n > 1 ? { ...l, label: `${l.label} ×${n}` } : l))
  return { done: doneN, total, lines: out, kg: Math.round(kg), series, ...(adj.endedEarly ? { endedEarly: adj.endedEarly } : {}) }
}

// ---- finish: session RPE + note, then celebrate + share + medal unlocks ----
function Finish({ day, week, lastWeek, prHits, prCards, simple, startedAt, readiness, pulses, recap, onClose, onBack, marked, pulledDone, names, swaps }: {
  day: MergedDay; week: number
  /** series marked per exercise id (skips and swaps count as 0) */
  marked: (exId: string) => number
  /** pulled-in lifts with at least one series marked (their coach notes) */
  pulledDone: ExerciseRow[]
  lastWeek?: boolean; prHits: Set<string>; prCards: ShareData[]; simple?: boolean
  startedAt: number; readiness: Readiness | null
  /** kilos moved by each marked set, in order — la firma de la sesión */
  pulses: number[]
  recap: Recap
  /** the lifts trained today, by name (what went up since the last time) */
  names: string[]
  /** lifts changed today AND trained (with at least one series) */
  swaps: SessionAdjust['swaps']
  onClose: () => void; onBack: () => void
}) {
  // a day that went its own way (cut short, swaps, skips) says so: "6 de 8" instead of
  // "completado". The kilos and series are always the ones DONE. A finished day used to
  // report the plan's, so a member who lifted more than planned read one total on the
  // training screen and a smaller one here, in the Panel and on the card they shared.
  const partial = recap.done < recap.total || recap.lines.length > 0
  const stats = (): { kg: number; series: number } => ({ kg: recap.kg, series: recap.series })
  const dayName = [day.label.replace('DÍA', 'Día'), ...(day.pulledFrom ?? []).filter((p) => p.big.some((id) => marked(id) > 0)).map((p) => p.label)].join(' + ')
  const doneTitle = recap.done < recap.total ? `${dayName} · ${recap.done} de ${recap.total}` : `${dayName} completado`
  // Real time in the room. Clamped: a session left open overnight (iOS keeps the
  // page around) must not report 14 hours to the coach.
  const durationMin = Math.min(240, Math.max(1, Math.round((Date.now() - startedAt) / 60_000)))
  // restore a half-filled "¿Cómo te fue?" — the phone can lock on this screen too
  const draft = getFinishDraft()
  const [rpe, setRpe] = useState(draft.rpe ?? 7)
  const [note, setNote] = useState(draft.note ?? '')
  const [phase, setPhase] = useState<'rpe' | 'celebrate' | 'medalIntro' | 'medals'>('rpe')
  useEffect(() => {
    if (phase !== 'rpe') return
    const t = window.setTimeout(() => saveFinishDraft({ rpe, note }), 400)
    return () => window.clearTimeout(t)
  }, [rpe, note, phase])
  const [shareFinish, setShareFinish] = useState(false)
  const [queue, setQueue] = useState<ShareData[]>([])
  // Escalera de cuota, nivel 2+: compartir y medallas en pausa. Las medallas no se
  // marcan como vistas, así que llegan en la primera sesión después de pagar.
  const pausa = useFriccion().brilloPausa
  const bigBlock = day.blocks.find((b) => b.tag === 'big')
  const bigOne = bigBlock?.exercises[0]?.name
  const quote = useMemo(() => COMMIT_QUOTES[[...day.id].reduce((a, c) => a + c.charCodeAt(0), 0) % COMMIT_QUOTES.length], [day.id])
  // reaching this screen means the whole day is done → register attendance
  // automatically (no manual "Registrar que viniste hoy" button anymore).
  useEffect(() => { if (!hasCheckedInToday()) addCheckin() }, [])
  // "Saltar" still saves the session (without RPE) so the day is NEVER lost.
  // The readiness answer rides in the note text: the Seguimiento sheet maps a fixed
  // set of columns, so a new field would be silently dropped on the way to the coach.
  const persist = (withRpe: boolean) => {
    const prefix = readiness ? `Llegó: ${READINESS_LABEL[readiness].toLowerCase()}.` : ''
    // the adjustments ride in the note too (Seguimiento has no column for them)
    const adjText = [
      recap.endedEarly ? `Terminó antes (${REASON_LABEL[recap.endedEarly].toLowerCase()}).` : '',
      recap.lines.length ? `Ajustes: ${recap.lines.map((l) => `${l.label}: ${l.text}`).join('; ')}.` : '',
    ].filter(Boolean).join(' ')
    const body = withRpe ? note.trim() : ''
    // Sumar de otro día: which days rode along, in words too (Seguimiento keeps only the note)
    const covered = coveredDays(day, marked)
    const pullText = pulledDone.length
      ? `Sumó ${[...new Set(pulledDone.map((e) => e.fromDay!.label))].map((l) => `del ${l}: ${pulledDone.filter((e) => e.fromDay!.label === l).map((e) => liftName(e) || e.name).join(', ')}`).join('; ')}.`
      : ''
    const full = [prefix, pullText, adjText, body].filter(Boolean).join(' ')
    // each pulled lift tells the coach, on ITS row, which day it was trained with
    const withDay = day.label.replace('DÍA', 'Día')
    for (const ex of pulledDone) notePulled(ex, week, withDay, !!day.superset?.ids.includes(ex.id), ex.inPlaceOf?.name)
    // "en lugar de": the replaced lift of today's reads as a swap on ITS row — or, if
    // its stand-in never got a series, as not done
    for (const r of day.replaced ?? []) {
      if (pulledDone.some((e) => e.id === r.by.id)) {
        // the numbers on the line are the stand-in's, not the replaced lift's plan
        const b = resolveWeek(r.by, week)
        noteSwap(r.out, week, { name: `${liftName(r.by) || r.by.name} (${r.by.fromDay?.label ?? 'otro día'})`,
          ...(b.reps != null ? { reps: b.reps } : {}), ...(b.sets != null ? { sets: b.sets } : {}), ...(b.load.value != null ? { kg: b.load.value } : {}) })
      } else noteSkip(r.out, week, recap.endedEarly ?? 'decidi')
    }
    // a duplicate they chose to skip reaches the coach as "no lo hizo"
    for (const ex of day.droppedRows ?? []) noteSkip(ex, week, 'repetido')
    return logSession({
      date: localDate(), dayId: day.id, week, dayLabel: day.label, bigOne, durationMin,
      kg: stats().kg, // feeds the lifetime odometer + monthly recap
      ...(withRpe ? { rpe } : {}),
      ...(full ? { note: full } : {}),
      ...(covered.length ? { pulled: covered } : {}),
    })
  }
  const finishData = (): ShareData => {
    const s = stats()
    return {
      kind: 'finish', name: getClientName() ?? 'Vos', dayLabel: day.label.replace('DÍA', 'Día'), week,
      totalKg: s.kg, series: s.series, streak: currentStreakWeeks(getCheckins()), durationMin,
      bigOnes: bigOneRows(bigBlock?.exercises ?? [], week, prHits, marked, swaps), quote,
      ...(pulses.length > 1 ? { signature: pulses } : {}),
    }
  }
  // records first (the personal high), then any medal tiers they unlocked
  // once only: Modo Simple calls this from an effect, and a double-run (React dev
  // StrictMode, a fast double tap) must not log two Seguimiento rows
  const finished = useRef(false)
  const finish = (withRpe: boolean) => { if (finished.current) return; finished.current = true; persist(withRpe); syncOutbox(getToken()).catch(() => {}); clearSessionProgress(); setQueue(pausa ? [] : [...prCards, ...computeUnlockCards()]); setPhase('celebrate') }
  const save = () => finish(true)
  const skip = () => finish(false)
  // Modo Simple skips the "¿Cómo te fue?" step entirely — the session is still
  // saved (without RPE), the member goes straight to the celebration.
  const finishRef = useRef(finish)
  finishRef.current = finish
  useEffect(() => { if (simple && phase === 'rpe') finishRef.current(false) }, [simple, phase])

  if (phase === 'celebrate') {
    const s = stats()
    return (
      <>
        <Celebration
          title={doneTitle}
          stats={{ totalKg: s.kg, series: s.series, streak: currentStreakWeeks(getCheckins()), durationMin }}
          intense={prHits.size > 0 || queue.length > 0}
          extra={lastWeek ? 'Cerraste la última semana del ciclo. ¡Avisale a tu coach para armar el próximo!'
            : pausa ? 'Compartir y medallas vuelven cuando tu cuota esté al día.' : undefined}
          onClose={() => (queue.length ? setPhase('medalIntro') : onClose())}
          onShare={pausa ? undefined : () => setShareFinish(true)}
        />
        {shareFinish && <ShareCard data={finishData()} onClose={() => setShareFinish(false)} />}
      </>
    )
  }
  // a medal earned THIS session gets its own congratulation beat before the share card
  if (phase === 'medalIntro') return <MedalIntro cards={queue} onContinue={() => setPhase('medals')} />
  if (phase === 'medals') {
    const card = queue[0]
    if (!card) return null // onClose is already on its way (below)
    return <ShareCard key={queue.length} data={card} closeLabel={queue.length > 1 ? 'Siguiente' : 'Listo'}
      onClose={() => { setQueue((q) => q.slice(1)); if (queue.length <= 1) onClose() }} />
  }
  return (
    <div className="stagger fixed inset-0 z-40 bg-dark-stage flex flex-col px-5 pt-[calc(var(--safe-top)+1rem)] max-w-[448px] mx-auto overflow-y-auto" data-sheet-lock>
      <button onClick={onBack} className="flex items-center gap-1 text-white/55 text-sm font-bold -ml-1 mb-3 self-start">
        <ChevronLeft size={18} /> Volver al entrenamiento
      </button>
      <div className="kicker">{doneTitle}</div>
      <h1 className={`heading ent-title text-white mt-1 ${partial ? 'mb-4' : 'mb-6'}`}>¿Cómo te fue?</h1>

      {/* lo que cambió: exactly what the coach will read, before it's sent */}
      {partial && recap.lines.length > 0 && (
        <div className="mb-4 rounded-card border border-white/10 bg-white/[0.03] p-3.5">
          <div className="kicker mb-2">Lo que cambió hoy</div>
          <ul className="adj-list space-y-1.5">
            {recap.lines.map((l, k) => (
              <li key={k} style={{ ['--i' as string]: k }} className="flex items-start gap-2.5 text-sm">
                <span className="mt-[0.2rem] shrink-0">{l.kind === 'skip' ? <CircleSlash size={14} className="text-white/40 shrink-0" />
                  : l.kind === 'swap' ? <ArrowLeftRight size={14} className="text-gold shrink-0" />
                    : l.kind === 'series' ? <Scissors size={14} className="text-gold/80 shrink-0" />
                      : l.kind === 'extra' ? <Plus size={14} className="text-gold shrink-0" />
                      : <Circle size={14} className="text-white/30 shrink-0" />}</span>
                <span className="flex-1 min-w-0 leading-tight">
                  <span className={`block font-bold ${l.kind === 'skip' || l.kind === 'pending' ? 'text-white/45 line-through decoration-white/30' : 'text-white/85'}`}>{l.label}</span>
                  <span className={`block text-xs font-bold ${l.kind === 'skip' || l.kind === 'pending' ? 'text-white/45' : 'text-gold'}`}>{l.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <TodayGains names={names} />

      <div className="rounded-card glass p-5">
        <div className="flex justify-between items-baseline gap-3 mb-2">
          <span className="text-sm font-bold text-white">Esfuerzo <span className="text-white/50 font-semibold">(RPE)</span></span>
          <span className="text-gold text-3xl font-black tabular-nums">{rpe}</span>
        </div>
        {/* tactile equalizer: ten bars that grow with the effort — tap to set */}
        <div className="flex items-end gap-1" role="radiogroup" aria-label="Esfuerzo de la sesión">
          {Array.from({ length: 10 }, (_, k) => k + 1).map((v) => (
            <button key={v} role="radio" aria-checked={rpe === v} aria-label={`RPE ${v}`}
              onClick={() => { setRpe(v); try { navigator.vibrate?.(8) } catch { /* no-op */ } }}
              className="flex-1 flex flex-col justify-end items-stretch min-h-[44px] py-1">
              <span
                className={`w-full rounded-[5px] transition-all duration-200 ${v <= rpe ? 'bg-gold-fill' : 'bg-white/10'} ${v === rpe ? 'shadow-[0_0_10px_rgba(198,174,120,0.55)]' : ''}`}
                style={{ height: 8 + v * 2.6 }} />
            </button>
          ))}
        </div>
        <div className="flex justify-between items-baseline text-[0.6rem] text-white/40 font-bold mt-1">
          <span>Suave</span>
          <span className="text-gold text-[0.68rem] uppercase tracking-micro">{RPE_WORD(rpe)}</span>
          <span>Máximo</span>
        </div>
      </div>

      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3}
        placeholder="¿Algo para que sepa el coach? (ej: 'hice 25kg', 'me faltó una serie', 'máquina ocupada')"
        className="mt-4 w-full rounded-card bg-white/5 border border-white/10 p-3 text-white text-sm
          placeholder:text-white/30 focus:border-gold/40 outline-none resize-none" />

      <div className="mt-auto mb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-6 flex gap-3">
        <button onClick={skip} className="press px-5 rounded-full bg-white/5 text-white/60 font-bold py-4">Saltar</button>
        <button onClick={save} className="press btn-glow flex-1 rounded-full bg-gold-fill text-ink font-black uppercase py-4">
          Guardar y cerrar
        </button>
      </div>
    </div>
  )
}
