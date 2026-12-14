import { useState } from 'react'
import { getPaseSellada, localDate, setPaseSellada } from '../../lib/store'
import type { FriccionView } from '../../lib/useFriccion'

// Nivel 4 de la escalera de cuota: llegó una rutina nueva con la cuota impaga. El ciclo
// está, pero se ve sellado; el socio abre UN día por vez ("pase de hoy"), así nunca
// se queda sin entrenar. Al pagar se destapa entero.

/** ¿Ya usó el pase de hoy? */
export function paseDeHoy(): boolean {
  return getPaseSellada() === localDate()
}

export function Sellada({ f, titulo, onAbrir }: { f: FriccionView; titulo?: string; onAbrir: () => void }) {
  const [avisado, setAvisado] = useState(false)
  const abrir = () => { setPaseSellada(localDate()); onAbrir() }
  return (
    <section className="px-4 pt-[calc(var(--safe-top)+1rem)] pb-24 flex flex-col gap-4 friccion-rise">
      <div>
        <div className="text-[0.7rem] font-black uppercase tracking-micro text-gold">Tu nueva rutina está lista</div>
        <h1 className="heading text-white text-[1.7rem] leading-tight mt-1">{titulo ?? 'Ciclo nuevo'}</h1>
        <p className="text-white/65 text-[0.88rem] leading-relaxed mt-1.5">
          Tu coach ya la armó. Se destapa entera cuando la cuota de {f.mes ?? 'este mes'} esté al día.
        </p>
      </div>

      <div className="friccion-sobre relative rounded-[1.5rem] h-[12.5rem] overflow-hidden border border-white/10" aria-hidden>
        <svg viewBox="0 0 350 200" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
          <path d="M0 0 L175 100 L350 0" fill="none" stroke="rgb(var(--fg-rgb) / 0.10)" strokeWidth="1.5" />
          <path d="M0 200 L140 88 M350 200 L210 88" fill="none" stroke="rgb(var(--fg-rgb) / 0.06)" strokeWidth="1.5" />
        </svg>
        <span className="friccion-sello absolute left-1/2 top-[50%] -translate-x-1/2 -translate-y-1/2 h-[5.25rem] w-[5.25rem] rounded-full grid place-items-center">
          <span className="font-black text-[1.9rem] tracking-[-0.04em] text-black/80">F</span>
        </span>
      </div>

      {!avisado ? (
        <div className="flex flex-col gap-2.5">
          <button onClick={abrir} className="min-h-[52px] rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide text-sm press">
            Abrir solo el día de hoy
          </button>
          <button onClick={() => { const u = f.avisarPago(); setAvisado(true); window.open(u, '_blank', 'noopener') }}
            className="min-h-[48px] rounded-full border border-white/20 text-white/85 font-bold text-sm press">
            Ya pagué · avisar a FORCE
          </button>
          <p className="text-center text-white/45 text-[0.75rem]">Un pase por día: nunca te quedás sin entrenar.</p>
        </div>
      ) : (
        <p className="text-center text-white/70 text-[0.85rem] leading-relaxed">
          Gracias por avisar. {f.puedeAvisar ? 'Por 72 horas queda todo abierto mientras lo chequeamos.' : 'En cuanto lo carguemos, se destapa.'}
        </p>
      )}
    </section>
  )
}
