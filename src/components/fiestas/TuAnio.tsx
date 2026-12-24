import { Suspense, useEffect, useState } from 'react'
import type { Routine } from '../../lib/types'
import { fiestas } from '../../lib/fiestas'
import { getCheckins, getMaxStreak, getMyRecords, getSessions } from '../../lib/store'
import { currentStreakWeeks, lifetimeKg } from '../../lib/metrics'
import { CountUp } from '../NumberTicker'
import { BowSvg } from './Adornos'
import { Sparkles } from 'lucide-react'
import { YearRecapStory } from '../stories'
import { yearRecapNow } from '../year/offer'

// Panel · "Tu año en FORCE": the member's year, wrapped as a present. Closed, it's
// a gold box with a garnet ribbon and a bow. One tap unties it (the bow lifts off,
// the lid flies, the box opens) and the year's numbers rise out of it. Opened once,
// it stays open for the rest of the season. Only shows Dec 8 → Jan 6.

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const KEY = (y: number) => `force.tuAnio.${y}`

export interface Anio { dias: number; kg: number; approx: boolean; records: number; racha: number; mes: string | null; minutos: number }

/** The member's training year (dates are local YYYY-MM-DD; record timestamps ISO). */
export function resumenAnio(routine: Routine, year: number): Anio {
  const y = String(year)
  const sessions = getSessions().filter((s) => s.date.startsWith(y))
  // a day counts once, whether it came from a session or a check-in
  const days = new Set([...getCheckins().filter((d) => d.startsWith(y)), ...sessions.map((s) => s.date)])
  const porMes = new Array(12).fill(0) as number[]
  days.forEach((d) => { porMes[Number(d.slice(5, 7)) - 1]++ })
  const top = Math.max(...porMes)
  const { kg, approx } = sessions.length ? lifetimeKg(routine, sessions) : { kg: 0, approx: false }
  return {
    dias: days.size,
    kg, approx,
    records: getMyRecords().filter((r) => r.ts.startsWith(y)).length,
    racha: Math.max(getMaxStreak(), currentStreakWeeks(getCheckins())),
    mes: top > 0 ? MESES[porMes.indexOf(top)] : null,
    minutos: sessions.reduce((n, s) => n + (s.durationMin ?? 0), 0),
  }
}

