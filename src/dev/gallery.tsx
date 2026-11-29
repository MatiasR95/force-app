// Dev-only QA sheet for the exercise animations (served at /gallery.html by
// `npm run dev`; not part of the production build). Each card shows the live
// loop plus three still frames so a broken joint is easy to spot.
import { createRoot } from 'react-dom/client'
import { useMemo, useState } from 'react'
import '../styles/index.css'
import { AnimatedExercise } from '../components/AnimatedExercise'
import { frame, planFor } from '../lib/exerciseMotion'
import { GALLERY } from './galleryNames'

function Still({ name, t }: { name: string; t: number }) {
  const prims = useMemo(() => frame(planFor(name, 'other'), t), [name, t])
  return (
    <svg viewBox="0 0 100 100" style={{ width: Number(new URLSearchParams(location.search).get('s') ?? 150), height: Number(new URLSearchParams(location.search).get('s') ?? 150), color: '#C6AE78', background: '#1a1712', borderRadius: 6 }}>
      {prims.map((p, i) => <path key={i} d={p.d} fill={p.s.includes('Fill') ? 'currentColor' : 'none'} stroke={p.s.includes('Fill') ? 'none' : 'currentColor'} strokeWidth={p.s === 'body' || p.s === 'far' ? 3.4 : 1.8} strokeLinecap="round" strokeLinejoin="round" opacity={p.s === 'far' || p.s === 'loadFar' ? 0.38 : p.s.startsWith('gear') || p.s === 'floor' ? 0.35 : 1} />)}
    </svg>
  )
}

function App() {
  const [q, setQ] = useState(new URLSearchParams(location.search).get('q') ?? '')
  const pg = new URLSearchParams(location.search).get('p')
  const all = GALLERY.filter(n => n.toLowerCase().includes(q.toLowerCase()))
  const list = pg === null ? all : all.slice(Number(pg) * 3, Number(pg) * 3 + 3)
  return (
    <div style={{ padding: 16, color: '#eee', fontFamily: 'system-ui' }}>
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="filtrar" style={{ marginBottom: 12, padding: 6 }} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(' + (new URLSearchParams(location.search).get('w') ?? 560) + 'px, 1fr))', gap: 12 }}>
        {list.map(n => {
          const plan = planFor(n, 'other')
          return (
            <div key={n} data-name={n} style={{ border: '1px solid #333', borderRadius: 10, padding: 8 }}>
              <div style={{ fontSize: 12, marginBottom: 4 }}>{n} <span style={{ opacity: 0.5 }}>· {plan.move} · {plan.ctx.impl}{plan.ctx.uniArm ? ' · 1brazo' : ''}{plan.ctx.uniLeg ? ' · 1pie' : ''}{plan.ctx.alt ? ' · alt' : ''}</span></div>
              <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: 4 }}>{(new URLSearchParams(location.search).get('t') ?? '0,0.27,0.5').split(',').map(Number).map(t => <Still key={t} name={n} t={t} />)}</div>
                <AnimatedExercise name={n} pattern="other" size="thumb" />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
// reuse one root across hot reloads
const w = window as unknown as { __galleryRoot?: ReturnType<typeof createRoot> }
w.__galleryRoot ??= createRoot(document.getElementById('root')!)
w.__galleryRoot.render(<App />)
