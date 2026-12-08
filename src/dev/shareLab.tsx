// Dev-only QA sheet for share images + the year recap (served at /share-lab.html
// by `npm run dev`; not part of the production build).
//   ?k=finish|record|medal|recap|year   open that card's share sheet
//   ?story=1                             open the year recap story
//   ?grid=1                              every card PNG side by side
//   ?celebrate=1                         the end-of-workout celebration (+ share)
import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import '../styles/index.css'
import { ShareCard, type ShareData } from '../components/ShareCard'
import { renderPng } from '../lib/share/cards'
import { computeYearRecap } from '../lib/yearRecap'
import type { SessionLog } from '../lib/store'
import type { RecordEntry } from '../lib/records'
import { YearRecapStory } from '../components/year/YearRecapStory'
import { Celebration } from '../components/Celebration'

const q = new URLSearchParams(location.search)
const LONG = q.has('long')

function demoYear() {
  const sessions: SessionLog[] = []
  let seed = 3
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let t = new Date(2026, 0, 5, 12); t <= new Date(2026, 11, 7, 12); t = new Date(t.getTime() + 86_400_000)) {
    const wd = (t.getDay() + 6) % 7
    const p = wd === 1 || wd === 3 ? 0.82 : wd === 4 ? 0.5 : wd === 5 ? 0.12 : 0.05
    if (t.getMonth() === 6 && t.getDate() < 20) continue // winter holidays
    if (rnd() < p) {
      const date = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
      sessions.push({ date, dayId: 'd', durationMin: 55 + Math.round(rnd() * 35), kg: 5200 + Math.round(rnd() * 4800), bigOne: rnd() < 0.6 ? 'Sentadilla trasera' : 'Peso muerto convencional' })
    }
  }
  const rec = (m: number, d: number, lift: string, kg: number, reps: number): RecordEntry =>
    ({ id: `${m}${d}${lift}`, client: 'x', gender: 'M', lift, kg, reps, ts: new Date(2026, m, d, 19).toISOString() })
  const records = [rec(1, 12, 'sentadilla', 80, 5), rec(3, 2, 'sentadilla', 90, 5), rec(5, 18, 'sentadilla', 100, 3), rec(8, 9, 'sentadilla', 107.5, 3), rec(10, 4, 'sentadilla', 115, 2), rec(4, 7, 'peso-muerto', 120, 5), rec(9, 21, 'peso-muerto', 140, 3)]
  return computeYearRecap({ year: 2026, name: 'Matías Rossi', sessions, records })
}

export const SAMPLES: Record<string, ShareData> = {
  finish: {
    kind: 'finish', name: LONG ? 'Maximiliano Fernández' : 'Matías Rossi', dayLabel: 'Día 2', week: 3, totalKg: 12450, series: 18, streak: 7, durationMin: 72,
    bigOnes: [{ name: LONG ? 'Sentadilla trasera con pausa de 3 segundos en el fondo' : 'Sentadilla trasera', detail: '110 kg × 5', record: true }, { name: 'Peso muerto rumano', detail: '90 kg × 8' }, { name: 'Hip thrust con barra', detail: '120 kg × 10' }],
    quote: 'No tenés que ser el más fuerte de la sala. Solo más fuerte que la semana pasada.',
    signature: [400, 520, 610, 700, 760, 820, 300, 360, 420, 460, 480, 220, 260, 300, 310, 330, 340, 350],
  },
  record: { kind: 'record', name: 'Matías Rossi', lift: LONG ? 'Press de banca con pausa' : 'Sentadilla', thresholdText: '142,5 kg × 3', prevText: 'Tu marca anterior: 137,5 kg × 3', category: '71–83' },
  medal: { kind: 'medal', name: 'Matías Rossi', tier: 'oro', lift: LONG ? 'Press militar de pie' : 'Peso muerto', thresholdText: '160 kg', category: '71–83', nextText: 'Ya tenés la más alta' },
  streak: { kind: 'medal', name: 'Belu Gómez', tier: 'plata', lift: 'Racha', thresholdText: '12 semanas seguidas' },
  recap: { kind: 'recap', name: 'Matías Rossi', monthLabel: LONG ? 'septiembre' : 'noviembre', sessions: 14, totalKg: 128400, comparison: 'un colectivo de línea 🚌', streak: 9, lift: 'Peso muerto', thresholdText: '140 kg × 3' },
  year: { kind: 'year', name: 'Matías Rossi', year: demoYear() },
}

function Grid() {
  const [urls, setUrls] = useState<Record<string, string>>({})
  useEffect(() => {
    Object.entries(SAMPLES).forEach(([k, d]) => renderPng(d).then((b) => b && setUrls((u) => ({ ...u, [k]: URL.createObjectURL(b) }))))
  }, [])
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))', gap: 12, padding: 12 }}>
      {Object.keys(SAMPLES).map((k) => (
        <figure key={k} style={{ margin: 0, color: '#999', font: '12px system-ui' }}>
          {urls[k] ? <img src={urls[k]} style={{ width: '100%', borderRadius: 12, display: 'block' }} /> : 'renderizando…'}
          <figcaption>{k}</figcaption>
        </figure>
      ))}
    </div>
  )
}

function Celebrate() {
  const [share, setShare] = useState(false)
  return (
    <>
      <Celebration title="Día 2 completado" intense stats={{ totalKg: 12450, series: 18, streak: 7, durationMin: 72 }}
        extra="Cerraste la última semana del ciclo. ¡Avisale a tu coach para armar el próximo!" onClose={() => {}} onShare={() => setShare(true)} />
      {share && <ShareCard data={SAMPLES.finish} onClose={() => setShare(false)} />}
    </>
  )
}

function Lab() {
  const k = q.get('k')
  if (q.has('celebrate')) return <Celebrate />
  if (q.has('story')) return <YearRecapStory data={SAMPLES.year.year!} start={Number(q.get('s') ?? 0)} onClose={() => {}} />
  if (k && SAMPLES[k]) return <ShareCard data={SAMPLES[k]} onClose={() => {}} />
  return <Grid />
}

createRoot(document.getElementById('root')!).render(<Lab />)
