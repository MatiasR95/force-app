import { useId } from 'react'
import type { ExerciseRow } from '../lib/types'
import { BottomSheet } from '../components/ui'
import { TechniqueChips, LiftName, setsReps, loadText, liftTitle } from '../components/TechniqueChips'
import { SheetSays } from '../components/SheetSays'
import { PlateCalc } from '../components/PlateCalc'
import { LastTime } from '../components/LastTime'
import { StoryCard } from '../components/lift/LiftStory'
import { liftHist } from '../lib/liftLog'
import { DoneCard } from '../components/did/DoneBits'
import { isDeadliftName } from '../lib/plates'
import { ExerciseMedia } from '../components/ExerciseMedia'
import { PATTERN_LABEL } from '../lib/media'
import { resolveWeek, liftOfWeek } from '../lib/week'

export function ExerciseSheet({ ex: row, week = 1, onClose }: {
  ex: ExerciseRow | null; week?: number; onClose: () => void
}) {
  // (closing keeps the last one on screen: BottomSheet holds its content while it leaves)
  // a variation week trains a different lift — show THAT one (name, media, cues)
  const ex = row ? liftOfWeek(row, week) : null
  const res = ex ? resolveWeek(ex, week) : null
  const load = res?.load ?? null
  return (
    <BottomSheet open={!!ex} onClose={onClose} label={ex ? liftTitle(ex) : "Ejercicio"}>
      {ex && (
        <div className="px-5 pb-8">
          <div className="relative -mx-5 mb-4 h-52 overflow-hidden">
            <ExerciseMedia slug={ex.slug} pattern={ex.pattern} name={ex.name} />
            <div className="absolute inset-0" style={{ background: 'var(--grad-photo)' }} />
            <div className="absolute bottom-3 left-5 right-5">
              <div className="kicker">
                {PATTERN_LABEL[ex.pattern]}{res?.substitution ? ` · variante semana ${week}` : ''}
              </div>
              <h2 className="heading text-2xl text-white mt-1"><LiftName ex={ex} /></h2>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Mini label="Reps × series" value={setsReps(ex, week)} />
            <Mini label="Carga" value={loadText(ex, week)} />
          </div>

          <DoneCard ex={ex} week={week} />

          {liftHist(ex.name) ? <StoryCard name={ex.name} /> : <div><LastTime ex={ex} /></div>}

          <SheetSays ex={ex} week={week} className="mt-3" />
          <TechniqueChips ex={ex} week={week} />

          <LoadProgression ex={ex} />

          {load && load.value != null && load.perSide && (
            <div className="mt-4"><PlateCalc perSideKg={load.value} deadlift={isDeadliftName(ex.name)} /></div>
          )}

          {ex.notes && (
            <div className="mt-4 rounded-card bg-white/5 border border-white/10 p-3">
              <div className="kicker mb-1">Nota del coach</div>
              <p className="text-white/80 text-sm">{ex.notes}</p>
            </div>
          )}

          <p className="mt-4 text-center text-[0.68rem] text-white/35">
            Animación de referencia. Ante cualquier duda con la técnica, consultá a tu coach.
          </p>
        </div>
      )}
    </BottomSheet>
  )
}

// Per-week load progression for this exercise — a small gold sparkline so the
// member sees the planned climb across the cycle ("te vas haciendo más fuerte").
// Only shown for weekly plans where the load actually changes.
function LoadProgression({ ex }: { ex: ExerciseRow }) {
  const uid = 'lp' + useId().replace(/[^a-zA-Z0-9-]/g, '')
  const maxWeek = Math.max(1, ...Object.keys(ex.weeks).map(Number))
  if (maxWeek < 2) return null
  const pts: Array<{ w: number; v: number }> = []
  let perSide = false
  for (let w = 1; w <= maxWeek; w++) {
    const r = resolveWeek(ex, w)
    if (r.load.value != null) { pts.push({ w, v: r.load.value }); perSide = perSide || r.load.perSide }
  }
  if (pts.length < 2 || new Set(pts.map((p) => p.v)).size < 2) return null

  const W = 300, H = 92, padX = 14, padTop = 18, padBot = 16
  const lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v))
  const span = hi - lo || 1
  const xy = pts.map((p, i) => {
    const x = padX + (i / (pts.length - 1)) * (W - padX * 2)
    const y = padTop + (1 - (p.v - lo) / span) * (H - padTop - padBot)
    return { ...p, x, y }
  })
  const line = xy.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const area = `${line} L${xy[xy.length - 1].x.toFixed(1)},${H - padBot} L${xy[0].x.toFixed(1)},${H - padBot} Z`

  return (
    <div className="mt-4 rounded-card bg-black/30 border border-white/10 p-3">
      <div className="flex items-baseline justify-between gap-3 mb-1">
        <div className="kicker">El plan</div>
        <div className="text-white/50 text-[0.65rem] font-bold">{perSide ? 'kg por lado' : 'kg'}, semana a semana</div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 92 }}>
        <defs>
          <linearGradient id={uid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className="text-gold-ink" stopColor="currentColor" stopOpacity="0.32" />
            <stop offset="100%" className="text-gold-ink" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill={`url(#${uid})`} className="spark-area" />
        <path d={line} pathLength={1} fill="none" className="stroke-gold-ink spark-draw" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {xy.map((p, i) => (
          <g key={i}>
            <circle cx={p.x} cy={p.y} r={3} className="fill-gold-ink" />
            <text x={p.x} y={p.y - 7} textAnchor="middle" fontSize="9" fontWeight="700" className="fill-white/80">{p.v.toLocaleString('es-AR')}</text>
            <text x={p.x} y={H - 4} textAnchor="middle" fontSize="8" className="fill-white/55">S{p.w}</text>
          </g>
        ))}
      </svg>
    </div>
  )
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-card bg-white/5 border border-white/10 p-3">
      <div className="text-[0.6rem] uppercase tracking-micro text-white/45 font-bold">{label}</div>
      <div className="text-gold text-lg font-black mt-0.5">{value}</div>
    </div>
  )
}
