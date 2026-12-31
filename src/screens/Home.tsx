import { useState } from 'react'
import type { Routine } from '../lib/types'
import { Profile } from '../components/Profile'
import { useHome } from './home/useHome'
import { HomeWidgets } from './home/HomeWidgets'
import type { HomeNav } from './home/nav'

export { saludo } from './home/useHome'

// Inicio. Dec 2026 redesign ("Widget stack", picked by Matías over a watch-face and
// a HUD direction; the watch face lives on as the header's status rings).
// Data lives in home/useHome.ts, layout in home/HomeWidgets.tsx.

export function Home({ routine, week, suggestedDay, onTrain, onSumar, onGoRecords, onGoCuenta, onPagar, onFeriado, onRefresh, covered = false, quieto = false }: {
  routine: Routine
  week: number
  suggestedDay: number
  onTrain: (dayIdx: number, week: number) => void
  onSumar?: (openSheet: boolean) => void
  onGoRecords: () => void
  onGoCuenta?: () => void
  /** Mi cuenta with the pass already turned to "cómo pagar" */
  onPagar?: () => void
  onRefresh?: () => Promise<unknown>
  /** the holiday sign-up screen */
  onFeriado?: () => void
  /** the intro or a first-run gate is over Inicio */
  covered?: boolean
  /** the reglamento notice took this opening: the Telón doesn't drop too */
  quieto?: boolean
}) {
  const h = useHome(routine, suggestedDay, week, onRefresh)
  const [profile, setProfile] = useState(false)
  const nav: HomeNav = {
    week,
    onTrain: () => onTrain(suggestedDay, week),
    onGoRecords,
    onGoCuenta: () => onGoCuenta?.(),
    onPagar: () => (onPagar ?? onGoCuenta)?.(),
    onProfile: () => setProfile(true),
    onFeriado: () => onFeriado?.(),
    onSumar: (o) => onSumar?.(o),
    covered,
    quieto,
  }
  return (
    <>
      <HomeWidgets h={h} nav={nav} />
      <Profile open={profile} onClose={() => setProfile(false)} routine={routine}
        pago={h.cuenta.pago} pagoConfig={h.cuenta.config} onVerCuenta={onPagar} />
    </>
  )
}
