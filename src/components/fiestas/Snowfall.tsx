import { useEffect, useRef } from 'react'

// Snow with depth: three layers (far, mid, near) falling at their own speed and
// size, each flake swaying on its own slow sine, and one in ten catching the gold
// light. Drawn on one canvas from pre-rendered soft sprites, so 70 flakes cost
// next to nothing. Stops when the tab is hidden; under reduced motion it paints a
// single still frame.
//
// `burst` = a short shower for the celebration screen (denser, then it stops).

interface Flake { x: number; y: number; r: number; vy: number; sway: number; ph: number; f: number; a: number; gold: boolean }

const LAYERS = [
  { n: 30, r: [0.7, 1.2], vy: [9, 14], a: 0.38, sway: 6 },   // far
  { n: 24, r: [1.3, 2.0], vy: [16, 24], a: 0.62, sway: 10 }, // mid
  { n: 12, r: [2.2, 3.1], vy: [26, 36], a: 0.85, sway: 16 }, // near
]

function sprite(rgb: string, size = 32): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grd.addColorStop(0, `rgba(${rgb},1)`)
  grd.addColorStop(0.35, `rgba(${rgb},0.85)`)
  grd.addColorStop(1, `rgba(${rgb},0)`)
  g.fillStyle = grd
  g.fillRect(0, 0, size, size)
  return c
}

export function Snowfall({ burst = false, className = '' }: { burst?: boolean; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const light = !!canvas.closest('[data-theme="light"]') && !canvas.closest('[data-theme="dark"]')
    // on paper, white snow vanishes: a cool grey-gold flake reads like frost instead
    const snow = sprite(light ? '150,138,110' : '255,255,255')
    const gold = sprite(light ? '150,112,50' : '234,214,160')
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let W = 0, H = 0
    const resize = () => {
      const r = canvas.getBoundingClientRect()
      W = r.width; H = r.height
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()

    const rnd = (a: number, b: number) => a + Math.random() * (b - a)
    const flakes: Flake[] = []
    const scale = burst ? 1.4 : 1
    LAYERS.forEach((L) => {
      for (let i = 0; i < Math.round(L.n * scale); i++) {
        flakes.push({
          x: Math.random() * W, y: burst ? rnd(-H, 0) : Math.random() * H,
          r: rnd(L.r[0], L.r[1]), vy: rnd(L.vy[0], L.vy[1]) * (burst ? 2.2 : 1),
          sway: L.sway, ph: Math.random() * Math.PI * 2, f: rnd(0.25, 0.6), a: L.a * rnd(0.75, 1),
          gold: Math.random() < 0.1,
        })
      }
    })

    const draw = (t: number) => {
      ctx.clearRect(0, 0, W, H)
      for (const k of flakes) {
        const x = k.x + Math.sin(t * k.f + k.ph) * k.sway
        const s = k.r * 4
        ctx.globalAlpha = k.a * (light ? 0.7 : 1)
        ctx.drawImage(k.gold ? gold : snow, x - s / 2, k.y - s / 2, s, s)
      }
    }

    if (reduce) { draw(0); return }

    let raf = 0, last = performance.now(), t0 = last
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const t = (now - t0) / 1000
      let alive = 0
      for (const k of flakes) {
        k.y += k.vy * dt
        if (k.y > H + 8) {
          if (burst) continue
          k.y = -8; k.x = Math.random() * W
        }
        alive++
      }
      // a burst fades itself out over its last second
      if (burst) canvas.style.opacity = String(Math.max(0, Math.min(1, 4.2 - t)))
      draw(t)
      if (!burst || (alive && t < 4.5)) raf = requestAnimationFrame(tick)
    }
    const start = () => { if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick) } }
    const stop = () => { cancelAnimationFrame(raf); raf = 0 }
    const vis = () => (document.hidden ? stop() : start())
    document.addEventListener('visibilitychange', vis)
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    start()
    return () => { stop(); document.removeEventListener('visibilitychange', vis); ro.disconnect() }
  }, [burst])
  return <canvas ref={ref} className={`pointer-events-none absolute inset-0 h-full w-full ${className}`} aria-hidden />
}
