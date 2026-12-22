import { useEffect, useRef, useState } from 'react'
import { CreditCard, Check } from 'lucide-react'
import { BottomSheet } from '../ui'
import type { FriccionView } from '../../lib/useFriccion'

// "La puerta": la tarjeta de cuota que aparece al tocar Entrenar con la cuota
// pendiente (escalera de cuota, niveles 1+). Nunca cierra el paso: siempre hay
// "Entrenar igual". Desde el nivel 2, arrancar se mantiene apretado unos segundos.

export function PuertaCuota({ f, onEntrenar, onCerrar }: {
  f: FriccionView; onEntrenar: () => void; onCerrar: () => void
}) {
  const [avisado, setAvisado] = useState(false)
  const pagar = () => {
    const url = f.avisarPago()
    setAvisado(true)
    window.open(url, '_blank', 'noopener')
  }

  return (
    <BottomSheet open onClose={onCerrar} label="Tu cuota">
      <div className="px-5 pt-1 pb-5 flex flex-col gap-4">
        {!avisado ? (
          <>
            <div className="flex items-center gap-3.5">
              <span className="grid place-items-center h-12 w-12 shrink-0 rounded-full bg-gold/15 text-gold"><CreditCard size={22} /></span>
              <div className="min-w-0">
                <div className="text-[0.66rem] font-black uppercase tracking-micro text-gold">Antes de arrancar</div>
                <h2 className="heading text-white text-[1.25rem] leading-tight">Tu cuota de {f.mes ?? 'este mes'} quedó pendiente</h2>
              </div>
            </div>

            {(f.monto || f.recargo) && (
              <div className="flex flex-wrap gap-2.5">
                {f.monto && (
                  <div className="flex-1 rounded-2xl bg-black/50 border border-white/5 px-3.5 py-3">
                    <div className="text-[0.68rem] text-white/55">Cuota</div>
                    <div className="text-white font-bold text-[1.1rem] tabular-nums">{f.monto}</div>
                  </div>
                )}
                {f.recargo && (
                  <div className="flex-1 rounded-2xl bg-black/50 border border-white/5 px-3.5 py-3">
                    <div className="text-[0.68rem] text-white/55">Recargo</div>
                    <div className="text-gold font-bold text-[1.1rem] tabular-nums">+ {f.recargo}</div>
                  </div>
                )}
              </div>
            )}

            <p className="text-white/65 text-[0.82rem] leading-relaxed">
              {f.nivel >= 3
                ? 'Mientras tanto, la app anda sin brillo. Si ya la pagaste, avisanos y lo chequeamos.'
                : f.nivel === 2
                  ? 'Tus récords nuevos quedan guardados y se publican cuando esté al día. Si ya la pagaste, avisanos.'
                  : 'Si ya la pagaste, avisanos y lo chequeamos.'}
            </p>

            <div className="flex flex-col gap-2.5">
              {f.holdMs > 0
                ? <Mantener ms={f.holdMs} onListo={onEntrenar} />
                : (
                  <button onClick={onEntrenar}
                    className="min-h-[52px] rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-sm press">
                    Entrenar igual
                  </button>
                )}
              <button onClick={pagar}
                className="min-h-[48px] rounded-full border border-gold/40 text-gold-pale font-bold text-sm press">
                Ya pagué · avisar a FORCE
              </button>
            </div>
            <p className="text-center text-white/40 text-[0.68rem]">
              {f.puerta === 'diaria' ? 'Se muestra una vez por día' : 'Aparece en cada sesión hasta que esté al día'}
            </p>
          </>
        ) : (
          <div className="flex flex-col items-center text-center gap-3 py-2 friccion-rise">
            <span className="grid place-items-center h-14 w-14 rounded-full bg-gold-fill text-ink"><Check size={26} strokeWidth={2.6} /></span>
            <h2 className="heading text-white text-[1.25rem]">Listo, le avisamos a FORCE</h2>
            <p className="text-white/65 text-[0.82rem] leading-relaxed max-w-[18rem]">
              {f.puedeAvisar
                ? 'Por 72 horas no te mostramos más avisos mientras lo chequeamos. Gracias por avisar.'
                : 'Ya nos avisaste este mes: en cuanto lo carguemos, la app vuelve a la normalidad.'}
            </p>
            <button onClick={onEntrenar}
              className="mt-1 w-full min-h-[52px] rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-sm press">
              Entrenar
            </button>
          </div>
        )}
      </div>
    </BottomSheet>
  )
}

/** Arrancar manteniendo apretado: un anillo dorado se llena y suelta Entrenar. */
function Mantener({ ms, onListo }: { ms: number; onListo: () => void }) {
  const [on, setOn] = useState(false)
  const t = useRef<number | null>(null)
  useEffect(() => () => { if (t.current) window.clearTimeout(t.current) }, [])
  const down = () => {
    setOn(true)
    try { navigator.vibrate?.(10) } catch { /* no-op */ }
    t.current = window.setTimeout(() => {
      try { navigator.vibrate?.([20, 40, 60]) } catch { /* no-op */ }
      onListo()
    }, ms)
  }
  const up = () => { setOn(false); if (t.current) { window.clearTimeout(t.current); t.current = null } }
  const seg = Math.round(ms / 1000)
  return (
    <div className="flex flex-col items-center gap-2 py-1">
      <button
        onPointerDown={down} onPointerUp={up} onPointerLeave={up} onPointerCancel={up}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) down() }}
        onKeyUp={up}
        aria-label={`Mantené apretado ${seg} segundos para arrancar`}
        className="friccion-hold relative h-[7.5rem] w-[7.5rem] rounded-full select-none touch-none">
        <svg viewBox="0 0 120 120" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
          <circle cx="60" cy="60" r="54" fill="none" stroke="rgb(var(--gold-rgb) / 0.15)" strokeWidth="5" />
          <circle cx="60" cy="60" r="54" fill="none" stroke="var(--gold)" strokeWidth="5" strokeLinecap="round"
            strokeDasharray="339.3" className="friccion-hold-ring" data-on={on ? '1' : '0'}
            style={{ ['--hold-ms' as string]: `${ms}ms` }} />
        </svg>
        <span className="absolute inset-[0.8rem] rounded-full grid place-items-center bg-white/[0.04] text-gold-pale font-black text-[0.8rem] tracking-[0.08em] uppercase">
          Arrancar
        </span>
      </button>
      <span className="text-white/55 text-[0.75rem]">{on ? 'Seguí apretando…' : `Mantené ${seg} segundos para arrancar`}</span>
    </div>
  )
}
