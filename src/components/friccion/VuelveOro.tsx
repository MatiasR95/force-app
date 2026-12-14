import { useEffect } from 'react'
import { Trophy } from 'lucide-react'
import type { RecordEntry } from '../../lib/records'

// Al cargarse el pago: la app pasa de gris a oro desde el emblema, se publican los
// récords que estaban en reserva y vuelve todo. Una sola vez por pago.

export function VuelveOro({ mes, reserva, onClose }: { mes: string | null; reserva: RecordEntry[]; onClose: () => void }) {
  useEffect(() => { try { navigator.vibrate?.([20, 50, 90]) } catch { /* no-op */ } }, [])
  const top = reserva.slice().sort((a, b) => b.kg - a.kg)[0]
  return (
    <div role="dialog" aria-modal="true" aria-label="Cuota al día"
      className="friccion-oro fixed inset-x-0 top-0 z-[80] max-w-[448px] mx-auto flex flex-col items-center justify-center text-center px-6"
      style={{ height: 'var(--app-vh, 100vh)' }}>
      <div className="friccion-oro-wash" aria-hidden />
      <div className="friccion-oro-emblem relative grid place-items-center h-28 w-28 rounded-full text-ink font-black text-[2.4rem] tracking-[-0.04em]">F</div>
      <div className="relative mt-6 flex flex-col gap-1.5 friccion-rise" style={{ animationDelay: '.35s' }}>
        <div className="text-[0.72rem] font-black uppercase tracking-micro text-gold">Cuota de {mes ?? 'este mes'} · al día</div>
        <h1 className="heading text-white text-[2rem] leading-tight">Gracias. Todo en orden</h1>
        <p className="text-white/65 text-[0.9rem] leading-relaxed">Volvió el oro. Lo que guardamos mientras tanto ya es tuyo.</p>
      </div>
      {top && (
        <div className="relative mt-5 w-full rounded-card border border-gold/45 bg-gold/[0.08] px-4 py-3.5 flex items-center gap-3.5 text-left friccion-rise" style={{ animationDelay: '.6s' }}>
          <Trophy className="text-gold shrink-0" size={30} strokeWidth={1.8} />
          <div className="min-w-0">
            <div className="text-[0.66rem] font-black uppercase tracking-micro text-gold">
              {reserva.length === 1 ? 'Récord publicado' : `${reserva.length} récords publicados`}
            </div>
            <div className="text-white font-bold">{top.kg.toLocaleString('es-AR')} kg · {top.reps} rep{top.reps === 1 ? '' : 's'}</div>
            <div className="text-white/55 text-[0.75rem]">Ya está en la tabla de FORCE</div>
          </div>
        </div>
      )}
      <button onClick={onClose}
        className="relative mt-6 w-full min-h-[52px] rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-sm press friccion-rise" style={{ animationDelay: '.8s' }}>
        Seguir
      </button>
    </div>
  )
}
