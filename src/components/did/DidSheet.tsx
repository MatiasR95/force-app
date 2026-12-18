import { useEffect, useMemo, useState } from 'react'
import { BottomSheet } from '../ui'
import { DrumWheel, kgValues, intValues } from './DrumWheel'
import { Fix } from './Correction'
import { RotateCcw, Check, CopyCheck } from 'lucide-react'

// "Lo que hiciste" — the edit sheet. Three drums (kg · reps · series) under one
// ruled lens, the coach's plan above in chalk, and a live correction line that
// shows exactly what will reach the coach's sheet. One save = one write, so a
// member rolling from 25 to 32,5 never sends eight half-edits.

export interface DidValues { kg: number | null; reps: number | null; sets: number | null }

// per side = the gym's real discs (see PlateCalc); free weight / stack = usual jumps
const DISC_STEPS = [0.5, 1, 1.25, 1.5, 2, 2.5]
const LOAD_STEPS = [0.5, 1, 2, 2.5, 5]
const WHY = ['Me sentí fuerte', 'Me costó', 'Molestia', 'Faltaba disco o máquina', 'Por tiempo']

export function DidSheet({ open, onClose, title, kicker, plan, initial, perSide, showSets = true, showKg = true,
  series, onSave, initialComment = '', hideWhy = false }: {
  open: boolean; onClose: () => void
  title: string; kicker: string
  /** the coach's prescription for this week (what the chalk shows) */
  plan: DidValues
  initial: DidValues
  perSide: boolean
  showSets?: boolean; showKg?: boolean
  /** per-series mode: "Serie 2 de 4" + the "apply to the following series" toggle */
  series?: { index: number; count: number }
  initialComment?: string
  /** no "why" chips (the caller already asked, e.g. a swap's reason) */
  hideWhy?: boolean
  onSave: (v: DidValues, extra: { comment: string; applyRest: boolean }) => void
}) {
  const [kg, setKg] = useState(initial.kg ?? plan.kg ?? 0)
  const [reps, setReps] = useState(initial.reps ?? plan.reps ?? 0)
  const [sets, setSets] = useState(initial.sets ?? plan.sets ?? 0)
  const [step, setStep] = useState(perSide ? 1.25 : 2.5)
  const [anchor, setAnchor] = useState(kg)
  const [comment, setComment] = useState(initialComment)
  const [applyRest, setApplyRest] = useState(false)
  const [saved, setSaved] = useState(false)

  // every time it opens, start from what's logged (or the plan)
  useEffect(() => {
    if (!open) return
    const k = initial.kg ?? plan.kg ?? 0
    setKg(k); setAnchor(k)
    setReps(initial.reps ?? plan.reps ?? 0)
    setSets(initial.sets ?? plan.sets ?? 0)
    setComment(initialComment); setApplyRest(false); setSaved(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // the kg list only rebuilds when the step changes or a typed number falls off it
  const kgList = useMemo(() => kgValues(anchor, step, plan.kg), [anchor, step, plan.kg])
  useEffect(() => { if (!kgList.some((v) => Math.abs(v - kg) < 1e-6)) setAnchor(kg) }, [kg, kgList])
  const repList = useMemo(() => intValues(0, Math.max(30, (plan.reps ?? 0) + 15, reps + 5)), [plan.reps, reps])
  const setList = useMemo(() => intValues(1, Math.max(10, (plan.sets ?? 0) + 4, sets + 2)), [plan.sets, sets])

  const kgOn = showKg && (plan.kg != null || initial.kg != null || kg > 0)
  const changed = (kgOn && plan.kg !== kg && !(plan.kg == null && kg === 0))
    || (plan.reps != null && plan.reps !== reps) || (showSets && plan.sets != null && plan.sets !== sets)
  const unit = perSide ? 'kg/lado' : 'kg'

  const save = () => {
    setSaved(true)
    try { navigator.vibrate?.([8, 40, 14]) } catch { /* no-op */ }
    onSave({ kg: kgOn ? kg : null, reps, sets: showSets ? sets : plan.sets }, { comment: comment.trim(), applyRest })
    window.setTimeout(onClose, 380)
  }
  const reset = () => {
    setKg(plan.kg ?? 0); setReps(plan.reps ?? 0); setSets(plan.sets ?? 0)
    try { navigator.vibrate?.(6) } catch { /* no-op */ }
  }
  const cols = [kgOn, true, showSets].filter(Boolean).length

  return (
    <BottomSheet open={open} onClose={onClose} label="Lo que hiciste">
      <div className="px-5 pb-2">
        <div className="kicker">{kicker}</div>
        <h2 className="heading text-2xl text-white mt-0.5 leading-tight">{series ? `Serie ${series.index + 1} de ${series.count}` : title}</h2>
        {series && <div className="text-white/55 text-sm font-bold truncate">{title}</div>}

        {/* the plan, in chalk */}
        <div className="mt-3 flex items-center gap-2 text-[0.7rem]">
          <span className="uppercase tracking-micro font-black text-white/40">Plan del coach</span>
          <span className="h-px flex-1 bg-white/10" />
          <span className="font-bold text-white/60 tabular-nums">
            {[plan.reps != null ? `${plan.reps}${showSets && plan.sets != null ? ` × ${plan.sets}` : ' reps'}` : '',
              kgOn && plan.kg != null ? `${plan.kg.toLocaleString('es-AR')} ${unit}` : ''].filter(Boolean).join(' · ') || '—'}
          </span>
        </div>

        {/* the drums, one ruled lens across them */}
        <div className="grid gap-2 mt-4 mb-1.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} aria-hidden>
          {kgOn && <span className="drum-label">{perSide ? 'Kg x lado' : 'Kg'}</span>}
          <span className="drum-label">Reps</span>
          {showSets && <span className="drum-label">Series</span>}
        </div>
        <div className="drum-set" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          <div className="drum-lens" aria-hidden />
          {kgOn && <DrumWheel label={perSide ? 'Kg x lado' : 'Kg'} values={kgList} value={kg} onChange={setKg} planValue={plan.kg} decimal />}
          <DrumWheel label="Reps" values={repList} value={reps} onChange={setReps} planValue={plan.reps} />
          {showSets && <DrumWheel label="Series" values={setList} value={sets} onChange={setSets} planValue={plan.sets} />}
        </div>

        {kgOn && (
          <div className="mt-3 flex items-center gap-1">
            <span className="text-[0.55rem] uppercase tracking-micro font-black text-white/40 mr-1 shrink-0">De a</span>
            {(perSide ? DISC_STEPS : LOAD_STEPS).map((s) => (
              <button key={s} onClick={() => { setAnchor(kg); setStep(s) }} aria-label={`Saltos de ${s.toLocaleString('es-AR')} kg`}
                className={`why-chip flex-1 min-w-0 min-h-[36px] rounded-full text-xs font-black border tabular-nums
                  ${step === s ? 'bg-gold/20 border-gold/55 text-gold' : 'border-white/12 text-white/50'}`}>
                {s.toLocaleString('es-AR')}
              </button>
            ))}
          </div>
        )}

        {/* the live correction: exactly what the coach will read */}
        <div className="mt-4 rounded-card border border-white/10 bg-white/[0.03] px-3.5 py-3 min-h-[3.4rem] flex items-center">
          {changed ? (
            <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-base">
              {kgOn && <Fix key={`k${kg}`} plan={plan.kg} did={kg} unit={unit} play />}
              <Fix key={`r${reps}`} plan={plan.reps} did={reps} unit="reps" play delta={false} />
              {showSets && <Fix key={`s${sets}`} plan={plan.sets} did={sets} unit="series" play delta={false} />}
            </div>
          ) : (
            <span className="text-sm text-white/45 font-bold">Igual que el plan. Girá un número si hiciste otra cosa.</span>
          )}
        </div>

        {series && series.index < series.count - 1 && (
          <button onClick={() => setApplyRest((a) => !a)} aria-pressed={applyRest}
            className={`why-chip mt-3 min-h-[44px] w-full flex items-center gap-2.5 px-3 rounded-card border text-sm font-bold
              ${applyRest ? 'border-gold/50 bg-gold/10 text-gold' : 'border-white/10 text-white/60'}`}>
            <CopyCheck size={16} /> Usar también en las series que siguen
          </button>
        )}

        {/* a quick "why" for the coach — optional */}
        {!hideWhy && <div className="mt-4">
          <div className="text-[0.55rem] uppercase tracking-micro font-black text-white/40 mb-1.5">¿Querés contarle por qué? (opcional)</div>
          <div className="flex flex-wrap gap-1.5">
            {WHY.map((w) => (
              <button key={w} onClick={() => setComment((c) => (c === w ? '' : w))}
                className={`why-chip min-h-[34px] px-3 rounded-full text-xs font-bold border
                  ${comment === w ? 'bg-gold/20 border-gold/55 text-gold' : 'border-white/12 text-white/55'}`}>
                {w}
              </button>
            ))}
          </div>
          <input value={comment} onChange={(e) => setComment(e.target.value)} maxLength={140}
            placeholder="O escribilo con tus palabras"
            className="mt-2 w-full min-h-[44px] rounded-card bg-white/5 border border-white/10 px-3 text-sm text-white placeholder:text-white/30 focus:border-gold/40 outline-none" />
        </div>}

        <div className="mt-5 flex gap-2">
          {changed && (
            <button onClick={reset} aria-label="Volver al plan del coach"
              className="press min-h-[52px] px-4 rounded-card border border-white/12 text-white/65 font-bold text-sm flex items-center gap-1.5">
              <RotateCcw size={16} /> Plan
            </button>
          )}
          <button onClick={save} data-saved={saved ? '' : undefined}
            className="did-save press flex-1 min-h-[52px] rounded-card bg-gold text-ink font-black text-sm flex items-center justify-center gap-2">
            {saved ? <><Check size={18} /> Anotado</> : changed ? 'Guardar · lo ve tu coach' : 'Lo hice como el plan'}
          </button>
        </div>
        <p className="text-[0.62rem] text-white/40 mt-2.5 text-center leading-snug">
          {changed ? 'Se anota en tu planilla, con el número del coach guardado al lado.' : 'Queda registrado que lo cumpliste.'}
        </p>
      </div>
    </BottomSheet>
  )
}
