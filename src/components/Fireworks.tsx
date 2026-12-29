import { useEffect, useRef } from 'react'

// New Year's fireworks, drawn the way they look: a shell opens into fine sparks that
// slow down, fall a little and go out. One at a time, a few seconds apart, and always
// BEHIND the cards (App.tsx mounts it where the snow goes). It used to be blurry discs
// pulsing on top of the text. Under reduced motion it paints one still sky.

interface Spark { a: number; v: number; life: number; w: number }
interface Shell { x: number; y: number; t0: number; rgb: string; sparks: Spark[] }

const DARK = ['198,174,120', '234,222,180', '255,255,255', '116,172,223']
const LIGHT = ['150,112,50', '176,138,66', '120,104,74', '60,118,170']
const DRAG = 1.9     // how fast a spark loses its speed (1/s)
const FALL = 26      // px/s², after the drag
const TAIL = 0.13    // seconds of trail behind each spark
const EVERY = [1.5, 2.9]

const rnd = (a: number, b: number) => a + Math.random() * (b - a)

function shell(W: number, H: number, t0: number, colors: string[], at?: [number, number]): Shell {
  const n = Math.round(rnd(26, 38))
  const reach = rnd(0.8, 1.25) * Math.min(W, 420)
  return {
    x: at ? at[0] * W : rnd(0.08, 0.92) * W,
    y: at ? at[1] * H : rnd(0.08, 0.58) * H,
    t0, rgb: colors[Math.floor(Math.random() * colors.length)],
    sparks: Array.from({ length: n }, (_, i) => ({
      a: (i / n) * Math.PI * 2 + rnd(-0.06, 0.06),
      v: reach * rnd(0.36, 0.58), life: rnd(1.3, 2.1), w: rnd(0.8, 1.5),
    })),
  }
}

export function Fireworks({ className = '', still = false }: { className?: string; still?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const light = !!canvas.closest('[data-theme="light"]') && !canvas.closest('[data-theme="dark"]')
    const colors = light ? LIGHT : DARK
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let W = 0, H = 0
    const resize = () => {
      const r = canvas.getBoundingClientRect()
      W = r.width; H = r.height
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.lineCap = 'round'
    }
    resize()

    const place = (s: Shell, k: Spark, t: number): [number, number] => {
      const d = (k.v / DRAG) * (1 - Math.exp(-DRAG * t))
      return [s.x + Math.cos(k.a) * d, s.y + Math.sin(k.a) * d + 0.5 * FALL * t * t]
    }
    const paint = (s: Shell, t: number) => {
      for (const k of s.sparks) {
        if (t >= k.life) continue
        const [x, y] = place(s, k, t)
        const [px, py] = place(s, k, Math.max(0, t - TAIL * (1 + t)))
        const fade = 1 - t / k.life
        ctx.strokeStyle = `rgba(${s.rgb},${(fade * fade * 0.85).toFixed(3)})`
        ctx.lineWidth = k.w * (0.5 + fade * 0.5)
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke()
      }
    }

    if (still || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      const sky = () => { resize(); ([[0.14, 0.16], [0.86, 0.3], [0.2, 0.62]] as const).forEach((at, i) => paint(shell(W, H, 0, [colors[i]], [...at]), 0.62)) }
      sky()
      const ro = new ResizeObserver(sky)
      ro.observe(canvas)
      return () => ro.disconnect()
    }

    let shells: Shell[] = []
    let raf = 0, last = 0, clock = 0, next = 0.5
    const tick = (now: number) => {
      clock += Math.min(0.05, (now - last) / 1000)
      last = now
      if (clock >= next) { shells.push(shell(W, H, clock, colors)); next = clock + rnd(EVERY[0], EVERY[1]) }
      ctx.clearRect(0, 0, W, H)
      for (const s of shells) paint(s, clock - s.t0)
      shells = shells.filter((s) => clock - s.t0 < 2.2)
      raf = requestAnimationFrame(tick)
    }
    const start = () => { if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick) } }
    const stop = () => { cancelAnimationFrame(raf); raf = 0 }
    const vis = () => (document.hidden ? stop() : start())
    document.addEventListener('visibilitychange', vis)
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    start()
    return () => { stop(); document.removeEventListener('visibilitychange', vis); ro.disconnect() }
  }, [still])
  return <canvas ref={ref} className={`pointer-events-none absolute inset-0 h-full w-full ${className}`} aria-hidden />
}

/** The same burst as a mark, where the banner used an emoji. */
export function BurstMark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden>
      {Array.from({ length: 12 }, (_, i) => {
        const long = i % 2 === 0
        return (
          <g key={i} transform={`rotate(${i * 30} 20 20)`} className="stroke-gold-ink">
            <line x1="20" y1={long ? 11 : 13} x2="20" y2={long ? 5.5 : 9.5} strokeWidth={long ? 1.8 : 1.4} strokeLinecap="round" opacity={long ? 1 : 0.6} />
            {long && <circle cx="20" cy="2.6" r="1.1" className="fill-gold-ink" stroke="none" />}
          </g>
        )
      })}
    </svg>
  )
}
