import { Check } from 'lucide-react'
import type { AdjustReason } from '../../lib/adjust'
import { SeriesStepper } from './SeriesStepper'

// The series dots read the day at a glance (done in gold, the member's extra ones
// dashed); the count itself is changed in ONE place, the stepper under them.
export function SeriesStrip({ n, planN, done, flash, label, unit, onChange, onClose, readOnly = false }: {
  n: number; planN: number; done: number; flash: number
  label?: (i: number) => string
  unit?: 'serie' | 'vuelta'
  onChange?: (delta: number) => void
  onClose?: (reason: AdjustReason) => void
  readOnly?: boolean
}) {
  return (
    <div className="mt-6">
      <div className="flex items-center gap-2 flex-wrap">
        {Array.from({ length: n }).map((_, s) => {
          const extra = s >= planN
          const isDone = s < done
          return (
            <div key={s}
              className={`series-dot relative ${label ? 'h-9 px-3 text-xs' : 'h-11 w-11'} rounded-full border-2 flex items-center justify-center font-black transition
                ${isDone ? 'bg-gold border-gold text-ink' : extra ? 'border-dashed border-gold/60 text-gold' : 'border-white/20 text-white/40'}
                ${s === flash ? 'dot-pop' : ''} ${extra ? 'series-dot--extra' : ''}`}>
              {isDone ? <Check size={label ? 14 : 18} /> : (label ? label(s) : s + 1)}
              {extra && !isDone && <span className="series-plus" aria-hidden>+</span>}
            </div>
          )
        })}
        {/* the series the member dropped stay visible as empty chalk notches */}
        {Array.from({ length: Math.max(0, planN - n) }).map((_, s) => (
          <div key={`cut${s}`} aria-hidden className={`series-dot series-dot--cut ${label ? 'h-9 w-9' : 'h-11 w-11'} rounded-full border-2 border-dashed border-white/10`} />
        ))}
      </div>
      {!readOnly && onChange && onClose && <SeriesStepper n={n} planN={planN} done={done} unit={unit} onChange={onChange} onClose={onClose} />}
    </div>
  )
}
