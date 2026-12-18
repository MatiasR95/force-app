import { useEffect, useMemo, useState } from 'react'
import { BottomSheet } from '../ui'
import { AnimatedExercise } from '../AnimatedExercise'
import { swapOptions } from '../../lib/swaps'
import { REASONS, REASON_LABEL, type AdjustReason, type Swap } from '../../lib/adjust'
import type { MovementPattern } from '../../lib/types'
import { ArrowLeftRight, Check, Undo2 } from 'lucide-react'

// "Cambiar ejercicio": the rack is taken, the shoulder complains, the machine is
// broken. Alternatives with the same stimulus come first (picked by the S&C table
// in swaps.ts), each with its own animated figure so the member recognises it at a
// glance; anything else can be typed. The coach's lift stays in the sheet — the
// swap only lands in the note, next to what they planned.
export function SwapSheet({ open, onClose, original, pattern, current, onPick, onUndo }: {
  open: boolean; onClose: () => void
  original: string; pattern: MovementPattern
  current?: Swap
  onPick: (swap: Swap) => void
  onUndo: () => void
}) {
  const options = useMemo(() => swapOptions(original, pattern), [original, pattern])
  const [pick, setPick] = useState<string>('')
  const [custom, setCustom] = useState('')
  const [reason, setReason] = useState<AdjustReason>(REASONS.swap[0])
  useEffect(() => {
    if (!open) return
    const cur = current?.name ?? ''
    setPick(options.includes(cur) ? cur : '')
    setCustom(cur && !options.includes(cur) ? cur : '')
    setReason(current?.reason ?? REASONS.swap[0])
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const name = (custom.trim() || pick).slice(0, 60)
  const confirm = () => {
    if (!name) return
    try { navigator.vibrate?.([8, 40, 14]) } catch { /* no-op */ }
    onPick({ ...(current?.name === name ? current : {}), name, reason })
  }

  return (
    <BottomSheet open={open} onClose={onClose} label="Cambiar ejercicio">
      <div className="px-5 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        <div className="kicker flex items-center gap-1.5"><ArrowLeftRight size={12} /> Cambiar ejercicio</div>
        <h2 className="heading text-2xl text-white mt-0.5 leading-tight">En lugar de {original}</h2>
        <p className="text-white/50 text-sm mt-1 leading-snug">Mismo trabajo, otra herramienta. Series y reps siguen las del plan.</p>

        <div className="mt-4 space-y-1.5" role="radiogroup" aria-label="Alternativas">
          {options.map((o, k) => {
            const on = pick === o && !custom.trim()
            return (
              <button key={o} role="radio" aria-checked={on}
                onClick={() => { setPick(o); setCustom(''); try { navigator.vibrate?.(6) } catch { /* no-op */ } }}
                style={{ ['--i' as string]: k }}
                className={`swap-opt press w-full flex items-center gap-3 rounded-card border p-2 pr-3 text-left
                  ${on ? 'border-gold/60 bg-gold/[0.10]' : 'border-white/10 bg-white/[0.03]'}`}>
                <AnimatedExercise name={o} pattern={pattern} size="thumb" />
                <span className={`flex-1 min-w-0 font-bold text-sm ${on ? 'text-white' : 'text-white/75'}`}>{o}</span>
                <span className={`swap-tick shrink-0 h-6 w-6 grid place-items-center rounded-full border-2
                  ${on ? 'bg-gold border-gold text-ink' : 'border-white/15 text-transparent'}`}>
                  <Check size={13} strokeWidth={3} />
                </span>
              </button>
            )
          })}
        </div>

        <input value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={60}
          placeholder="Otro: escribí cuál hiciste"
          className={`mt-2 w-full min-h-[48px] rounded-card bg-white/5 border px-3 text-sm text-white placeholder:text-white/30 outline-none
            ${custom.trim() ? 'border-gold/50' : 'border-white/10'}`} />

        <div className="mt-4 text-[0.55rem] uppercase tracking-micro font-black text-white/40 mb-1.5">¿Por qué?</div>
        <div className="flex flex-wrap gap-1.5">
          {REASONS.swap.map((r) => (
            <button key={r} onClick={() => setReason(r)} aria-pressed={reason === r}
              className={`why-chip min-h-[36px] px-3 rounded-full text-xs font-bold border
                ${reason === r ? 'bg-gold/20 border-gold/55 text-gold' : 'border-white/12 text-white/55'}`}>
              {REASON_LABEL[r]}
            </button>
          ))}
        </div>

        <div className="mt-5 flex gap-2">
          {current && (
            <button onClick={onUndo} aria-label={`Volver a ${original}`}
              className="press min-h-[52px] px-4 rounded-full border border-white/12 text-white/65 font-bold text-sm flex items-center gap-1.5">
              <Undo2 size={16} /> Original
            </button>
          )}
          <button onClick={confirm} disabled={!name}
            className="press flex-1 min-h-[52px] rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-sm disabled:opacity-35 truncate px-4">
            {name ? `Hacer ${name.length > 22 ? 'este' : name}` : 'Elegí uno'}
          </button>
        </div>
        <p className="text-[0.62rem] text-white/40 mt-2.5 text-center leading-snug">
          Tu coach lo ve en la planilla, al lado de lo que había planeado.
        </p>
      </div>
    </BottomSheet>
  )
}
