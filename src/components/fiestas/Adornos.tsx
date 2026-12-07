// Small ornaments the season hangs on the app. All decoration: aria-hidden,
// pointer-events none, colours from fiestas.css so both themes read.

/** The tree-light colours, in the order they repeat along a string. */
const BULBS = ['var(--fx-gold)', 'var(--fx-warm)', 'var(--fx-garnet)', 'var(--fx-warm)', 'var(--fx-pine)']

/**
 * A string of lights hung across the top of the screen in three swags, like
 * lights clipped to a window frame. Each bulb hangs from its socket and the
 * string runs a slow chase, one bulb after the next.
 */
export function FairyLights() {
  const W = 400, swags = 3, perSwag = 5, sag = 7
  const sw = W / swags
  const wire: string[] = []
  const bulbs: { x: number; y: number; i: number }[] = []
  for (let s = 0; s < swags; s++) {
    const x0 = s * sw, x1 = x0 + sw
    wire.push(`M${x0},1 Q${x0 + sw / 2},${1 + sag * 2} ${x1},1`)
    for (let k = 1; k <= perSwag; k++) {
      const t = k / (perSwag + 1)
      // point on the quadratic: y = 1 + 2·sag·2t(1-t)/2 … (control at 2·sag)
      const y = 1 + 2 * (1 - t) * t * sag * 2
      bulbs.push({ x: x0 + t * sw, y, i: bulbs.length })
    }
  }
  return (
    <svg className="fx-lights" viewBox={`0 0 ${W} 24`} aria-hidden>
      {wire.map((d, i) => <path key={i} d={d} className="fx-wire" />)}
      {bulbs.map((b) => {
        const c = BULBS[b.i % BULBS.length]
        const tilt = ((b.i * 37) % 22) - 11
        return (
          <g key={b.i} transform={`translate(${b.x.toFixed(1)} ${b.y.toFixed(1)}) rotate(${tilt})`}>
            <circle className="fx-halo" r={6.5} cy={6.2} style={{ fill: c, animationDelay: `${b.i * 0.21}s` }} />
            <rect className="fx-socket" x={-1.3} y={0} width={2.6} height={2.4} rx={0.5} />
            <path className="fx-bulb" d="M0,2.2 C2.4,2.6 2.6,6.8 0,9.6 C-2.6,6.8 -2.4,2.6 0,2.2Z"
              style={{ fill: c, animationDelay: `${b.i * 0.21}s` }} />
            <path className="fx-glint" d="M-0.9,4.2 Q-1.2,5.6 -0.6,6.8" />
          </g>
        )
      })}
    </svg>
  )
}

/** A soft ridge of snow resting on the top edge of the nav bar, with a few glints. */
export function NavSnow({ className = '' }: { className?: string }) {
  // deterministic drift: humps of varying height, thicker toward the ends
  const W = 400
  const pts: string[] = ['M0,11 L0,6']
  let x = 0
  const humps = [7, 5, 9, 6, 8, 5, 10, 6, 7, 9, 5, 8, 6, 9, 7]
  const step = W / humps.length
  humps.forEach((h, i) => {
    const nx = x + step
    pts.push(`Q${(x + step / 2).toFixed(1)},${(9 - h).toFixed(1)} ${nx.toFixed(1)},${(5 + (i % 3) * 0.6).toFixed(1)}`)
    x = nx
  })
  pts.push(`L${W},11 Z`)
  const glints = [{ x: 46, y: 3.2, d: 0 }, { x: 158, y: 2.4, d: 1.4 }, { x: 262, y: 3.4, d: 2.6 }, { x: 352, y: 2.6, d: 0.7 }]
  return (
    <svg className={`fx-navsnow ${className}`} viewBox={`0 0 ${W} 11`} preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="fx-snow-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--fx-snow-top)" }} />
          <stop offset="1" style={{ stopColor: "var(--fx-snow-bot)" }} />
        </linearGradient>
      </defs>
      <path d={pts.join(' ')} fill="url(#fx-snow-g)" className="fx-navsnow-body" />
      {glints.map((g, i) => (
        <path key={i} className="fx-sparkle" style={{ animationDelay: `${g.d}s` }}
          d={`M${g.x},${g.y - 2.2}L${g.x + 0.5},${g.y - 0.5}L${g.x + 2.2},${g.y}L${g.x + 0.5},${g.y + 0.5}L${g.x},${g.y + 2.2}L${g.x - 0.5},${g.y + 0.5}L${g.x - 2.2},${g.y}L${g.x - 0.5},${g.y - 0.5}Z`} />
      ))}
    </svg>
  )
}

