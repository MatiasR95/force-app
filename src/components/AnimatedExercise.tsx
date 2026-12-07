import { useEffect, useMemo, useRef } from 'react'
import type { MovementPattern } from '../lib/types'
import { frame, planFor, stillFrameT, type Plan, type StyleKey } from '../lib/exerciseMotion'
import { fiestas } from '../lib/fiestas'

// Animated exercise demo: a jointed gold line figure doing one rep, solved per
// frame from a skeleton (src/lib/exerciseMotion.ts) so joints bend instead of
// sliding apart. One shared rAF loop drives every visible icon; off-screen and
// hidden-tab icons don't tick, and reduced-motion users get a still frame of
// the working position. Brand: gold line art, no faces, no text.

export { pickMove, detectImpl } from '../lib/exerciseMotion'

const STYLE: Record<StyleKey, React.SVGProps<SVGPathElement>> = {
  body: { fill: 'none', stroke: 'currentColor', strokeWidth: 3.4, strokeLinecap: 'round', strokeLinejoin: 'round' },
  far: { fill: 'none', stroke: 'currentColor', strokeWidth: 3.2, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: 0.38 },
  gear: { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: 0.5 },
  gearSoft: { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: 0.28 },
  load: { fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' },
  loadFill: { fill: 'currentColor', stroke: 'none' },
  loadFar: { fill: 'currentColor', stroke: 'none', opacity: 0.38 },
  plate: { fill: 'none', stroke: 'currentColor', strokeWidth: 3.6, strokeLinecap: 'round' },
  band: { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeDasharray: '2.6 2.4', opacity: 0.75 },
  cable: { fill: 'none', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round', opacity: 0.7 },
  floor: { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', opacity: 0.22 },
  // Christmas (Dec 8 → Jan 6): every lifter wears a Santa hat, every plate is a bauble
  // (colours via `style`: CSS variables don't resolve inside SVG presentation attributes)
  hat: { style: { fill: 'var(--fx-garnet)', stroke: 'var(--fx-garnet-dk)' }, strokeWidth: 0.6, strokeLinejoin: 'round' },
  hatTrim: { fill: 'none', style: { stroke: 'var(--fx-trim)' }, strokeWidth: 2.6, strokeLinecap: 'round' },
  pom: { style: { fill: 'var(--fx-trim)' }, stroke: 'none' },
  bauble: { style: { fill: 'var(--fx-garnet)' }, stroke: 'none', opacity: 0.62 },
  baubleHi: { fill: 'none', stroke: '#fff', strokeWidth: 1.1, strokeLinecap: 'round', opacity: 0.7 },
  cap: { fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' },
}

// ---- one ticker for every mounted icon ------------------------------------
interface Entry { svg: SVGSVGElement; plan: Plan; visible: boolean; offset: number; festive: boolean }
const entries = new Set<Entry>()
let raf = 0
const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

function tick(now: number) {
  raf = 0
  let any = false
  for (const e of entries) {
    if (!e.visible) continue
    any = true
    const t = ((now / 1000 + e.offset) / e.plan.period) % 1
    const prims = frame(e.plan, t, e.festive)
    const paths = e.svg.children
    for (let i = 0; i < prims.length && i < paths.length; i++) paths[i].setAttribute('d', prims[i].d)
  }
  if (any) raf = requestAnimationFrame(tick)
}
function wake() { if (!raf && entries.size) raf = requestAnimationFrame(tick) }

let io: IntersectionObserver | null = null
const byEl = new WeakMap<Element, Entry>()
function observer() {
  if (io || typeof IntersectionObserver === 'undefined') return io
  io = new IntersectionObserver(list => {
    for (const r of list) { const e = byEl.get(r.target); if (e) e.visible = r.isIntersecting }
    wake()
  })
  return io
}

function useRig(plan: Plan, festive: boolean) {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => {
    const svg = ref.current
    if (!svg || reduced()) return
    // a small per-icon offset so a list of thumbs doesn't move in lockstep
    const e: Entry = { svg, plan, festive, visible: true, offset: (svg.getBoundingClientRect().top % 97) / 97 * 0.6 }
    entries.add(e); byEl.set(svg, e)
    const obs = observer()
    if (obs) { e.visible = false; obs.observe(svg) }
    wake()
    return () => { entries.delete(e); obs?.unobserve(svg) }
  }, [plan, festive])
  return ref
}

function Rig({ plan }: { plan: Plan }) {
  const festive = useMemo(() => !!fiestas(), [])
  const ref = useRig(plan, festive)
  const prims = useMemo(() => frame(plan, reduced() ? stillFrameT(plan) : 0, festive), [plan, festive])
  return (
    <svg ref={ref} viewBox="0 0 100 100" className="h-full w-full" style={{ color: 'rgb(var(--gold-ink-rgb))' }} aria-hidden="true">
      {prims.map((p, i) => <path key={i} d={p.d} {...STYLE[p.s]} />)}
    </svg>
  )
}

/** Just the animated figure, no stage: for heroes that bring their own backdrop. */
export function ExerciseFigure({ name, pattern, className = '' }: { name: string; pattern: MovementPattern; className?: string }) {
  const plan = useMemo(() => planFor(name, pattern), [name, pattern])
  return <div className={className}><Rig plan={plan} /></div>
}

// Name kept for compatibility; renders an animated icon.
export function AnimatedExercise({ name, pattern, size = 'full' }: {
  name: string; pattern: MovementPattern; size?: 'full' | 'thumb'
}) {
  const plan = useMemo(() => planFor(name, pattern), [name, pattern])
  if (size === 'thumb') {
    return <div className="h-11 w-11 shrink-0 rounded-xl bg-black/30 border border-gold/15 grid place-items-center p-0.5"><Rig plan={plan} /></div>
  }
  return (
    <div className="relative h-full w-full bg-dark-stage overflow-hidden grid place-items-center">
      <div className="absolute inset-0 opacity-[0.06]" style={{ backgroundImage: 'radial-gradient(circle, #fff 1px, transparent 1px)', backgroundSize: '16px 16px' }} />
      <div className="relative h-40 w-40"><Rig plan={plan} /></div>
    </div>
  )
}
