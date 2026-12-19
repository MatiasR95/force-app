import { useEffect, useMemo, useState } from 'react'
import { BottomSheet } from '../ui'
import { AnimatedExercise } from '../AnimatedExercise'
import { swapOptions } from '../../lib/swaps'
import { REASONS, REASON_LABEL, type AdjustReason, type Swap } from '../../lib/adjust'
import type { WeekLift } from '../../lib/pull'
import type { MovementPattern } from '../../lib/types'
import { setsReps, loadText, liftName } from '../TechniqueChips'
import { ArrowLeftRight, CalendarDays, Check, ChevronDown, Undo2 } from 'lucide-react'

const buzz = (p: number | number[]) => { try { navigator.vibrate?.(p) } catch { /* no-op */ } }

// "Cambiar ejercicio", in the moment. Two sources, best first:
//  · DE TU SEMANA — the lifts of your own plan, ranked by how well they do this one's
//    job. A day still to do lends the lift itself (it is trained in this one's place and
//    noted on ITS day's row, like Sumar de otro día); a day already trained lends the
//    name only.
//  · MISMO TRABAJO, OTRA HERRAMIENTA — the S&C table (rack taken, shoulder complains),
//    plus anything typed.
// The coach's lift stays in the sheet — the swap only lands in the note.
export function SwapSheet({ open, onClose, original, pattern, current, onPick, onUndo, week = [], week_n, onPickWeek, relay, onUndoRelay }: {
  open: boolean; onClose: () => void
  original: string; pattern: MovementPattern
  current?: Swap
  onPick: (swap: Swap) => void
  onUndo: () => void
  /** lifts of the other days of the plan (weekLifts) */
  week?: WeekLift[]
  /** the plan week (for the rows' numbers) */
  week_n?: number
  onPickWeek?: (w: WeekLift) => void
  /** this lift is already a stand-in from another day: the name of the one it replaced */
  relay?: string
  onUndoRelay?: () => void
}) {
  const options = useMemo(() => swapOptions(original, pattern), [original, pattern])
  const [pick, setPick] = useState<string>('')
  const [wk, setWk] = useState<WeekLift | null>(null)
  const [more, setMore] = useState(false)
  const [custom, setCustom] = useState('')
  const [reason, setReason] = useState<AdjustReason>(REASONS.swap[0])
  useEffect(() => {
    if (!open) return
    const cur = current?.name ?? ''
    setPick(options.includes(cur) ? cur : '')
    setCustom(cur && !options.includes(cur) && !week.some((w) => nameOf(w) === cur) ? cur : '')
    setWk(cur ? week.find((w) => nameOf(w) === cur) ?? null : null)
    setReason(current?.reason ?? REASONS.swap[0])
    setMore(false)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const fit = week.filter((w) => w.score >= 2)
  const shown = more ? week : (fit.length ? fit.slice(0, 4) : week.slice(0, 3))
  const hidden = week.length - shown.length

  const name = (wk ? nameOf(wk) : custom.trim() || pick).slice(0, 60)
  const confirm = () => {
    if (!name) return
    buzz([8, 40, 14])
    // a lift of a day still to do keeps its identity: it is pulled, not renamed
    if (wk?.pending && onPickWeek) { onPickWeek(wk); return }
    onPick({ ...(current?.name === name ? current : {}), name, reason })
  }
  const choose = (w: WeekLift | null, alt = '') => { setWk(w); setPick(alt); setCustom(''); buzz(6) }

  return (
    <BottomSheet open={open} onClose={onClose} label="Cambiar ejercicio">
      <div className="px-5 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        <div className="kicker flex items-center gap-1.5"><ArrowLeftRight size={12} /> Cambiar ejercicio</div>
        <h2 className="heading text-2xl text-white mt-0.5 leading-tight">En lugar de {relay ?? original}</h2>
        {relay && (
          <p className="text-white/55 text-sm mt-1 leading-snug">Hoy lo estás haciendo con <b className="text-gold">{original}</b>.</p>
        )}

        <div className="mt-4 max-h-[56vh] overflow-y-auto -mx-1 px-1 no-scrollbar">
          {week.length > 0 && (
            <section aria-label="De tu semana">
              <div className="flex items-center gap-1.5 text-[0.58rem] uppercase tracking-micro font-black text-gold mb-1.5">
                <CalendarDays size={12} /> De tu semana
              </div>
              <div className="space-y-1.5" role="radiogroup">
                {shown.map((w, k) => {
                  const on = wk?.ex.id === w.ex.id
                  return (
                    <button key={w.ex.id} role="radio" aria-checked={on} style={{ ['--i' as string]: k }}
                      onClick={() => choose(w)}
                      className={`swap-opt press w-full flex items-center gap-3 rounded-card border p-2 pr-3 text-left
                        ${on ? 'border-gold/60 bg-gold/[0.10]' : 'border-white/10 bg-white/[0.03]'}`}>
                      <AnimatedExercise name={w.ex.name} pattern={w.ex.pattern} size="thumb" />
                      <span className="flex-1 min-w-0">
                        <span className="flex items-center gap-1.5">
                          <span className={w.pending ? 'pull-tag shrink-0' : 'pull-tag pull-tag--done shrink-0'}>{w.dayLabel}</span>
                          {w.big && <span className="text-[0.52rem] uppercase tracking-micro font-black text-gold shrink-0">Big One</span>}
                          {w.score >= 2 && <span className="text-[0.52rem] uppercase tracking-micro font-black text-white/40 shrink-0">mismo trabajo</span>}
                        </span>
                        <span className={`block font-bold text-sm truncate mt-0.5 ${on ? 'text-white' : 'text-white/80'}`}>{nameOf(w)}</span>
                        <span className="block text-[0.68rem] text-white/45 truncate">
                          {setsReps(w.ex, week_n ?? 1)}{loadText(w.ex, week_n ?? 1) !== '—' ? ` · ${loadText(w.ex, week_n ?? 1)}` : ''}
                          {w.pending ? '' : ' · ese día ya lo hiciste'}
                        </span>
                      </span>
                      <span className={`swap-tick shrink-0 h-6 w-6 grid place-items-center rounded-full border-2
                        ${on ? 'bg-gold border-gold text-ink' : 'border-white/15 text-transparent'}`}>
                        <Check size={13} strokeWidth={3} />
                      </span>
                    </button>
                  )
                })}
              </div>
              {hidden > 0 && (
                <button onClick={() => setMore(true)}
                  className="press mt-1.5 w-full min-h-[44px] rounded-card text-white/55 text-xs font-bold flex items-center justify-center gap-1.5">
                  Ver toda tu semana ({hidden} más) <ChevronDown size={14} />
                </button>
              )}
              {wk && (
                <p key={wk.ex.id} className="swap-opt mt-2 text-[0.72rem] text-white/55 leading-snug">
                  {wk.pending
                    ? <>Va en lugar de {relay ?? original} y queda anotado en el <b className="text-white/75">{wk.dayLabel}</b>{wk.big ? ': ese día queda hecho.' : '.'}</>
                    : <>El {wk.dayLabel} ya lo hiciste: se anota como un cambio, con su nombre.</>}
                </p>
              )}
            </section>
          )}

          <div className={`text-[0.58rem] uppercase tracking-micro font-black text-white/40 mb-1.5 ${week.length ? 'mt-5' : ''}`}>
            Mismo trabajo, otra herramienta
          </div>
          <div className="space-y-1.5" role="radiogroup" aria-label="Alternativas">
            {options.map((o, k) => {
              const on = pick === o && !custom.trim() && !wk
              return (
                <button key={o} role="radio" aria-checked={on}
                  onClick={() => choose(null, o)}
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

          <input value={custom} onChange={(e) => { setCustom(e.target.value); if (e.target.value) setWk(null) }} maxLength={60}
            placeholder="Otro: escribí cuál hiciste"
            className={`mt-2 w-full min-h-[48px] rounded-card bg-white/5 border px-3 text-sm text-white placeholder:text-white/30 outline-none
              ${custom.trim() ? 'border-gold/50' : 'border-white/10'}`} />

          {!wk?.pending && (
            <>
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
            </>
          )}
        </div>

        <div className="mt-4 flex gap-2">
          {(current || relay) && (
            <button onClick={relay ? onUndoRelay : onUndo} aria-label={`Volver a ${relay ?? original}`}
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

const nameOf = (w: WeekLift) => liftName(w.ex) || w.ex.name
