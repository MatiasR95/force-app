import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Gift, Lock } from 'lucide-react'
import { fiestas, openDoor, openedDoors, REGALOS, type Fiestas } from '../../lib/fiestas'
import { RollNumber, BlurWords } from '../RollNumber'
import { starPath } from './Adornos'

// Inicio's Christmas widget. From December 8 to 24 it is an advent calendar: a
// strip of 24 little doors, the past ones already swung open, today's one wrapped
// in gold waiting for a tap, the future ones shut. Beside the countdown, a line-art
// tree assembles itself (it's December 8, the tree goes up) and lights one bulb per
// day — the season's progress bar. On the 25th it turns into the greeting card.

export function Adviento() {
  const f = fiestas()
  if (!f || f.phase === 'fin' || f.phase === 'reyes') return null
  if (f.phase === 'navidad') return <NavidadCard />
  return <Calendario f={f} />
}

function Calendario({ f }: { f: Fiestas }) {
  const today = f.door!
  const [opened, setOpened] = useState(() => openedDoors(f.year))
  const [sel, setSel] = useState<number | null>(() => (openedDoors(f.year).has(today) ? today : null))
  const [nope, setNope] = useState<number | null>(null)
  const [justOpened, setJustOpened] = useState<number | null>(null)
  const strip = useRef<HTMLDivElement>(null)

  // centre today's door in the strip (manually: scrollIntoView would also scroll the page)
  useLayoutEffect(() => {
    const el = strip.current
    const door = el?.querySelector<HTMLElement>(`[data-n="${today}"]`)
    if (el && door) el.scrollLeft = door.offsetLeft - el.clientWidth / 2 + door.offsetWidth / 2
  }, [today])

  useEffect(() => {
    if (nope == null) return
    const t = window.setTimeout(() => setNope(null), 2600)
    return () => clearTimeout(t)
  }, [nope])

  const tap = (n: number) => {
    if (n > today) { setNope(n); setSel(null); try { navigator.vibrate?.([6, 40, 6]) } catch { /* no-op */ } return }
    setNope(null)
    if (n === today && !opened.has(n)) {
      openDoor(f.year, n)
      setOpened(openedDoors(f.year))
      setJustOpened(n)
      try { navigator.vibrate?.([10, 30, 18]) } catch { /* no-op */ }
    }
    setSel(n)
  }

  const isOpen = (n: number) => n < today || opened.has(n)
  const count = f.toNochebuena
  const lead = count === 0 ? 'Hoy es' : count === 1 ? 'Mañana es' : null

  return (
    <section className="widget fx-adv mb-3" aria-label="Calendario de Navidad">
      <div className="fx-adv-head">
        <div className="min-w-0">
          <span className="wk">Calendario de Navidad</span>
          {lead ? (
            <div className="fx-adv-count mt-2">
              <span className="fx-adv-lead">{lead}</span>
              <span className="fx-adv-big">Nochebuena</span>
            </div>
          ) : (
            <div className="fx-adv-count mt-2">
              <span className="fx-adv-n"><RollNumber value={count} delay={380} /></span>
              <span className="fx-adv-unit">días para<br />Nochebuena</span>
            </div>
          )}
        </div>
        <ArbolGlyph lit={today} />
      </div>

      <div ref={strip} className="fx-strip" role="list">
        {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => {
          const state = n > today ? 'future' : isOpen(n) ? 'open' : 'today'
          return (
            <button key={n} data-n={n} role="listitem" onClick={() => tap(n)}
              className="fx-door" data-state={state} data-sel={sel === n ? '1' : '0'}
              data-just={justOpened === n ? '1' : '0'} data-nope={nope === n ? '1' : '0'}
              aria-label={n > today ? `Puerta ${n}, se abre el ${n} de diciembre` : `Puerta ${n}${state === 'today' ? ', abrí el regalo de hoy' : ''}`}>
              <span className="fx-door-in" aria-hidden>
                <svg viewBox="0 0 20 20" className="fx-door-star"><path d={starPath(10, 10.5, 7.2)} /></svg>
                <span className="fx-door-in-n">{n}</span>
              </span>
              <span className="fx-door-leaf" aria-hidden>
                <span className="fx-door-n">{n}</span>
                {state === 'future' && <Lock size={9} strokeWidth={2.6} className="fx-door-lock" />}
              </span>
            </button>
          )
        })}
      </div>

      <div className="disclose" data-open={sel != null || nope != null ? '1' : '0'}>
        <div>
          <div className="fx-regalo" aria-live="polite">
            {nope != null ? (
              <p className="text-white/70 text-[0.85rem] font-semibold">Paciencia: esta puerta se abre el {nope} de diciembre.</p>
            ) : sel != null ? (
              <>
                <div className="fx-regalo-k"><Gift size={13} strokeWidth={2.4} /> Regalo del {sel}</div>
                <p key={sel} className="text-white/90 text-[0.92rem] font-medium leading-relaxed mt-1.5">
                  <BlurWords text={REGALOS[sel - 1]} delay={sel === justOpened ? 380 : 60} step={24} />
                </p>
              </>
            ) : null}
          </div>
        </div>
      </div>
      {sel == null && nope == null && !opened.has(today) && (
        <p className="fx-adv-hint">Tocá el <b>{today}</b> y abrí el regalo de hoy</p>
      )}
    </section>
  )
}

