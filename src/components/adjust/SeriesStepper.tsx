import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, Undo2 } from 'lucide-react'
import { REASONS, REASON_LABEL, type AdjustReason } from '../../lib/adjust'

const buzz = (p: number | number[]) => { try { navigator.vibrate?.(p) } catch { /* no-op */ } }

// La perilla: ONE control for "how many series today". − and + sit on either side of
// the count, the coach's number stays under it, so the member always reads their day
// against the plan. Going down to the series already done means "I stop here": the
// control turns into the question it implies — why — and one tap closes the lift.
// (Before: a ghost "+" dot, tap-an-extra-to-remove, and a separate "Cortar acá" — three
// gestures for one idea, none of them obvious.)
export function SeriesStepper({ n, planN, done, unit = 'serie', onChange, onClose }: {
  /** series the member is doing (plan ± adjustments) */
  n: number
  planN: number
  done: number
  unit?: 'serie' | 'vuelta'
  onChange: (delta: number) => void
  /** close the lift at `done` series */
  onClose: (reason: AdjustReason) => void
}) {
  const [closing, setClosing] = useState(false)
  // the digit rolls the way the number moved
  const prev = useRef(n)
  const dir = n > prev.current ? 'up' : n < prev.current ? 'down' : ''
  useEffect(() => { prev.current = n }, [n])
  useEffect(() => { if (done >= n) setClosing(false) }, [done, n])

  const plural = (k: number) => `${k} ${unit === 'serie' ? (k === 1 ? 'serie' : 'series') : (k === 1 ? 'vuelta' : 'vueltas')}`
  const floor = Math.max(1, done)
  const canDown = n - 1 >= floor
  const minus = () => {
    if (!canDown) return
    buzz(10)
    // down to what's already done = finish this lift here
    if (done > 0 && n - 1 === done) { setClosing(true); return }
    onChange(-1)
  }
  const plus = () => { buzz(10); setClosing(false); onChange(1) }
  const delta = n - planN

  if (closing) return (
    <div className="stepper stepper--close mt-3 rounded-card border border-gold/40 bg-gold/[0.07] p-3" role="group" aria-label="Cerrar este ejercicio">
      <div className="flex items-center gap-2">
        <span className="flex-1 min-w-0 text-white text-sm font-extrabold">
          Cerrás en {done} de {Math.max(planN, n)} <span className="text-white/45 font-bold">· ¿por qué?</span>
        </span>
        <button onClick={() => setClosing(false)} className="press shrink-0 min-h-[40px] px-2.5 rounded-full text-white/55 text-xs font-bold flex items-center gap-1">
          <Undo2 size={13} /> Seguir
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {REASONS.cut.map((r, k) => (
          <button key={r} onClick={() => { buzz([8, 40, 14]); onClose(r) }} style={{ ['--i' as string]: k }}
            className="stepper-why press min-h-[40px] px-3 rounded-full border border-white/15 text-white/80 text-xs font-bold">
            {REASON_LABEL[r]}
          </button>
        ))}
      </div>
    </div>
  )

  return (
    <div className="stepper mt-3 flex items-center gap-3 rounded-card border border-white/10 bg-white/[0.03] pl-3.5 pr-1.5 py-1.5">
      <div className="flex-1 min-w-0">
        <div className="text-[0.58rem] uppercase tracking-micro font-black text-white/45">{unit === 'serie' ? 'Series hoy' : 'Vueltas hoy'}</div>
        <div className="text-[0.72rem] font-bold leading-tight mt-0.5 truncate">
          {delta === 0
            ? <span className="text-white/40">como el plan</span>
            : delta > 0
              ? <span key={`p${delta}`} className="stepper-note text-gold">+{plural(delta)} · plan {planN}</span>
              : <span key={`m${delta}`} className="stepper-note text-white/70">{plural(-delta)} menos · plan {planN}</span>}
        </div>
      </div>
      <button onClick={minus} disabled={!canDown} aria-label={done > 0 && n - 1 === done ? `Terminar en ${done}` : `Una ${unit} menos`}
        className="stepper-btn press h-11 w-11 shrink-0 grid place-items-center rounded-full border border-white/15 text-white disabled:opacity-25">
        <Minus size={18} strokeWidth={2.6} />
      </button>
      <div className="w-9 text-center overflow-hidden" aria-live="polite">
        <span key={n} className={`stepper-n block heading text-[1.7rem] leading-none tabular-nums ${delta ? 'text-gold' : 'text-white'} ${dir ? `stepper-n--${dir}` : ''}`}>{n}</span>
      </div>
      <button onClick={plus} aria-label={`Una ${unit} más`}
        className="stepper-btn press h-11 w-11 shrink-0 grid place-items-center rounded-full border border-gold/50 bg-gold/15 text-gold">
        <Plus size={18} strokeWidth={2.6} />
      </button>
    </div>
  )
}
