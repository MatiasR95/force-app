import type { ReactNode } from 'react'
import type { RoutineDay, ExerciseRow, SectionTag, Block } from '../lib/types'
import { Spine } from './ui'
import { LiftName, setsReps, loadText, repsText, liftName } from './TechniqueChips'
import { AnimatedExercise } from './AnimatedExercise'
import { circuitRounds, liftOfWeek, resolveWeek } from '../lib/week'
import { Flame, ChevronRight, Repeat, Layers, Zap, ArrowLeftRight, X } from 'lucide-react'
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

export function PlainBlock({ block, week, onPick, bare = false, onSwap }: {
  block: Block; week: number; onPick: (ex: ExerciseRow) => void; bare?: boolean
  /** Hoy: the ⇄ beside a lift — swap it for one of another day (or undo the swap) */
  onSwap?: (ex: ExerciseRow) => void
}) {
  return (
    <section>
      {!bare && <BlockHeader title={block.title} big={block.tag === 'big'} />}
      <div className="cq space-y-2">
        {block.exercises.map((row) => {
          // on a variation week the coach swapped the lift inside the "Semana N" cell
          const ex = liftOfWeek(row, week)
          const relay = !!row.inPlaceOf
          const card = (
          <button
            key={ex.id}
            onClick={() => onPick(ex)}
            className={`w-full text-left flex items-stretch gap-3 rounded-card border p-3 transition active:scale-[0.99]
              ${block.tag === 'big' ? 'bg-gold/10 border-gold/30' : relay ? 'relay-card bg-gold/[0.06] border-gold/35' : 'bg-white/[0.035] border-white/8'}
              ${onSwap ? 'pr-14' : ''}`}
          >
            {block.tag === 'big' && <Spine />}
            <span className="ex-thumb"><AnimatedExercise name={ex.name} pattern={ex.pattern} size="thumb" /></span>
            <div className="flex-1 min-w-0">
              <RelayName row={row} name={<LiftName ex={ex} />} className="font-bold text-white" />
              <SwapNote ex={ex} />
              {/* a week the member already trained reads as done: the coach's plan
                  in chalk, what they really did in gold */}
              {(() => {
                const d = doneFor(ex, week)
                return d ? <DoneLine entry={d} /> : (
                  <div className="text-xs text-white/55 mt-0.5">
                    {setsReps(ex, week)}{showLoad(ex, week) ? ` · ${loadText(ex, week)}` : ''}
                  </div>
                )
              })()}
            </div>
            {!onSwap && <ChevronRight size={18} className="self-center text-white/30 shrink-0" />}
          </button>
          )
          if (!onSwap) return card
          return <div key={ex.id} className="relative">{card}<SwapKnob row={row} onSwap={onSwap} /></div>
        })}
      </div>
    </section>
  )
}

/** A lift's name; when it took another lift's place, the replaced one steps down
 *  above it in chalk (the relevo) and the day it came from rides along. */
function RelayName({ row, name, className }: { row: ExerciseRow; name: ReactNode; className: string }) {
  return (
    <>
      {row.inPlaceOf && (
        <div className="relay-out text-[0.68rem] text-white/40 truncate">
          <span className="line-through decoration-white/35">{row.inPlaceOf.name}</span>
        </div>
      )}
      <div className={`${className} line-clamp-2 leading-tight break-words ${row.inPlaceOf ? 'relay-in' : ''}`}>{name}</div>
      {row.fromDay && <span className="pull-tag mt-0.5">De {row.fromDay.label}</span>}
    </>
  )
}

/** Hoy's ⇄: swap the lift for one of another day, or (on a swapped one) go back. */
function SwapKnob({ row, onSwap }: { row: ExerciseRow; onSwap: (ex: ExerciseRow) => void }) {
  const relay = !!row.inPlaceOf
  const name = liftName(row) || row.name
  return (
    <button onClick={() => onSwap(row)}
      aria-label={relay ? `Volver a ${row.inPlaceOf!.name} o cambiar` : row.fromDay ? `Quitar ${name}` : `Cambiar ${name} por otro de tu semana`}
      className={`swap-knob press absolute right-2 top-1/2 -translate-y-1/2 h-11 w-11 grid place-items-center rounded-full border
        ${relay ? 'border-gold/60 bg-gold/15 text-gold' : 'border-white/12 bg-black/20 text-white/55'}`}>
      {row.fromDay && !relay ? <X size={16} /> : <ArrowLeftRight size={16} />}
    </button>
  )
}

export function CircuitCard({ block, week, onPick, bare = false, onSwap }: {
  block: Block; week: number; onPick: (ex: ExerciseRow) => void; bare?: boolean
  onSwap?: (ex: ExerciseRow) => void
}) {
  const rounds = circuitRounds(block, week)
  const g = groupInfo(block)
  const Icon = g.icon === 'hiit' ? Zap : g.icon === 'big' ? Layers : Repeat
  return (
    <section>
      {!bare && <BlockHeader title={block.title} big={block.tag === 'big'} />}
      <div className={`cq rounded-card overflow-hidden border ${block.tag === 'big' ? 'border-gold/40 bg-gold/[0.09]' : 'border-gold/25 bg-gold/[0.06]'}`}>
        <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-white/10 bg-black/20">
          <Icon size={14} className="text-gold" />
          <span className="text-xs font-bold text-gold uppercase tracking-wide">
            {g.text}{rounds ? ` · ${rounds} ${roundsWord(g.roundWord, rounds)}` : ''}
          </span>
          <span className="circ-hint text-[0.62rem] text-white/45 ml-auto whitespace-nowrap">{g.hint}</span>
        </div>
        <div className="divide-y divide-white/8">
          {block.exercises.map((row, i) => {
            const ex = liftOfWeek(row, week)
            const card = (
            <button key={ex.id} onClick={() => onPick(ex)}
              className={`w-full text-left flex items-center gap-3 px-3.5 py-2.5 active:bg-white/5 ${onSwap ? 'pr-14' : ''} ${row.inPlaceOf ? 'relay-card bg-gold/[0.05]' : ''}`}>
              <span className="text-gold/60 font-black text-xs w-3 shrink-0">{i + 1}</span>
              <span className="ex-thumb"><AnimatedExercise name={ex.name} pattern={ex.pattern} size="thumb" /></span>
              <div className="flex-1 min-w-0">
                <RelayName row={row} name={<LiftName ex={ex} />} className="font-bold text-white text-sm" />
                <SwapNote ex={ex} />
                {(() => {
                  const d = doneFor(ex, week)
                  return d ? <DoneLine entry={d} /> : (
                    <div className="text-xs text-white/55">
                      {repsOnly(ex, week)}{showLoad(ex, week) ? ` · ${loadText(ex, week)}` : ''}
                    </div>
                  )
                })()}
              </div>
              {!onSwap && <ChevronRight size={16} className="text-white/30 shrink-0" />}
            </button>
            )
            return onSwap ? <div key={ex.id} className="relative">{card}<SwapKnob row={row} onSwap={onSwap} /></div> : card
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

// this WEEK's load: a substitute with no weight of its own shows none
const showLoad = (ex: ExerciseRow, week: number) => { const l = resolveWeek(ex, week).load; return l.value != null || !!l.band || !!l.none || !!l.label }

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