/**
 * The season's progress bar, drawn as a tree. It draws itself in (the tree going
 * up), then one bulb per December day lights along the garlands; the star on top
 * waits, outlined, until Nochebuena.
 */
export function ArbolGlyph({ lit, size = '4.6rem' }: { lit: number; size?: string }) {
  // 24 bulb positions along four garland swoops, top to bottom
  const swoops: [number, number, number, number, number][] = [
    // y at left, y at right, x from, x to, bulbs
    [27, 31, 25, 39, 4], [40, 45, 20, 45, 6], [53, 59, 15, 50, 7], [66, 73, 10, 55, 7],
  ]
  const bulbs: { x: number; y: number }[] = []
  swoops.forEach(([y0, y1, x0, x1, n]) => {
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n
      bulbs.push({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * 2.4 })
    }
  })
  const full = lit >= 24
  const colors = ['var(--fx-gold)', 'var(--fx-garnet)', 'var(--fx-warm)', 'var(--fx-pine)']
  return (
    <svg viewBox="0 0 64 86" className="fx-tree shrink-0" style={{ width: size }} aria-hidden>
      <path pathLength={1} className="fx-tree-line"
        d="M32,14 L41,30 L37,30 L47,44 L42,44 L53,59 L47,59 L59,75 L5,75 L17,59 L11,59 L22,44 L17,44 L27,30 L23,30 Z" />
      <path pathLength={1} className="fx-tree-line fx-tree-trunk" d="M28,75 L28,82 L36,82 L36,75" />
      {swoops.map(([y0, y1, x0, x1], i) => (
        <path key={i} pathLength={1} className="fx-tree-garland" style={{ animationDelay: `${0.9 + i * 0.12}s` }}
          d={`M${x0 - 2},${y0 - 1} Q${(x0 + x1) / 2},${(y0 + y1) / 2 + 5} ${x1 + 2},${y1 + 1}`} />
      ))}
      {bulbs.map((b, i) => (
        <circle key={i} cx={b.x} cy={b.y} r={i < lit ? 1.9 : 1.2}
          className={i < lit ? 'fx-tree-bulb on' : 'fx-tree-bulb'}
          style={i < lit ? { fill: colors[i % 4], animationDelay: `${1.2 + i * 0.05}s, ${2.4 + ((i * 7) % 11) * 0.31}s` } : undefined} />
      ))}
      <path d={starPath(32, 9.5, 6.6)} className={full ? 'fx-tree-star on' : 'fx-tree-star'} />
    </svg>
  )
}

/** December 25: the calendar is done; the widget becomes a card. */
function NavidadCard() {
  return (
    <section className="widget fx-adv fx-xmas mb-3 p-5" aria-label="Feliz Navidad">
      <div className="flex items-center gap-4">
        <ArbolGlyph lit={24} size="4.4rem" />
        <div className="min-w-0">
          <span className="wk">25 de diciembre</span>
          <h2 className="heading text-white text-[1.6rem] leading-[0.95] mt-1.5">¡Feliz Navidad, familia FORCE!</h2>
        </div>
      </div>
      <p className="text-white/80 text-[0.9rem] font-medium leading-relaxed mt-3.5">
        <BlurWords text="Gracias por entrenar con nosotros todo el año. Hoy toca descansar, comer rico y estar con los tuyos." delay={500} step={26} />
      </p>
    </section>
  )
}
