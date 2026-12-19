import { useEffect, useState } from 'react'
import { onPullPlan } from './store'

/** Re-render when today's "Sumar de otro día" plan changes (any screen). */
export function usePullRev(): number {
  const [rev, setRev] = useState(0)
  useEffect(() => onPullPlan(() => setRev((n) => n + 1)), [])
  return rev
}
