import { useEffect, type ReactNode } from 'react'
import { ChevronLeft, Flame, Pause, Play, Plus, SkipForward, Trophy, Undo2 } from 'lucide-react'
import { NumberTicker } from '../NumberTicker'
import { SessionSignature } from '../SessionSignature'
import { useRest } from '../RestTimer'
import { startRest, pauseRest, resumeRest, resetRest, extendRest } from '../../lib/restTimer'
import { getRestPref } from '../../lib/store'

// El muelle de Entrenar (dic 2026): the two things a member touches between sets,
// "marcar" and "descansar", always under the thumb.
//
// The gold button used to live at the end of the scroll. On a three-lift circuit it sat
// below the fold on every round (812 px tall phone: button at 812), and behind it the
// pause needed another scroll. Here nothing moves: row one is where you are (back,
// volume, pause, skip), row two is the only gold button on the screen.

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const buzz = (p: number) => { try { navigator.vibrate?.(p) } catch { /* no-op */ } }

export interface DockUndo { id: number; label: string }

export function Dock({ primary, charge, burst, big, onBack, onSkip, skipLabel, showRest, totalKg, pulses, gain, undo, onUndo, onUndoGone, undoMs }: {
  primary: { label: string; icon: ReactNode; onClick: () => void; quiet?: boolean }
  /** the record charge: how full the ring is, and how many series are left */
  charge: { pct: number; left: number } | null
  burst: boolean
  /** Modo Simple: a taller button */
  big?: boolean
  onBack?: () => void
  onSkip?: () => void
  skipLabel: string
  showRest: boolean
  totalKg: number
  pulses: number[]
  gain: { kg: number; id: number } | null
  undo: DockUndo | null
  onUndo: () => void
  onUndoGone: () => void
  undoMs: number
}) {
  return (
    <div className="dock cq">
      {undo && <UndoChip key={undo.id} undo={undo} ms={undoMs} onUndo={onUndo} onGone={onUndoGone} />}
      <div className="dock-row">
        <button onClick={onBack} disabled={!onBack} aria-label="Volver al paso anterior" className="dock-round press"><ChevronLeft size={20} /></button>
        {/* Live volume + la firma: the total says how much, the waveform says what the
            session LOOKED like, one bar per marked set, sized by its kilos. */}
        <div className="dock-vol" aria-label={totalKg > 0 ? `Volumen de hoy: ${totalKg} kilos` : undefined}>
          {pulses.length > 0 && <SessionSignature peaks={pulses} height={16} className="dock-sig" />}
          {totalKg > 0 && <span className="dock-kg"><NumberTicker value={totalKg} /> kg</span>}
          {gain && <span key={gain.id} className="vol-pop">+{Math.round(gain.kg).toLocaleString('es-AR')} kg</span>}
        </div>
        {showRest && <RestChip />}
        {onSkip
          ? <button onClick={onSkip} aria-label={skipLabel} className="dock-skip press"><span>Saltar</span><SkipForward size={16} /></button>
          : <span className="dock-skip" aria-hidden />}
      </div>
      <div className={`dock-main ${charge ? 'pr-charge' : ''} ${charge && charge.left <= 1 ? 'pr-charge--armed' : ''} ${burst ? 'pr-burst' : ''}`}
        style={charge ? ({ ['--charge' as string]: charge.pct }) : undefined}>
        {/* La carga de récord, in words: the ring alone would be decoration */}
        {charge && (
          <span className="dock-pr"><Trophy size={12} /> {charge.left <= 1 ? 'Récord en esta serie' : `Récord a ${charge.left} series`}</span>
        )}
        <button onClick={primary.onClick} className={`dock-cta press ${big ? 'dock-cta--big' : ''} ${primary.quiet ? 'dock-cta--quiet' : 'btn-glow bg-gold-fill text-ink'}`}>
          {primary.icon}<span key={primary.label} className="dock-cta-t">{primary.label}</span>
        </button>
      </div>
    </div>
  )
}

/** The pause, one tap away. Idle it offers the member's own rest; running it is a small
 *  dial (tap = pause) with +30 beside it. The full dial, the breathing guide and the
 *  time setting stay in the card up in the scroll. */
function RestChip() {
  const { state, remaining } = useRest()
  const pref = getRestPref()
  if (state.status === 'idle') return (
    <button onClick={() => { buzz(10); startRest(pref) }} className="rest-chip press" aria-label={`Empezar el descanso de ${fmt(pref)}`}>
      <Play size={13} fill="currentColor" /><b>{fmt(pref)}</b>
    </button>
  )
  if (state.status === 'done') return (
    <button onClick={() => resetRest()} className="rest-chip rest-chip--done press" aria-label="Terminó el descanso">
      <Flame size={15} /><b>¡Metele!</b>
    </button>
  )
  const total = state.total ?? pref
  const p = total > 0 ? Math.min(1, Math.max(0, remaining / total)) : 0
  const running = state.status === 'running'
  return (
    <div className={`rest-chip rest-chip--on ${running && remaining <= 5 ? 'rest-chip--last' : ''}`} style={{ ['--p' as string]: p }}>
      <button onClick={() => { buzz(8); (running ? pauseRest : resumeRest)() }} className="rest-chip-t press"
        aria-label={running ? `Quedan ${remaining} segundos. Pausar el descanso` : 'Seguir el descanso'}>
        {running ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}<b>{fmt(remaining)}</b>
      </button>
      {running && <button onClick={() => { buzz(8); extendRest(30) }} aria-label="Sumar 30 segundos" className="rest-chip-x press"><Plus size={11} strokeWidth={3.2} />30</button>}
    </div>
  )
}

/** "Serie 2 marcada · Deshacer": a few seconds to take back a slip of the thumb. */
function UndoChip({ undo, ms, onUndo, onGone }: { undo: DockUndo; ms: number; onUndo: () => void; onGone: () => void }) {
  useEffect(() => { const t = window.setTimeout(onGone, ms); return () => window.clearTimeout(t) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="undo-chip" role="status" style={{ ['--ms' as string]: `${ms}ms` }}>
      <span className="undo-t">{undo.label}</span>
      <button onClick={onUndo} className="press"><Undo2 size={14} strokeWidth={2.6} /> Deshacer</button>
      <i aria-hidden />
    </div>
  )
}
