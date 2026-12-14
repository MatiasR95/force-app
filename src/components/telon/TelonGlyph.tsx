import type { TelonKind } from '../../lib/telon'

// The Telón's animated glyphs. Each one acts its news out once on arrival, then
// keeps a small idle loop so the folded capsule still feels alive:
//   cerrado — the frame draws, the door swings shut, a "cerrado" tag swings on the knob
//   horario — the dial draws, both hands spin to 7:00, a second hand keeps sweeping
//   info    — the megaphone draws, sound waves keep pulsing out
//   cuota   — the wallet draws, a coin drops in (and again, every few seconds)
// Pure SVG + CSS (telon.css, `.tg-*`): transform/opacity/stroke-dashoffset only,
// still under prefers-reduced-motion. Sized in em: it follows its tile's font-size.

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }

export function TelonGlyph({ kind, className = '' }: { kind: TelonKind; className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={`tg tg-${kind} ${className}`} aria-hidden>
      {kind === 'cerrado' && (
        <>
          <path {...S} className="tg-draw" pathLength={1} d="M12 42V9.5a3.5 3.5 0 0 1 3.5-3.5h17a3.5 3.5 0 0 1 3.5 3.5V42" />
          <path {...S} d="M6 42h36" />
          <g className="tg-door">
            <path d="M14.5 8.5h19v33.5h-19z" fill="currentColor" fillOpacity={0.16} stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" />
            <circle cx={30} cy={25} r={1.6} fill="currentColor" />
            <g className="tg-tag">
              <path d="M30 25l-3.5 6.5M30 25l3.5 6.5" stroke="currentColor" strokeWidth={1.2} fill="none" />
              <rect x={24} y={31} width={12} height={7} rx={1.6} fill="currentColor" />
              <path d="M26.6 34.5h6.8" stroke="rgb(var(--ink-rgb))" strokeWidth={1.3} strokeLinecap="round" />
            </g>
          </g>
        </>
      )}
      {kind === 'horario' && (
        <>
          <circle {...S} className="tg-draw" pathLength={1} cx={24} cy={24} r={17} />
          {Array.from({ length: 12 }, (_, i) => {
            const a = (i * 30 * Math.PI) / 180, r1 = i % 3 ? 14.2 : 12.6
            return <line key={i} className="tg-tick" style={{ animationDelay: `${300 + i * 35}ms` }} x1={24 + Math.sin(a) * r1} y1={24 - Math.cos(a) * r1} x2={24 + Math.sin(a) * 15} y2={24 - Math.cos(a) * 15} stroke="currentColor" strokeWidth={i % 3 ? 1.2 : 2} strokeLinecap="round" />
          })}
          <g className="tg-hour"><path {...S} strokeWidth={3} d="M24 24v-8" /></g>
          <g className="tg-min"><path {...S} strokeWidth={2.4} d="M24 24v-12.5" /></g>
          <g className="tg-sec"><path d="M24 27v-15" stroke="rgb(var(--ember-rgb))" strokeWidth={1.2} strokeLinecap="round" /></g>
          <circle cx={24} cy={24} r={2.2} fill="currentColor" />
        </>
      )}
      {kind === 'info' && (
        <>
          <path {...S} className="tg-draw" pathLength={1} d="M8 20.5v7a2 2 0 0 0 2 2h4l12 8V10.5l-12 8h-4a2 2 0 0 0-2 2Z" />
          <path {...S} className="tg-draw tg-d2" pathLength={1} d="M15 29.5l2.5 9.5h4.5l-2.2-8.2" />
          <path {...S} className="tg-wave" d="M32 19a7 7 0 0 1 0 10" />
          <path {...S} className="tg-wave tg-w2" d="M36.5 15a12.5 12.5 0 0 1 0 18" />
          <path {...S} className="tg-wave tg-w3" d="M41 11a18 18 0 0 1 0 26" />
        </>
      )}
      {kind === 'cuota' && (
        <>
          <defs><clipPath id="tg-slot"><rect x={0} y={-20} width={48} height={37} /></clipPath></defs>
          <g clipPath="url(#tg-slot)">
            <g className="tg-coin">
              <circle cx={30} cy={10} r={6} fill="currentColor" fillOpacity={0.2} stroke="currentColor" strokeWidth={2} />
              <path d="M30 7.2v5.6" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
            </g>
          </g>
          <path {...S} className="tg-draw" pathLength={1} d="M7 17.5h31a3 3 0 0 1 3 3V38a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3Z" />
          <path {...S} className="tg-draw tg-d2" pathLength={1} d="M7 19.5V14a3 3 0 0 1 3-3h13" />
          <path {...S} className="tg-clasp" d="M41 26h-7a3 3 0 0 0 0 6h7" />
          <circle className="tg-dot" cx={34.5} cy={29} r={1.5} fill="currentColor" />
        </>
      )}
    </svg>
  )
}
