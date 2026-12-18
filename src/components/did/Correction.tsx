import { readPrescription } from '../../lib/done'
import { entryKind } from '../../lib/adjust'

// The signature mark of "lo que hiciste": the coach's number in chalk under a
// hand-drawn strike, yours written in over it in gold, and the difference.
// `play` animates it once (strike draws, gold writes in, delta pops) — used right
// after a save; everywhere else it renders still.

const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString('es-AR')

/** A slightly uneven chalk line, so it reads as a hand-drawn correction. */
function Strike() {
  return (
    <svg className="fix-strike" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden>
      <path pathLength={1} d="M2 6.4 C 22 4.2, 41 6.8, 58 4.9 S 88 3.6, 98 4.4" />
    </svg>
  )
}

/** One field: "~~25~~ 27,5 kg +2,5". Renders just the value when nothing changed. */
export function Fix({ plan, did, unit = '', play = false, delta = true, className = '' }: {
  plan: number | string | null | undefined; did: number | string; unit?: string
  play?: boolean; delta?: boolean; className?: string
}) {
  const p = typeof plan === 'number' ? fmt(plan) : plan
  const d = typeof did === 'number' ? fmt(did) : did
  const same = p == null || p === '' || p === d
  const diff = typeof plan === 'number' && typeof did === 'number' ? Math.round((did - plan) * 100) / 100 : null
  return (
    <span className={`fix ${className}`} data-play={play && !same ? '' : undefined}
      aria-label={same ? `${d}${unit ? ` ${unit}` : ''}` : `Plan ${p}, hiciste ${d}${unit ? ` ${unit}` : ''}`}>
      {!same && <span className="fix-plan" aria-hidden>{p}<Strike /></span>}
      <span className={same ? 'font-black' : 'fix-did'} aria-hidden>{d}{unit && <span className="text-[0.7em] font-bold opacity-80"> {unit}</span>}</span>
      {delta && diff != null && diff !== 0 && (
        <span className="fix-delta" data-down={diff < 0 ? '' : undefined} aria-hidden>
          {diff > 0 ? '+' : '−'}{fmt(Math.abs(diff))}
        </span>
      )}
    </span>
  )
}

/** A whole prescription, field by field: "10 × 3 · ~~25~~ 27,5 kg +2,5". Falls back
 *  to striking the whole plan text when the strings can't be read as numbers. */
export function Correction({ plan, did, play = false, className = '' }: {
  plan?: string; did: string; play?: boolean; className?: string
}) {
  const a = readPrescription(plan)
  const b = readPrescription(did)
  const perSide = /\/lado/.test(did)
  const parsed = b.kg != null || b.reps != null
  if (!plan || !parsed) {
    // a skipped lift isn't "yours" in gold — the plan struck, the fact in chalk
    const muted = entryKind(did) === 'skip' ? 'fix--muted ' : ''
    return <Fix plan={plan} did={did} play={play} delta={false} className={`${muted}${className}`} />
  }
  const unit = perSide ? 'kg/lado' : 'kg'
  // a scheme like "4X1+3X3" isn't reps × series: keep its head as plain text
  const head = did.split(' · ')[0]
  const hasRs = b.reps != null && b.sets != null
  return (
    <span className={`fix ${className}`}>
      {hasRs ? (
        <>
          <Fix plan={a.reps} did={b.reps!} play={play} delta={false} />
          <span className="text-white/40 font-bold">×</span>
          <Fix plan={a.sets} did={b.sets!} play={play} delta={false} />
        </>
      ) : !/kg/.test(head) && <span className="font-black text-white/85">{head}</span>}
      {b.kg != null && (
        <>
          {(hasRs || !/kg/.test(head)) && <span className="text-white/30 font-bold">·</span>}
          <Fix plan={a.kg} did={b.kg} unit={unit} play={play} />
        </>
      )}
    </span>
  )
}
