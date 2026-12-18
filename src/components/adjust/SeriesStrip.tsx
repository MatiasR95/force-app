import { Check, Plus, Scissors, X } from 'lucide-react'

// El riel editable: the series dots, but the row itself is the control.
//  · a ghost "+" sits after the last dot — tap it and one more series joins the
//    row (marked as yours: dashed gold ring, a tiny "+");
//  · an extra series not done yet can be tapped away again;
//  · once at least one series is done, "Cortar acá" closes the lift at that count.
// The planned dots never change shape, so the member always sees what the coach
// asked for next to what they're doing.
export function SeriesStrip({ n, planN, done, flash, label, onAdd, onRemove, onCut, readOnly = false }: {
  n: number; planN: number; done: number; flash: number
  label?: (i: number) => string
  onAdd?: () => void
  /** drop the last extra series (only offered while it isn't done) */
  onRemove?: () => void
  onCut?: () => void
  readOnly?: boolean
}) {
  const canRemove = !readOnly && !!onRemove && n > planN && done < n
  const canCut = !readOnly && !!onCut && done > 0 && done < n
  return (
    <div className="mt-6">
      <div className="flex items-center gap-2 flex-wrap">
        {Array.from({ length: n }).map((_, s) => {
          const extra = s >= planN
          const isDone = s < done
          const removable = canRemove && s === n - 1
          const Tag = removable ? 'button' : 'div'
          return (
            <Tag key={s}
              {...(removable ? { onClick: onRemove, 'aria-label': `Quitar la serie extra ${s + 1}` } : {})}
              className={`series-dot relative ${label ? 'h-9 px-3 text-xs' : 'h-11 w-11'} rounded-full border-2 flex items-center justify-center font-black transition
                ${isDone ? 'bg-gold border-gold text-ink' : extra ? 'border-dashed border-gold/60 text-gold' : 'border-white/20 text-white/40'}
                ${s === flash ? 'dot-pop' : ''} ${extra ? 'series-dot--extra' : ''}`}>
              {isDone ? <Check size={label ? 14 : 18} /> : removable ? <X size={15} /> : (label ? label(s) : s + 1)}
              {extra && !isDone && !removable && <span className="series-plus" aria-hidden>+</span>}
            </Tag>
          )
        })}
        {!readOnly && onAdd && (
          <button onClick={() => { onAdd(); try { navigator.vibrate?.(10) } catch { /* no-op */ } }}
            aria-label="Sumar una serie"
            className={`series-ghost ${label ? 'h-9 w-9' : 'h-11 w-11'} rounded-full border-2 border-dashed border-white/20 text-white/45 grid place-items-center active:scale-90`}>
            <Plus size={label ? 15 : 18} />
          </button>
        )}
      </div>
      {!readOnly && (n !== planN || canCut) && (
        <div className="mt-2.5 flex items-center gap-2 min-h-[36px]">
          {n !== planN && (
            <span key={n} className="series-delta text-[0.62rem] font-black uppercase tracking-micro text-gold">
              {n > planN ? `+${n - planN} ${n - planN === 1 ? 'serie' : 'series'} de más` : `${n} de ${planN} series`}
            </span>
          )}
          {canCut && (
            <button onClick={onCut}
              className="press ml-auto min-h-[36px] px-3 rounded-full border border-white/12 text-white/60 text-xs font-bold flex items-center gap-1.5">
              <Scissors size={13} /> Cortar acá · {done} de {n}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