export function TuAnio({ routine }: { routine: Routine }) {
  const f = fiestas()
  const year = f?.year ?? new Date().getFullYear()
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(KEY(year)) === '1' } catch { return false } })
  const [opening, setOpening] = useState(false)
  const [story, setStory] = useState(false)
  useEffect(() => { if (f) YearRecapStory.preload().catch(() => {}) }, [!!f]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!f) return null
  // one source of truth with the story + poster: the gift box must not say 122
  // days while the recap it opens says 123
  const a = withRecap(resumenAnio(routine, year), year)

  const unwrap = () => {
    if (open || opening) return
    setOpening(true)
    try { navigator.vibrate?.([12, 40, 20]) } catch { /* no-op */ }
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    window.setTimeout(() => {
      setOpen(true); setOpening(false)
      try { localStorage.setItem(KEY(year), '1') } catch { /* private mode */ }
    }, reduce ? 0 : 1050)
  }

  if (!open) {
    return (
      <button onClick={unwrap} className="fx-yr-closed card tap press w-full text-left p-4 mb-6" data-opening={opening ? '1' : '0'}
        aria-label={`Tu ${year} en FORCE. Tocá para abrirlo.`}>
        <div className="fx-box" aria-hidden>
          <span className="fx-box-lid"><BowSvg className="fx-box-bow" /></span>
          <span className="fx-box-body" />
          <span className="fx-box-burst" />
        </div>
        <div className="min-w-0">
          <div className="kicker">Un regalo para vos</div>
          <div className="heading text-white text-[1.35rem] leading-tight mt-1">Tu {year} en FORCE</div>
          <div className="text-white/60 text-[0.8rem] font-semibold mt-1">{opening ? 'Abriendo…' : 'Tocá para abrirlo'}</div>
        </div>
      </button>
    )
  }

  const t = a.kg / 1000
  return (
    <section className="fx-yr card p-4 mb-6" aria-label={`Tu ${year} en FORCE`}>
      <div className="kicker">Tu {year} en FORCE</div>
      {a.dias === 0 ? (
        <p className="text-white/75 text-[0.9rem] font-medium leading-relaxed mt-2">
          Tu historia en FORCE recién empieza. El año que viene, este regalo va a venir cargado.
        </p>
      ) : (
        <>
          <div className="fx-yr-hero">
            <span className="fx-yr-n"><CountUp to={a.dias} delay={150} /></span>
            <span className="fx-yr-u">días<br />entrenando</span>
          </div>
          <div className="fx-yr-grid">
            {a.kg > 0 && (
              <Tile i={0} label={t >= 1 ? 'toneladas levantadas' : 'kg levantados'} note={a.approx ? 'aprox.' : undefined}
                value={t >= 1 ? <CountUp to={t} decimals={t < 10 ? 1 : 0} delay={300} /> : <CountUp to={a.kg} delay={300} />} />
            )}
            <Tile i={1} label={a.records === 1 ? 'récord nuevo' : 'récords nuevos'} value={<CountUp to={a.records} delay={380} />} />
            <Tile i={2} label={a.racha === 1 ? 'semana de mejor racha' : 'semanas de mejor racha'} value={<CountUp to={a.racha} delay={460} />} />
            {a.minutos >= 60 && <Tile i={3} label="horas en la sala" value={<CountUp to={Math.round(a.minutos / 60)} delay={540} />} />}
          </div>
          {a.mes && (
            <p className="text-white/70 text-[0.82rem] font-medium leading-snug mt-3">
              Tu mes más constante fue <b className="text-gold">{a.mes}</b>. Gracias por entrenar con nosotros este año.
            </p>
          )}
          <YearStoryCta open={story} onOpen={() => setStory(true)} onClose={() => setStory(false)} />
        </>
      )}
    </section>
  )
}

function Tile({ i, label, value, note }: { i: number; label: string; value: React.ReactNode; note?: string }) {
  return (
    <div className="fx-yr-tile" style={{ ['--i' as string]: i }}>
      <div className="text-white text-[1.5rem] font-black leading-none tabular-nums">{value}{note && <span className="text-white/40 text-[0.6rem] font-bold ml-1">{note}</span>}</div>
      <div className="text-white/55 text-[0.65rem] font-extrabold uppercase tracking-micro mt-1.5 leading-snug">{label}</div>
    </div>
  )
}

function withRecap(a: Anio, year: number): Anio {
  const r = yearRecapNow()
  if (!r || r.year !== year) return a
  return {
    ...a,
    dias: r.days.length,
    kg: r.kg > 0 ? r.kg : a.kg,
    approx: r.kg > 0 ? false : a.approx,
    records: r.records.count,
    racha: r.streak?.weeks ?? a.racha,
    mes: r.bestMonth?.label ?? a.mes,
    minutos: r.hours != null ? r.hours * 60 : a.minutos,
  }
}

/** The full animated recap (and its shareable poster/video) behind the present. */
function YearStoryCta({ open, onOpen, onClose }: { open: boolean; onOpen: () => void; onClose: () => void }) {
  const [data] = useState(() => yearRecapNow())
  if (!data) return null
  return (
    <>
      <button onClick={onOpen}
        className="press btn-glow mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-gold-fill py-3 text-[0.8rem] font-black uppercase tracking-wide text-ink">
        <Sparkles size={16} /> Ver tu año completo
      </button>
      {open && <Suspense fallback={null}><YearRecapStory data={data} onClose={onClose} /></Suspense>}
    </>
  )
}
