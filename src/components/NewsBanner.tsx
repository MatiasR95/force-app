import { useEffect, useState } from 'react'
import { fetchNews, type NewsItem } from '../lib/api'
import { getToken } from '../lib/store'
import { DoorClosed, Clock, Megaphone } from 'lucide-react'

// Gym announcements on Inicio — holiday closures and special hours especially.
// Staff manage these in the config sheet's `novedades` tab; the app just shows
// whatever is in its date window. Non-critical: silent on any failure.

const TONE: Record<string, { icon: typeof Megaphone; chip: string; fg: string }> = {
  cerrado: { icon: DoorClosed, chip: 'bg-amber-400/[0.12] border-amber-400/30', fg: 'text-amber-300' },
  horario: { icon: Clock, chip: 'bg-gold/[0.12] border-gold/25', fg: 'text-gold' },
  info: { icon: Megaphone, chip: 'bg-gold/[0.12] border-gold/25', fg: 'text-gold' },
}

export function NewsBanner() {
  const [news, setNews] = useState<NewsItem[]>([])
  useEffect(() => { fetchNews(getToken()).then(setNews).catch(() => {}) }, [])
  if (!news.length) return null
  return (
    <div className="space-y-2 mb-3">
      {news.map((n, i) => {
        const t = TONE[n.tipo] ?? TONE.info
        const Icon = t.icon
        return (
          <div key={i} className="widget p-3 flex items-center gap-3">
            <span className={`h-10 w-10 shrink-0 grid place-items-center rounded-[14px] border ${t.chip}`}><Icon size={18} className={t.fg} /></span>
            <div className="flex-1 min-w-0">
              <p className="text-white font-bold text-sm leading-tight">{n.titulo}</p>
              {n.mensaje && <p className="text-white/65 text-[0.8rem] leading-snug mt-0.5">{n.mensaje}</p>}
            </div>
          </div>
        )
      })}
    </div>
  )
}