/**
 * The metal cap + hanging loop that turns any ring into a Christmas bauble.
 * Sits centred on the top edge of its (relatively positioned) parent.
 */
export function OrnamentCap({ size = '1.1rem', className = '' }: { size?: string; className?: string }) {
  return (
    <svg className={`fx-cap ${className}`} viewBox="0 0 20 18" style={{ width: size }} aria-hidden>
      <defs>
        <linearGradient id="fx-cap-g" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" style={{ stopColor: "var(--fx-cap-dk)" }} />
          <stop offset=".45" style={{ stopColor: "var(--fx-cap-lt)" }} />
          <stop offset="1" style={{ stopColor: "var(--fx-cap-dk)" }} />
        </linearGradient>
      </defs>
      <path d="M10,7.2 C6.6,7.2 6.8,1.4 10,1.4 C13.2,1.4 13.4,7.2 10,7.2" className="fx-cap-loop" />
      <rect x="4.2" y="7" width="11.6" height="7.6" rx="1.6" fill="url(#fx-cap-g)" />
      {[7, 10, 13].map((x) => <line key={x} x1={x} y1={8.2} x2={x} y2={13.4} className="fx-cap-ridge" />)}
      <path d="M3.6,14.6 H16.4" className="fx-cap-lip" />
    </svg>
  )
}

/**
 * The Hoy card wrapped like a present: a satin ribbon across its top-right corner
 * and a bow tied on it. The ribbon catches a slow light; the bow settles in with
 * a small spring when the card lands.
 */
export function GiftBow() {
  return (
    <span className="fx-gift" aria-hidden>
      <span className="fx-ribbon"><span className="fx-ribbon-sheen" /></span>
      <BowSvg className="fx-bow" />
    </span>
  )
}

/** A satin bow in garnet with cream edges. Size it with `width` in CSS. */
export function BowSvg({ className = '', style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg className={className} style={style} viewBox="0 0 48 40" aria-hidden>
      <defs>
        <linearGradient id="fx-bow-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--fx-garnet-lt)" }} />
          <stop offset="1" style={{ stopColor: "var(--fx-garnet-dk)" }} />
        </linearGradient>
      </defs>
      {/* tails */}
      <path d="M22,21 L14,37 L18,35.6 L20.4,38.6 L25,22Z" fill="url(#fx-bow-g)" className="fx-bow-edge" />
      <path d="M26,21 L33,36.4 L29.4,35.4 L27,38.2 L23,22Z" fill="url(#fx-bow-g)" className="fx-bow-edge" />
      {/* loops */}
      <path className="fx-bow-l fx-bow-edge" fill="url(#fx-bow-g)"
        d="M23,19 C15,8 3,7 4,15.5 C5,23 15,23.5 23,19Z" />
      <path className="fx-bow-r fx-bow-edge" fill="url(#fx-bow-g)"
        d="M25,19 C33,8 45,7 44,15.5 C43,23 33,23.5 25,19Z" />
      {/* inner fold shading on the loops */}
      <path d="M21,18.4 C15,13 8.6,12.6 8.6,15.6" className="fx-bow-fold" />
      <path d="M27,18.4 C33,13 39.4,12.6 39.4,15.6" className="fx-bow-fold" />
      {/* knot */}
      <rect x="20.4" y="15.4" width="7.2" height="7.6" rx="2.6" fill="url(#fx-bow-g)" className="fx-bow-edge" />
      <path d="M22.2,17 Q24,16.2 25.8,17" className="fx-bow-shine" />
    </svg>
  )
}

/** A six-arm line snowflake (gold), for foil watermarks. */
export function SnowflakeMark({ className = '' }: { className?: string }) {
  const arm = 'M50,50 L50,8 M50,20 L42,12 M50,20 L58,12 M50,32 L40,24 M50,32 L60,24 M50,44 L45,40 M50,44 L55,40'
  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden>
      {[0, 60, 120, 180, 240, 300].map((a) => <path key={a} d={arm} transform={`rotate(${a} 50 50)`} />)}
      <circle cx="50" cy="50" r="5" />
    </svg>
  )
}

/** A five-point star path centred on (cx, cy). */
export function starPath(cx: number, cy: number, R: number, r = R * 0.45): string {
  let d = ''
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 ? r : R
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    d += `${i ? 'L' : 'M'}${(cx + Math.cos(a) * rad).toFixed(2)},${(cy + Math.sin(a) * rad).toFixed(2)}`
  }
  return d + 'Z'
}
