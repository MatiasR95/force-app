import { useState } from 'react'
import { Banknote, BadgeCheck, Copy, Check, MessageCircle, Users } from 'lucide-react'
import { BottomSheet } from './ui'
import { cuotasQueFaltan, fechaCorta, formatARS, mesDe, type PagoConfig, type PagoGrupo, type PagoInfo } from '../lib/pagos'

/** La cuota en Perfil (Inicio usa su propio widget: `src/lib/cuotaResumen.ts`).
 *
 *  Tres reglas fijas (docs/PLAN-PAGOS.md §1):
 *   1. Nunca bloquea Entrenar. Avisa y nada más.
 *   2. Nunca acusa: la planilla se carga a mano, así que "pendiente" puede estar
 *      viejo. Todo estado sin pago ofrece avisar.
 *   3. Nadie ve la cuota de otro: esto no va a ningún tablero compartido.
 */
export function PagoPerfil({ pago, config, onVer }: { pago: PagoInfo; config: PagoConfig; onVer?: () => void }) {
  const [comoPagar, setComoPagar] = useState(false)
  const mes = mesDe(pago.periodo)
  const monto = pago.monto != null ? formatARS(pago.monto) : null
  const g = pago.grupo

  // A quien le pagan la cuota no se le reclama nada, ni acá. Se le cuenta quién la
  // paga y si ya figura registrada, sin monto, sin botón y sin días de atraso: la
  // plata no pasa por sus manos.
  if (g && !g.soyPagador) {
    const cubierto = pago.estado === 'al_dia'
    return (
      <div className="flex items-start gap-2.5">
        <Users size={18} className="text-gold shrink-0 mt-0.5" />
        <p className="text-white/80 text-sm min-w-0">
          Tu cuota de {mes} la paga {g.pagador}.{' '}
          {cubierto
            ? <span className="text-gold font-bold">Al día</span>
            : <span className="text-white/45">Todavía no figura registrada.</span>}
        </p>
      </div>
    )
  }

  if (pago.estado === 'al_dia') {
    return (
      <div className="flex items-start gap-2.5">
        <BadgeCheck size={18} className="text-gold shrink-0 mt-0.5" />
        <p className="text-white/80 text-sm min-w-0">
          {g?.soyPagador ? <>Las {g.cuotasTotales} cuotas de {mes} ({listaMiembros(g)})</> : <>Cuota de {mes}</>}{' '}
          <span className="text-gold font-bold">al día</span>.
          {pago.pagadoEl && (
            <span className="text-white/45"> Pagaste el {fechaCorta(pago.pagadoEl)}
              {pago.medio ? ` · ${pago.medio.toLowerCase()}` : ''}.</span>
          )}
        </p>
      </div>
    )
  }

  return (
    <>
      <div className="flex items-start gap-2.5">
        <Banknote size={18} className="text-gold shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="text-white/85 text-sm">
            {cuotasQueFaltan(g) ? `${cuotasQueFaltan(g)} de ${mes}` : `Cuota de ${mes} pendiente`}{monto ? ` · ${monto}` : ''}.
          </p>
          <div className="flex items-center gap-3 mt-1.5">
            <button onClick={() => (onVer ? onVer() : setComoPagar(true))} className="text-gold text-xs font-black uppercase tracking-wide">
              Cómo pagar
            </button>
            <YaLaPague config={config} mes={mes} />
          </div>
        </div>
      </div>
      <ComoPagar open={comoPagar} onClose={() => setComoPagar(false)} config={config} monto={monto} />
    </>
  )
}

/** "vos, Mica y Cintia" — el grupo escrito como lo diría una persona. */
function listaMiembros(g: PagoGrupo): string {
  const otros = g.miembros.filter((m) => m !== g.pagador)
  if (!otros.length) return 'vos'
  if (otros.length === 1) return `vos y ${otros[0]}`
  return `vos, ${otros.slice(0, -1).join(', ')} y ${otros[otros.length - 1]}`
}

