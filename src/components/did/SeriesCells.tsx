import type { ExerciseRow } from '../../lib/types'
import { Check } from 'lucide-react'
import { useSeriesLog } from './useSeriesLog'

const fmt = (n: number) => n.toLocaleString('es-AR')

/**
 * Two Big Ones done as a pair: each lift carries its own row of series, and the series
 * you're on lights up in both, one above the other. Tap any of them to write what that
 * one really was (5 reps the first, 4 the next).
 */
export function SeriesCells({ ex, dayId, dayLabel, week, count, planCount, done, flash, onEdit }: {
  ex: ExerciseRow; dayId: string; dayLabel: string; week: number
  count: number; planCount: number; done: number; flash: number; onEdit?: () => void
}) {
  const { r, rows, setOpen, saved, sheet } = useSeriesLog({ ex, dayId, dayLabel, week, count, onEdit })
  const unit = r.load.perSide ? 'kg por lado' : 'kg'
  return (
    <>
      <div className="sc-row" role="group" aria-label={`Series de ${ex.name}`}
        style={{ ["--cols" as string]: count > 5 ? Math.ceil(count / 2) : count }}>
        {rows.map(({ i, kg, reps, plan, edited }) => {
          const state = i < done ? 'done' : i === done ? 'now' : 'next'
          const label = reps != null ? fmt(reps) : r.repsRaw || '—'
          return (
            <button key={i} type="button" onClick={() => setOpen(i)} data-state={state}
              data-extra={i >= planCount ? '' : undefined} data-edited={edited ? '' : undefined}
              className={`sc-cell press ${i === flash ? 'dot-pop' : ''}`}
              aria-label={`Serie ${i + 1}: ${label} reps${kg != null ? ` con ${fmt(kg)} ${unit}` : ''}${edited ? `, anotado por vos (plan ${plan.reps ?? r.repsRaw}${plan.kg != null ? ` con ${fmt(plan.kg)}` : ''})` : ''}. Tocá para editar`}>
              <span className="sc-n" aria-hidden>{state === 'done' ? <Check size={11} strokeWidth={4} /> : i + 1}</span>
              <span key={saved.i === i ? saved.n : 0} className={`sc-v ${saved.i === i ? 'sc-v--in' : ''}`} aria-hidden>
                <b className={edited && reps !== plan.reps ? 'mine' : ''} data-long={label.length > 3 ? '' : undefined}>{label}</b>
                {kg != null && <i className={edited && kg !== plan.kg ? 'mine' : ''}>{fmt(kg)}<small>kg</small></i>}
              </span>
            </button>
          )
        })}
      </div>
      {sheet}
    </>
  )
}
