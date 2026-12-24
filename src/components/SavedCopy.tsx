import { useState } from 'react'
import { CloudOff, RefreshCw } from 'lucide-react'
import { localDate } from '../lib/store'

/** "hoy a las 18:40" / "ayer" / "el 21 de diciembre" */
export function savedLabel(at: number, now = new Date()): string {
  const d = new Date(at)
  const days = Math.round((Date.parse(localDate(now) + 'T00:00:00') - Date.parse(localDate(d) + 'T00:00:00')) / 86_400_000)
  if (days <= 0) return `hoy a las ${d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })}`
  if (days === 1) return 'ayer'
  return `el ${d.toLocaleDateString('es-AR', { day: 'numeric', month: 'long' })}`
}

/** No signal: the routine on screen is this phone's copy. One quiet line above the nav
 *  that says how old it is, that nothing they log is lost, and retries on tap. */
export function SavedCopy({ at, onRetry }: { at: number; onRetry: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  const retry = () => {
    if (busy) return
    setBusy(true)
    try { navigator.vibrate?.(8) } catch { /* no-op */ }
    Promise.allSettled([onRetry(), new Promise((r) => window.setTimeout(r, 500))]).then(() => setBusy(false))
  }
  return (
    <div className="saved-copy shrink-0 relative z-30 px-3 pb-2" role="status">
      <button onClick={retry} aria-busy={busy}
        className="press w-full min-h-[3rem] flex items-center gap-3 rounded-card border border-white/12 bg-surface-2/95 px-3.5 py-2 text-left">
        <CloudOff size={17} className="text-gold shrink-0" />
        <span className="flex-1 min-w-0 leading-snug">
          <span className="block text-white text-[0.8rem] font-bold">Sin conexión. Rutina guardada {savedLabel(at)}</span>
          <span className="block text-white/55 text-[0.68rem]">Entrená igual: lo que anotes se manda solo cuando vuelva.</span>
        </span>
        <RefreshCw size={16} className={`text-white/55 shrink-0 ${busy ? 'animate-spin' : ''}`} />
      </button>
    </div>
  )
}
