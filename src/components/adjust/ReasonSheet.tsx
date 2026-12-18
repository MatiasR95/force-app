import { useEffect, useState, type ReactNode } from 'react'
import { BottomSheet } from '../ui'
import { REASON_LABEL, type AdjustReason } from '../../lib/adjust'

// One sheet for every "it didn't go as planned" decision — skip a lift, cut its
// series short, close the day early. Same shape each time: what happens, why
// (one tap, the likeliest reason already picked), and a single confirm. The
// reason travels to the coach's note, so it's worth the extra tap; it's never
// a gate, though — the confirm works with the preselected one.
export function ReasonSheet({ open, onClose, kicker, title, body, reasons, confirm, onConfirm, secondary, children }: {
  open: boolean; onClose: () => void
  kicker: string; title: string; body?: ReactNode
  reasons: AdjustReason[]
  confirm: string
  onConfirm: (reason: AdjustReason) => void
  /** a softer way out above the reasons ("Volver más tarde") */
  secondary?: { label: string; hint: string; icon?: ReactNode; onClick: () => void }
  children?: ReactNode
}) {
  const [reason, setReason] = useState<AdjustReason>(reasons[0])
  useEffect(() => { if (open) setReason(reasons[0]) }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <BottomSheet open={open} onClose={onClose} label={title}>
      <div className="px-5 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        <div className="kicker">{kicker}</div>
        <h2 className="heading text-2xl text-white mt-0.5 leading-tight">{title}</h2>
        {body && <div className="text-white/55 text-sm mt-1.5 leading-snug">{body}</div>}
        {children}

        {secondary && (
          <button onClick={secondary.onClick}
            className="press mt-4 w-full min-h-[56px] rounded-card border border-white/12 bg-white/[0.04] px-3.5 flex items-center gap-3 text-left">
            {secondary.icon && <span className="shrink-0 h-9 w-9 grid place-items-center rounded-full bg-white/6 text-white/70">{secondary.icon}</span>}
            <span className="flex-1 min-w-0">
              <span className="block font-black text-white text-sm">{secondary.label}</span>
              <span className="block text-[0.7rem] text-white/45 leading-snug">{secondary.hint}</span>
            </span>
          </button>
        )}

        <div className="mt-4 text-[0.55rem] uppercase tracking-micro font-black text-white/40 mb-1.5">
          {secondary ? 'O no lo hacés hoy, porque…' : 'Para tu coach, ¿por qué?'}
        </div>
        <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Motivo">
          {reasons.map((r) => (
            <button key={r} role="radio" aria-checked={reason === r}
              onClick={() => { setReason(r); try { navigator.vibrate?.(6) } catch { /* no-op */ } }}
              className={`why-chip adj-reason min-h-[44px] rounded-card px-3 text-sm font-bold border text-left
                ${reason === r ? 'bg-gold/15 border-gold/55 text-gold' : 'border-white/12 text-white/60'}`}>
              {REASON_LABEL[r]}
            </button>
          ))}
        </div>

        <button onClick={() => { try { navigator.vibrate?.([8, 40, 14]) } catch { /* no-op */ } onConfirm(reason) }}
          className="press mt-5 w-full min-h-[52px] rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-sm">
          {confirm}
        </button>
        <p className="text-[0.62rem] text-white/40 mt-2.5 text-center leading-snug">
          Queda anotado en tu planilla. El plan del coach no cambia.
        </p>
      </div>
    </BottomSheet>
  )
}
