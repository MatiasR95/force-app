import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

// The air of the opening screen, drawn on one canvas.
//   chalk  magnesium dust hanging in the spotlight, drifting up very slowly
//   snow   the Christmas edition: flakes falling, one in eight catching the gold
//   fizz   between Christmas and New Year: fine gold bubbles rising, like a toast
//
// `puff(x, y)` (canvas px) blows the nearby motes away from a point and throws a
// handful of new ones out of it: the emblem tap. Pauses with the tab; under reduced
// motion it paints a single still frame and puff does nothing.

export type DustMode = 'chalk' | 'snow' | 'fizz'
export interface DustHandle { puff: (x: number, y: number) => void }

interface Mote {
  x: number; y: number; vx: number; vy: number; r: number; a: number
  ph: number; f: number; gold: boolean
  /** extra velocity from a puff, decays */ ix: number; iy: number
  /** seconds left for burst motes (Infinity = ambient) */ life: number
}

function sprite(rgb: string, size = 32): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grd.addColorStop(0, `rgba(${rgb},1)`)
  grd.addColorStop(0.4, `rgba(${rgb},0.7)`)
  grd.addColorStop(1, `rgba(${rgb},0)`)
  g.fillStyle = grd
  g.fillRect(0, 0, size, size)
  return c
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a)

export const Dust = forwardRef<DustHandle, { mode: DustMode; className?: string }>(function Dust({ mode, className = '' }, fwd) {
  const ref = useRef<HTMLCanvasElement>(null)
  const puffRef = useRef<(x: number, y: number) => void>(() => {})
  useImperativeHandle(fwd, () => ({ puff: (x, y) => puffRef.current(x, y) }), [])

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const white = sprite('255,250,240')
    const gold = sprite('232,208,150')
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let W = 0, H = 0
    const resize = () => {
      const r = canvas.getBoundingClientRect()
      W = r.width; H = r.height
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()

    const spawn = (anywhere: boolean): Mote => {
      if (mode === 'snow') {
        const near = Math.random() < 0.22
        return {
          x: Math.random() * W, y: anywhere ? Math.random() * H : -8,
          vx: 0, vy: near ? rnd(26, 38) : rnd(10, 22), r: near ? rnd(2.2, 3.2) : rnd(0.8, 1.9),
          a: near ? rnd(0.7, 0.9) : rnd(0.3, 0.6), ph: Math.random() * 6.3, f: rnd(0.3, 0.7),
          gold: Math.random() < 0.12, ix: 0, iy: 0, life: Infinity,
        }
      }
      if (mode === 'fizz') {
        return {
          x: W * rnd(0.15, 0.85), y: anywhere ? Math.random() * H : H + 6,
          vx: 0, vy: -rnd(14, 34), r: rnd(0.7, 1.8), a: rnd(0.35, 0.8), ph: Math.random() * 6.3,
          f: rnd(1.2, 2.6), gold: true, ix: 0, iy: 0, life: Infinity,
        }
      }
      // chalk: lives inside the beam, mostly in its upper two thirds
      const y = anywhere ? rnd(0.04, 0.7) * H : 0.72 * H
      const spread = 0.12 + (y / H) * 0.38
      return {
        x: W * (0.5 + rnd(-spread, spread)), y,
        vx: rnd(-2, 2), vy: -rnd(2, 7), r: rnd(0.6, 1.8), a: rnd(0.25, 0.75), ph: Math.random() * 6.3,
        f: rnd(0.2, 0.5), gold: Math.random() < 0.3, ix: 0, iy: 0, life: Infinity,
      }
    }
    const N = mode === 'snow' ? 64 : mode === 'fizz' ? 40 : 46
    const motes: Mote[] = Array.from({ length: N }, () => spawn(true))

    let t = 0
    const draw = () => {
      ctx.clearRect(0, 0, W, H)
      for (const m of motes) {
        const sway = mode === 'snow' ? Math.sin(t * m.f + m.ph) * 9 : Math.sin(t * m.f + m.ph) * (mode === 'fizz' ? 1.6 : 5)
        const twinkle = mode === 'fizz' ? 0.55 + 0.45 * Math.sin(t * m.f * 3 + m.ph) : mode === 'chalk' ? 0.7 + 0.3 * Math.sin(t * m.f * 2 + m.ph) : 1
        const fade = m.life === Infinity ? 1 : Math.max(0, Math.min(1, m.life / 0.6))
        const s = m.r * 4
        ctx.globalAlpha = m.a * twinkle * fade
        ctx.drawImage(m.gold ? gold : white, m.x + sway - s / 2, m.y - s / 2, s, s)
      }
    }

    puffRef.current = (px, py) => {
      if (reduce) return
      for (const m of motes) {
        const dx = m.x - px, dy = m.y - py
        const d = Math.hypot(dx, dy) || 1
        if (d < 150) {
          const k = (1 - d / 150) * 150
          m.ix += (dx / d) * k; m.iy += (dy / d) * k
        }
      }
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + rnd(-0.2, 0.2)
        const v = rnd(60, 150)
        motes.push({
          x: px + Math.cos(a) * 30, y: py + Math.sin(a) * 30, vx: 0, vy: mode === 'snow' ? 12 : -4,
          r: rnd(0.9, 2.2), a: rnd(0.6, 1), ph: Math.random() * 6.3, f: rnd(0.4, 0.9), gold: Math.random() < 0.6,
          ix: Math.cos(a) * v, iy: Math.sin(a) * v, life: rnd(0.9, 1.6),
        })
      }
    }

    if (reduce) { draw(); return }

    let raf = 0, last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now; t += dt
      const damp = Math.pow(0.04, dt) // puff impulse loses ~96% per second
      for (let i = motes.length - 1; i >= 0; i--) {
        const m = motes[i]
        m.x += (m.vx + m.ix) * dt; m.y += (m.vy + m.iy) * dt
        m.ix *= damp; m.iy *= damp
        if (m.life !== Infinity) {
          m.life -= dt
          if (m.life <= 0) { motes.splice(i, 1); continue }
        }
        const out = mode === 'snow' ? m.y > H + 10 : m.y < -10
        if (out || m.x < -20 || m.x > W + 20) motes[i] = spawn(false)
      }
      draw()
      raf = requestAnimationFrame(tick)
    }
    const start = () => { if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick) } }
    const stop = () => { cancelAnimationFrame(raf); raf = 0 }
    const vis = () => (document.hidden ? stop() : start())
    document.addEventListener('visibilitychange', vis)
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    start()
    return () => { stop(); document.removeEventListener('visibilitychange', vis); ro.disconnect(); puffRef.current = () => {} }
  }, [mode])

  return <canvas ref={ref} className={`pointer-events-none absolute inset-0 h-full w-full ${className}`} aria-hidden />
})