/** La salida cuando la planilla está atrasada: el socio que ya pagó avisa en vez
 *  de quedarse mirando un cartel que dice que debe. */
function YaLaPague({ config, mes }: { config: PagoConfig; mes: string }) {
  return (
    <a href={`https://wa.me/${config.whatsapp ?? ''}?text=${encodeURIComponent(
      `¡Hola! Ya aboné la cuota de ${mes}. Les aviso para que lo registren.`)}`}
      target="_blank" rel="noreferrer"
      className="text-white/60 text-xs font-bold px-2 py-2.5 active:scale-95">
      Ya la pagué
    </a>
  )
}

/** Efectivo primero, que es lo que el gym prefiere, y transferencia como alternativa
 *  cómoda. Ninguna de las dos con culpa. */
function ComoPagar({ open, onClose, config, monto }: {
  open: boolean; onClose: () => void; config: PagoConfig; monto: string | null
}) {
  return (
    <BottomSheet open={open} onClose={onClose} label="Cómo pagar">
      <div className="px-4 pb-2">
        <div className="kicker mb-1">Cómo pagar</div>
        {monto && <div className="text-gold text-2xl font-black tabular-nums">{monto}</div>}

        <div className="rounded-card border border-gold/40 bg-gold/[0.10] p-4 mt-4">
          <div className="flex items-start gap-3">
            <Banknote size={20} className="text-gold shrink-0 mt-0.5" />
            <div>
              <p className="text-white font-bold text-sm leading-snug">
                Si podés, preferimos efectivo en el local. Nos da una mano enorme.
              </p>
              <p className="text-white/70 text-xs mt-1">Se lo dejás a Matías o a Fer cuando venís a entrenar.</p>
            </div>
          </div>
        </div>

        <div className="card p-4 mt-3">
          <p className="text-white/70 text-xs mb-3">Si te queda más cómodo, transferí:</p>
          <CopiaCampo label="Alias" valor={config.alias} />
          {config.cvu && <CopiaCampo label="CVU" valor={config.cvu} />}
          {config.titular && (
            <div className="flex items-center justify-between gap-3 py-2">
              <span className="text-white/45 text-xs uppercase tracking-wide font-bold">Titular</span>
              <span className="text-white text-sm font-bold truncate">{config.titular}</span>
            </div>
          )}
        </div>

        <a href={`https://wa.me/${config.whatsapp ?? ''}`} target="_blank" rel="noreferrer"
          className="mt-3 w-full rounded-card border border-white/10 bg-white/[0.03] p-3.5 flex items-center gap-3 active:scale-[0.99]">
          <MessageCircle size={18} className="text-gold shrink-0" />
          <span className="text-white/80 text-sm">¿Alguna duda con la cuota? Escribinos.</span>
        </a>
      </div>
    </BottomSheet>
  )
}

/** Un dato + copiar. El alias se tipea mal siempre; copiarlo es el camino corto. */
function CopiaCampo({ label, valor }: { label: string; valor: string }) {
  const [copiado, setCopiado] = useState(false)
  const copiar = () => {
    navigator.clipboard?.writeText(valor).then(() => {
      setCopiado(true)
      try { navigator.vibrate?.(8) } catch { /* no-op */ }
      window.setTimeout(() => setCopiado(false), 1600)
    }).catch(() => { /* sin permiso de portapapeles: el valor está a la vista igual */ })
  }
  return (
    <div className="flex items-center justify-between gap-3 py-2 border-b border-white/10 last:border-0">
      <span className="text-white/45 text-xs uppercase tracking-wide font-bold shrink-0">{label}</span>
      <button onClick={copiar}
        className="flex items-center gap-2 min-w-0 min-h-[44px] active:scale-95"
        aria-label={`Copiar ${label}`}>
        <span className="text-white text-sm font-bold truncate">{valor}</span>
        {copiado
          ? <Check size={16} className="text-gold shrink-0" />
          : <Copy size={16} className="text-white/40 shrink-0" />}
      </button>
    </div>
  )
}
