import type { DoneEntry, ExerciseRow, Routine } from '../../lib/types'
import { allDone, doneFor, changedNumbers } from '../../lib/done'
import { entryKind } from '../../lib/adjust'
import { liftName } from '../TechniqueChips'
import { relDay } from '../../lib/store'
import { Correction } from './Correction'
import { Reveal } from '../Reveal'
import { MessageSquareQuote, PenLine } from 'lucide-react'

// "Lo que hiciste", read back: the same chalk-and-gold correction in Plan's day
// list, in the exercise sheet, and as the whole cycle in Panel › Hecho.

const shortDate = (iso: string) => {
  if (!iso) return ''
  const d = new Date(`${iso}T12:00:00`)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }).replace('.', '')
}

const SEAL = { skip: 'No hecho', swap: 'Cambio', own: 'Tuyo', done: 'Hecho' } as const

/** One row of Plan's day list: the seal + the correction (or the comment alone). */
export function DoneLine({ entry }: { entry: DoneEntry }) {
  return (
    <div className="mt-0.5 flex items-center gap-1.5 min-w-0 text-xs">
      {entry.did
        ? <Correction plan={entry.plan} did={entry.did} className="min-w-0" />
        : <span className="text-white/55 truncate">“{entry.comment}”</span>}
      <span className="did-seal shrink-0 ml-auto">{SEAL[entryKind(entry.did) ?? (changedNumbers(entry) ? 'own' : 'done')]}</span>
    </div>
  )
}

/** In the exercise sheet: this week as done, plus the other weeks underneath. */
export function DoneCard({ ex, week }: { ex: ExerciseRow; week: number }) {
  const cur = doneFor(ex, week)
  // every other week with an entry (sheet notes + this phone), newest first
  const rest: DoneEntry[] = []
  for (let w = 20; w >= 1; w--) {
    if (w === week) continue
    const e = doneFor(ex, w)
    if (e?.did || e?.comment) rest.push(e)
  }
  if (!cur && !rest.length) return null
  return (
    <div className="mt-4 rounded-card border border-gold/25 bg-gold/[0.05] p-3.5">
      <div className="flex items-center gap-2">
        <PenLine size={14} className="text-gold" />
        <span className="kicker">Lo que hiciste</span>
      </div>
      {cur && <EntryBody entry={cur} big />}
      {rest.length > 0 && (
        <div className="log-rail mt-3 space-y-2.5">
          {rest.map((e) => <LogItem key={e.week} entry={e} />)}
        </div>
      )}
    </div>
  )
}

function EntryBody({ entry, big = false }: { entry: DoneEntry; big?: boolean }) {
  return (
    <div className={big ? 'mt-2' : ''}>
      {big && <div className="text-[0.62rem] font-bold text-white/45">Semana {entry.week}{entry.date ? ` · ${shortDate(entry.date)}` : ''}</div>}
      {entry.did && <Correction plan={entry.plan} did={entry.did} className={big ? 'text-lg mt-0.5' : 'text-sm'} />}
      {entry.series && <div className="text-[0.68rem] text-white/50 mt-1 tabular-nums">{entry.series}</div>}
      {entry.comment && (
        <div className="mt-1.5 flex gap-1.5 text-xs text-white/70">
          <MessageSquareQuote size={13} className="text-gold/70 shrink-0 mt-0.5" />
          <span>{entry.comment}</span>
        </div>
      )}
    </div>
  )
}

function LogItem({ entry }: { entry: DoneEntry }) {
  return (
    <div className="relative">
      <span className="log-dot" data-quiet={changedNumbers(entry) ? undefined : ''} aria-hidden />
      <div className="text-[0.6rem] font-black uppercase tracking-micro text-white/40">
        Sem {entry.week}{entry.date ? ` · ${shortDate(entry.date)}` : ''}
      </div>
      <EntryBody entry={entry} />
    </div>
  )
}

/** Panel › Hecho — the whole cycle, lift by lift: what the coach planned and what
 *  you did, ready to show the coach. */
export function DoneLog({ routine }: { routine: Routine }) {
  const rows = allDone(routine)
  if (!rows.length) {
    return (
      <div className="card p-5 text-center">
        <PenLine size={22} className="text-gold mx-auto" />
        <h3 className="heading text-lg text-white mt-2">Todavía no hay cambios</h3>
        <p className="text-sm text-white/55 mt-1.5 leading-relaxed">
          Cuando al entrenar ajustes el peso, las reps o las series, queda acá semana por semana,
          y también en la planilla de tu coach.
        </p>
      </div>
    )
  }
  const changes = rows.reduce((n, r) => n + r.entries.filter(changedNumbers).length, 0)
  const latest = rows.flatMap((r) => r.entries).map((e) => e.date).filter(Boolean).sort().pop()
  return (
    <div className="space-y-3">
      <p className="text-sm text-white/60 leading-snug px-1">
        <b className="text-gold">{changes} {changes === 1 ? 'cambio' : 'cambios'}</b> en {rows.length} {rows.length === 1 ? 'ejercicio' : 'ejercicios'}
        {latest ? ` · el último ${relDay(latest)}` : ''}. Tu coach lo ve en tu planilla.
      </p>
      {rows.map((r, i) => (
        <Reveal key={r.ex.id} delay={Math.min(i, 6) * 60}>
          <section className="card p-3.5">
            <div className="flex items-baseline gap-2">
              <h3 className="font-black text-white truncate">{liftName(r.ex) || r.ex.name}</h3>
              <span className="ml-auto text-[0.6rem] font-bold uppercase tracking-micro text-white/40 shrink-0">{r.dayLabel.toLowerCase()}</span>
            </div>
            <div className="log-rail mt-2.5 space-y-3">
              {r.entries.map((e) => <LogItem key={e.week} entry={e} />)}
            </div>
          </section>
        </Reveal>
      ))}
    </div>
  )
}
