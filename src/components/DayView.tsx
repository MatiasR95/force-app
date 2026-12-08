import type { RoutineDay, ExerciseRow, SectionTag, Block } from '../lib/types'
import { Spine } from './ui'
import { setsReps, loadText, repsText, liftName } from './TechniqueChips'
import { AnimatedExercise } from './AnimatedExercise'
import { circuitRounds, liftOfWeek } from '../lib/week'
import { Flame, ChevronRight, Repeat, Layers, Zap } from 'lucide-react'
import { doneFor } from '../lib/done'
import { DoneLine } from './did/DoneBits'

// Human label for a grouped block. "Circuito" is reserved for HIIT; accessories
// done back-to-back are superseries/triseries/bloques; a multi-lift Big One is
// the alternated main work.
export function groupInfo(block: Block): { text: string; hint: string; icon: 'big' | 'hiit' | 'set'; roundWord: string } {
  if (block.tag === 'big') return { text: 'Serie principal', hint: 'una de cada, alternando', icon: 'big', roundWord: 'series' }
  if (block.timed || block.tag === 'hiit') return { text: 'Circuito HIIT', hint: 'por tiempo', icon: 'hiit', roundWord: 'vueltas' }
  const n = block.exercises.length
  if (n === 2) return { text: 'Superserie', hint: '2 ejercicios seguidos', icon: 'set', roundWord: 'vueltas' }
  if (n === 3) return { text: 'Triserie', hint: '3 ejercicios seguidos', icon: 'set', roundWord: 'vueltas' }
  return { text: `Bloque · ${n} ejercicios`, hint: 'seguidos', icon: 'set', roundWord: 'vueltas' }
}

const SECTION_ORDER: SectionTag[] = ['ramp', 'big', 'accessory', 'hiit', 'finisher', 'core', 'other']

export function DayView({ day, week, onPick }: {
  day: RoutineDay; week: number; onPick: (ex: ExerciseRow) => void
}) {
  const blocks = [...day.blocks]
    .filter((b) => b.exercises.length)
    .sort((a, b) => SECTION_ORDER.indexOf(a.tag) - SECTION_ORDER.indexOf(b.tag))

  return (
    <div className="space-y-5">
      {day.warmup && (
        <div className="card p-4">
          <div className="flex items-center gap-2 kicker mb-1.5">
            <Flame size={13} className="text-gold" /> Entrada en calor
          </div>
          <p className="text-white/75 text-sm leading-relaxed">{day.warmup}</p>
        </div>
      )}

      {blocks.map((block, bi) =>
        block.circuit
          ? <CircuitCard key={`${block.tag}-${bi}`} block={block} week={week} onPick={onPick} />
          : <PlainBlock key={`${block.tag}-${bi}`} block={block} week={week} onPick={onPick} />,
      )}
    </div>
  )
}

export function PlainBlock({ block, week, onPick, bare = false }: {
  block: Block; week: number; onPick: (ex: ExerciseRow) => void; bare?: boolean
}) {
  return (
    <section>
      {!bare && <BlockHeader title={block.title} big={block.tag === 'big'} />}
      <div className="space-y-2">
        {block.exercises.map((row) => {
          // on a variation week the coach swapped the lift inside the "Semana N" cell
          const ex = liftOfWeek(row, week)
          return (
          <button
            key={ex.id}
            onClick={() => onPick(ex)}
            className={`w-full text-left flex items-stretch gap-3 rounded-card border p-3 transition active:scale-[0.99]
              ${block.tag === 'big' ? 'bg-gold/10 border-gold/30' : 'bg-white/[0.035] border-white/8'}`}
          >
            {block.tag === 'big' && <Spine />}
            <AnimatedExercise name={ex.name} pattern={ex.pattern} size="thumb" />
            <div className="flex-1 min-w-0">
              <div className="font-bold text-white truncate">{liftName(ex) || '—'}</div>
              <SwapNote ex={ex} />
              {/* a week the member already trained reads as done: the coach's plan
                  in chalk, what they really did in gold */}
              {(() => {
                const d = doneFor(ex, week)
                return d ? <DoneLine entry={d} /> : (
                  <div className="text-xs text-white/55 mt-0.5">
                    {setsReps(ex, week)}{showLoad(ex) ? ` · ${loadText(ex, week)}` : ''}
                  </div>
                )
              })()}
            </div>
            <ChevronRight size={18} className="self-center text-white/30 shrink-0" />
          </button>
          )
        })}
      </div>
    </section>
  )
}

