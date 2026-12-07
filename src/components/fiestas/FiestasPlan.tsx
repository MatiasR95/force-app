import { fiestas, seasonNow } from '../../lib/fiestas'
import { starPath } from './Adornos'

// Plan · "Las fiestas en tu plan": the season as a route, Dec 8 → Jan 6. A gold
// line fills up to today and a star rides it; each stop is a bauble that lights
// once it's passed. Feriados get a small tag, and the line underneath answers the
// question members actually ask in December: what happens with my plan if I miss.

const SPAN = 29 // Dec 8 (0) → Jan 6 (29)
const STOPS = [
  { d: 0, label: 'Arbolito', date: '8 dic', feriado: true },
  { d: 16.5, label: 'Navidad', date: '24 y 25', feriado: true },
  { d: 23.5, label: 'Año nuevo', date: '31 y 1', feriado: true },
  { d: 29, label: 'Reyes', date: '6 ene', feriado: false },
]

function dayIndex(now: Date, year: number): number {
  const start = new Date(year, 11, 8)
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.max(0, Math.min(SPAN, Math.round((t.getTime() - start.getTime()) / 86_400_000)))
}

export function FiestasTimeline() {
  const f = fiestas()
  if (!f) return null
  const now = seasonNow()
  const i = dayIndex(now, f.year)
  const pct = (d: number) => (d / SPAN) * 100
  const next = STOPS.find((s) => Math.ceil(s.d) >= i)
  const daysTo = next ? Math.max(0, Math.floor(next.d) - i) : 0
  const head = !next ? 'Se desarma el arbolito'
    : daysTo === 0 ? `Hoy: ${next.label === 'Arbolito' ? 'se arma el arbolito' : next.label}`
      : `${next.label} en ${daysTo} ${daysTo === 1 ? 'día' : 'días'}`

  return (
    <section className="card fx-tl p-4 mb-5" aria-label={`Las fiestas en tu plan. ${head}.`}>
      <div className="kicker mb-1">Las fiestas en tu plan</div>
      <div className="heading text-white text-[1.25rem] leading-tight">{head}</div>

      <div className="fx-tl-track" aria-hidden>
        <span className="fx-tl-rail" />
        <span className="fx-tl-fill" style={{ ['--p' as string]: `${pct(i)}%` }} />
        {STOPS.map((s) => (
          <span key={s.label} className="fx-tl-stop" data-on={i >= Math.floor(s.d) ? '1' : '0'}
            style={{ left: `${pct(s.d)}%` }} />
        ))}
        <svg className="fx-tl-star" viewBox="0 0 20 20" style={{ ['--p' as string]: `${pct(i)}%` }}>
          <path d={starPath(10, 10.5, 8.5)} />
        </svg>
      </div>

      <ol className="fx-tl-legend" aria-hidden>
        {STOPS.map((s) => (
          <li key={s.label} data-on={i >= Math.floor(s.d) ? '1' : '0'}>
            <span className="fx-tl-dot" />
            <b>{s.label}</b>
            <span>{s.date}{s.feriado && <i>feriado</i>}</span>
          </li>
        ))}
      </ol>

      <p className="text-white/60 text-[0.78rem] font-medium leading-snug mt-3.5">
        Si faltás algún día por las fiestas, no perdés el lugar: la app retoma desde el entrenamiento que te toca.
      </p>
    </section>
  )
}
