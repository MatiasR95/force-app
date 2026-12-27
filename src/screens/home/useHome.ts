import { useEffect, useMemo, useState } from 'react'
import type { Routine } from '../../lib/types'
import { getRivalPending } from '../../lib/rivalWatch'
import { getWeather, type WeatherBundle } from '../../lib/weather'
import { nextFeriado } from '../../lib/feriados'
import { coachTip } from '../../lib/coachTips'
import { liftOfWeek } from '../../lib/week'
import { liftName, liftSpec } from '../../components/TechniqueChips'
import { currentStreakWeeks, recentWeeks, weekStartOf, daysTrainedInWeek } from '../../lib/metrics'
import {
  getClientName, getCheckins, getMaxStreak, localDate,
  isBirthdayToday, bodyweightAgeDays, getBodyweight, getSessions, getBirthday, getToken,
  getCycleBaseline, getPullPlan, pullNudgeOff,
} from '../../lib/store'
import { fetchBirthdays, cachedBirthdays, type BirthdayEntry } from '../../lib/api'
import { useCuenta } from '../../lib/useCuenta'
import { proximoTurno, diasConTurnoEstaSemana } from '../../lib/cuenta'
import { resumenCuota } from '../../lib/cuotaResumen'
import { topAlert, type AlertKind } from '../../lib/homeAlerts'
import { sameClient } from '../../lib/records'
import { recapMonth } from '../../components/recapMonth'
import { yearRecapBanner } from '../../components/year/offer'
import { expandPulled, suggestPull, slotsLeft } from '../../lib/pull'
import { usePullRev } from '../../lib/usePull'

// Everything Inicio knows, in one place, so the layout is only layout.

/** A clock that ticks on the minute (countdowns, greeting). */
export function useAhora(ms = 30_000) {
  const [ahora, setAhora] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setAhora(new Date()), ms)
    const vis = () => { if (!document.hidden) setAhora(new Date()) }
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis) }
  }, [ms])
  return ahora
}

export const saludo = (d = new Date()) => {
  const h = d.getHours()
  return h < 12 ? 'Buen día' : h < 19 ? 'Buenas tardes' : 'Buenas noches'
}

export function useHome(routine: Routine, suggestedDay: number, week: number, onRefresh?: () => Promise<unknown>) {
  const ahora = useAhora()
  const [weather, setWeather] = useState<WeatherBundle | null>(null)
  const [recap, setRecap] = useState(() => recapMonth())
  const [anual, setAnual] = useState(() => yearRecapBanner())
  const [rivals, setRivals] = useState(() => getRivalPending())
  const [refresh, setRefresh] = useState<'idle' | 'busy' | 'ok'>('idle')

  const cuenta = useCuenta()
  const prox = proximoTurno(cuenta.turnos, ahora)
  const cuota = resumenCuota(cuenta.pago, cuenta.config, ahora)

  const name = getClientName()
  const first = name ? name.split(' ')[0] : null
  const day = routine.days[suggestedDay]
  const bigRow = day?.blocks.find((b) => b.tag === 'big')?.exercises[0]
  const mainRow = bigRow ?? day?.blocks.find((b) => b.tag !== 'warmup' && b.tag !== 'ramp')?.exercises[0]
  // the lift as it's trained THIS week: a variation week swaps it or changes how it's done
  const bigEx = mainRow && liftOfWeek(mainRow, week)
  const bigOne = bigRow && bigEx ? liftName(bigEx) : undefined
  const bigSpec = bigRow && bigEx ? liftSpec(bigEx) : ''
  const tip = useMemo(() => coachTip(bigOne), [bigOne])
  const fer = nextFeriado(localDate())
  const streak = currentStreakWeeks(getCheckins())
  const best = Math.max(getMaxStreak(), streak)
  const weeks = recentWeeks(getCheckins(), 8)
  const bwAge = bodyweightAgeDays()
  const needBw = getBodyweight() == null || (bwAge != null && bwAge >= 30)
  const daysTrainedThisWeek = daysTrainedInWeek(routine.days, expandPulled(getSessions()), weekStartOf(localDate()))
  const totalDays = routine.days.length
  const birthday = isBirthdayToday()
  const trainedToday = getSessions().some((x) => x.date === localDate())
  const totalWeeks = routine.totalWeeks

  // Sumar de otro día: more days left than chances to train → offer to combine
  const pullRev = usePullRev()
  const [nudgeOff, setNudgeOff] = useState(pullNudgeOff)
  const turnoDias = diasConTurnoEstaSemana(cuenta.turnos, ahora)
  const pullPlan = day ? getPullPlan(day.id) : null
  const pullNudge = useMemo(() => (day && !trainedToday && !pullPlan && !nudgeOff
    ? suggestPull({
        routine, today: day, sessions: getSessions().slice(getCycleBaseline()),
        slots: slotsLeft({ today: localDate(), turnoDays: turnoDias, trainedToday }),
      })
    : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [day, trainedToday, !!pullPlan, nudgeOff, turnoDias?.join(), pullRev, routine])

  // the day's shape, for readouts: work exercises and work sets (ramps excluded)
  const work = (day?.blocks ?? []).filter((b) => b.tag !== 'warmup' && b.tag !== 'ramp').flatMap((b) => b.exercises)
  const series = work.reduce((n, e) => n + (e.isWarmupRamp ? 0 : e.sets ?? 0), 0)

  // ONE attention slot. The cuota no longer competes for it: it has its own
  // always-on summary now, which goes quiet on the member's birthday.
  const alerta = topAlert([
    birthday && 'cumple',
    rivals.length > 0 && 'rival',
    anual && 'anual',
    recap && 'recap',
  ].filter(Boolean) as AlertKind[])

  useEffect(() => { getWeather().then(setWeather) }, [])

  const [bdays, setBdays] = useState<BirthdayEntry[]>(() => cachedBirthdays() ?? [])
  useEffect(() => {
    const mmdd = getBirthday()
    const mine = mmdd && name ? { client: name, mmdd } : null
    fetchBirthdays(getToken(), mine).then(setBdays).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const todayMd = localDate().slice(5)
  const otherBdays = bdays.filter((b) => b.mmdd === todayMd && !sameClient(b.client, name ?? ''))

  const doRefresh = () => {
    if (refresh === 'busy') return
    setRefresh('busy')
    try { navigator.vibrate?.(8) } catch { /* no-op */ }
    Promise.allSettled([
      onRefresh ? onRefresh() : Promise.resolve(),
      getWeather().then(setWeather),
      new Promise((r) => window.setTimeout(r, 650)),
    ]).then(() => {
      setRefresh('ok')
      window.setTimeout(() => setRefresh('idle'), 1400)
    })
  }

  return {
    ahora, name, first, day, bigEx, bigOne, bigSpec, tip, fer, streak, best, weeks, needBw, bodyweightMissing: getBodyweight() == null,
    daysTrainedThisWeek, totalDays, birthday, work, series, trainedToday, totalWeeks,
    weather, cuenta, prox, cuota, alerta, recap, setRecap, anual, setAnual, rivals, setRivals, otherBdays,
    refresh, doRefresh, style: routine.style,
    pullNudge, pullTurnos: turnoDias != null, pullPlan, hideNudge: () => setNudgeOff(true),
  }
}

export type HomeData = ReturnType<typeof useHome>