export function CircuitCard({ block, week, onPick, bare = false }: {
  block: Block; week: number; onPick: (ex: ExerciseRow) => void; bare?: boolean
}) {
  const rounds = circuitRounds(block, week)
  const g = groupInfo(block)
  const Icon = g.icon === 'hiit' ? Zap : g.icon === 'big' ? Layers : Repeat
  return (
    <section>
      {!bare && <BlockHeader title={block.title} big={block.tag === 'big'} />}
      <div className={`rounded-card overflow-hidden border ${block.tag === 'big' ? 'border-gold/40 bg-gold/[0.09]' : 'border-gold/25 bg-gold/[0.06]'}`}>
        <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-white/10 bg-black/20">
          <Icon size={14} className="text-gold" />
          <span className="text-xs font-bold text-gold uppercase tracking-wide">
            {g.text}{rounds ? ` · ${rounds} ${roundsWord(g.roundWord, rounds)}` : ''}
          </span>
          <span className="text-[0.62rem] text-white/45 ml-auto">{g.hint}</span>
        </div>
        <div className="divide-y divide-white/8">
          {block.exercises.map((row, i) => {
            const ex = liftOfWeek(row, week)
            return (
            <button key={ex.id} onClick={() => onPick(ex)}
              className="w-full text-left flex items-center gap-3 px-3.5 py-2.5 active:bg-white/5">
              <span className="text-gold/60 font-black text-xs w-3 shrink-0">{i + 1}</span>
              <AnimatedExercise name={ex.name} pattern={ex.pattern} size="thumb" />
              <div className="flex-1 min-w-0">
                <div className="font-bold text-white text-sm truncate">{liftName(ex) || '—'}</div>
                <SwapNote ex={ex} />
                {(() => {
                  const d = doneFor(ex, week)
                  return d ? <DoneLine entry={d} /> : (
                    <div className="text-xs text-white/55">
                      {repsOnly(ex, week)}{showLoad(ex) ? ` · ${loadText(ex, week)}` : ''}
                    </div>
                  )
                })()}
              </div>
              <ChevronRight size={16} className="text-white/30 shrink-0" />
            </button>
            )
          })}
        </div>
      </div>
    </section>
  )
}

function BlockHeader({ title, big }: { title: string; big?: boolean }) {
  return (
    <div className="flex items-center gap-2 mb-2.5 px-1">
      <h3 className={`heading text-sm ${big ? 'text-gold' : 'text-white/85'}`}>{title}</h3>
      <div className="flex-1 h-px bg-white/8" />
    </div>
  )
}

const showLoad = (ex: ExerciseRow) => ex.load.value != null || !!ex.load.band

// In a circuit the round count is shown once on the header; per-row we show reps only.
// A cell that already names its reps ("8 + Myo Reps") doesn't get a second "reps".
function repsOnly(ex: ExerciseRow, week: number): string {
  const r = repsText(ex, week)
  return ex.timeSec != null || /rep/i.test(r) ? r : `${r} reps`
}

/** "1 vuelta" / "4 vueltas" — the plural word from groupInfo, singular for one round. */
export function roundsWord(plural: string, n: number): string {
  return n === 1 ? plural.replace(/s$/, '') : plural
}

/** "Esta semana · en lugar de Z Press" — a variation week's swap, said out loud. */
export function SwapNote({ ex }: { ex: ExerciseRow }) {
  if (!ex.swappedFrom) return null
  return (
    <div className="text-[0.7rem] font-semibold text-gold truncate">
      Esta semana · en lugar de {ex.swappedFrom}
    </div>
  )
}
