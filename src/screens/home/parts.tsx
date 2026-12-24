import { Fragment, Suspense, useEffect, useState } from 'react'
import { BarChart3, Sparkles, Cake, Check, ChevronRight, Disc3, Flame, Play, RefreshCw, Scale, UserCog, WalletCards, X } from 'lucide-react'
import { cuandoTurno, type ProximoTurno } from '../../lib/cuenta'
import type { CuotaResumen } from '../../lib/cuotaResumen'
import { clearRivalPending } from '../../lib/rivalWatch'
import { dismissRecap } from '../../components/recapMonth'
import { RecapStory, YearRecapStory } from '../../components/stories'
import { setYearRecapSeen } from '../../lib/store'
import { EventThemeBanner } from '../../components/EventThemeBanner'
import { OrnamentCap } from '../../components/fiestas/Adornos'
import type { HomeData } from './useHome'
import { RollNumber } from '../../components/RollNumber'

// Pieces every Inicio layout shares.

/** The greeting, word by word: each word rises out of its own mask. */
export function Words({ text, start = 0, className = '' }: { text: string; start?: number; className?: string }) {
  return (
    <span className={className} aria-hidden>
      {text.split(' ').map((w, i, all) => (
        <Fragment key={i}>
          <span className="word-rise"><span style={{ ['--w' as string]: start + i }}>{w}</span></span>
          {i < all.length - 1 ? ' ' : ''}
        </Fragment>
      ))}
    </span>
  )
}

export function HeaderActions({ h, onProfile, className = '' }: { h: HomeData; onProfile: () => void; className?: string }) {
  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      <button onClick={h.doRefresh} aria-label="Actualizar mi rutina" aria-busy={h.refresh === 'busy'}
        className={`tap press h-[46px] w-[46px] grid place-items-center rounded-full border text-white/70
          ${h.refresh === 'ok' ? 'bg-gold/20 border-gold/50 text-gold' : 'bg-white/[0.05] border-white/10'}`}>
        {h.refresh === 'ok'
          ? <Check size={18} className="animate-[pop_.35s_ease]" />
          : <RefreshCw size={17} className={h.refresh === 'busy' ? 'animate-spin' : ''} />}
      </button>
      <button onClick={onProfile} aria-label="Perfil"
        className="tap press h-[46px] w-[46px] grid place-items-center rounded-full bg-white/[0.05] border border-white/10 text-white/70">
        <UserCog size={17} />
      </button>
    </div>
  )
}

/** "3 h 12 min" / "45 min" / "en curso" — the island's live countdown. */
export function falta(enMin: number): string {
  if (enMin <= 0) return 'en curso'
  if (enMin < 60) return `${enMin} min`
  const h = Math.floor(enMin / 60), m = enMin % 60
  if (h < 24) return `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}`
  const d = Math.round(enMin / 1440)
  return `${d} día${d === 1 ? '' : 's'}`
}

/** Live-Activity island for the next turno: blooms open, counts down live. */
export function TurnoIsland({ prox, ahora, onClick, className = '' }: {
  prox: ProximoTurno; ahora: Date; onClick?: () => void; className?: string
}) {
  const c = cuandoTurno(prox, ahora)
  const hoy = c.dia === 'hoy'
  return (
    <button onClick={onClick} className={`island tap press flex w-fit max-w-full items-center gap-2.5 min-h-[2.75rem] pl-3.5 pr-1.5 rounded-full text-left ${className}`}
      aria-label={`${prox.recupero ? 'Recuperás' : 'Tu turno'} ${c.dia} ${prox.hora}${hoy ? `, falta ${falta(prox.enMin)}` : ''}`}>
      {hoy ? <span className="live-dot shrink-0" aria-hidden /> : <span className="h-2 w-2 shrink-0 rounded-full bg-gold/70" aria-hidden />}
      <span className="min-w-0 truncate text-[0.88rem] font-semibold">
        <span className="island-pre text-white/60">{prox.recupero ? 'Recuperás' : 'Turno'} </span>
        <span className="text-white font-bold capitalize">{c.dia} {prox.hora}</span>
      </span>
      {hoy && prox.enMin < 24 * 60 && (
        <span className="ml-0.5 shrink-0 rounded-full bg-gold/[0.16] border border-gold/30 px-2.5 py-0.5 text-gold text-[0.78rem] font-black whitespace-nowrap">
          <RollNumber value={prox.enMin <= 0 ? 'ahora' : falta(prox.enMin)} delay={1000} step={60} />
        </span>
      )}
      <span className="island-go"><GoChip to="cuenta" i={0} /></span>
    </button>
  )
}

/** Weather as a living line icon. One family, gold stroke, motion only where the sky moves. */
export function SkyGlyph({ code, size = 44, className = '' }: { code: number; size?: number; className?: string }) {
  const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  const cloud = 'M15 34h19a7 7 0 0 0 .6-14A10 10 0 0 0 15.4 22 6 6 0 0 0 15 34Z'
  const sun = (cx: number, cy: number, r: number, rays = true) => (
    <g>
      {rays && (
        <g className="sky-rays">
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i * Math.PI) / 4
            return <line key={i} {...s} x1={cx + Math.cos(a) * (r + 3.5)} y1={cy + Math.sin(a) * (r + 3.5)} x2={cx + Math.cos(a) * (r + 7)} y2={cy + Math.sin(a) * (r + 7)} />
          })}
        </g>
      )}
      <circle className="sky-core" {...s} cx={cx} cy={cy} r={r} />
    </g>
  )
  let body: React.ReactNode
  if (code === 0) body = sun(24, 24, 8)
  else if (code <= 2) body = <>{sun(30, 17, 6)}<path className="sky-cloud" {...s} d={cloud} transform="translate(-4 4)" /></>
  else if (code === 3) body = <><path className="sky-cloud-b" {...s} d={cloud} transform="translate(6 -6) scale(.8)" opacity={.45} /><path className="sky-cloud" {...s} d={cloud} transform="translate(-2 2)" /></>
  else if (code <= 48) body = <>{[18, 24, 30].map((y, i) => <line key={y} className="sky-fog" style={{ animationDelay: `${-i * 1.5}s` }} {...s} x1={10 + i * 2} y1={y} x2={38 - i * 2} y2={y} />)}</>
  else if (code <= 67 || (code >= 80 && code <= 82)) body = <>
    <path className="sky-cloud" {...s} d={cloud} transform="translate(-1 -5)" />
    {[18, 25, 32].map((x, i) => <line key={x} className="sky-drop" style={{ animationDelay: `${i * 0.35}s` }} {...s} x1={x} y1={34} x2={x - 1.5} y2={38} />)}
  </>
  else if (code <= 77) body = <>
    <path className="sky-cloud" {...s} d={cloud} transform="translate(-1 -5)" />
    {[18, 25, 32].map((x, i) => <circle key={x} className="sky-flake" style={{ animationDelay: `${i * 0.8}s` }} cx={x} cy={36} r={1.3} fill="currentColor" />)}
  </>
  else body = <>
    <path className="sky-cloud" {...s} d={cloud} transform="translate(-1 -6)" />
    <path className="sky-bolt" {...s} d="M25 30l-4 7h5l-3 6" />
  </>
  return <svg viewBox="0 0 48 48" width={size} height={size} className={className} aria-hidden>{body}</svg>
}

/** Small cuota ring for a widget: the payment window as an arc, today as a dot. */
export function CuotaRing({ c, size = 72 }: { c: CuotaResumen; size?: number | string }) {
  const S = 72, C = 36, R = 29, ARC = 270
  const frac = (d: number) => Math.min(1, Math.max(0, (d - 1) / Math.max(1, c.limite - 1)))
  const len = 2 * Math.PI * R * (ARC / 360)
  const pagada = c.tono === 'ok'
  const neutro = c.tono === 'neutro'
  const done = pagada ? 1 : c.tono === 'vencida' ? 1 : frac(c.hoy)
  const ang = -ARC / 2 + done * ARC
  const pt = (deg: number) => { const a = (deg * Math.PI) / 180; return [C + R * Math.sin(a), C - R * Math.cos(a)] }
  const [dx, dy] = pt(ang)
  const arc = `M ${pt(-ARC / 2).join(' ')} A ${R} ${R} 0 1 1 ${pt(ARC / 2).join(' ')}`
  const stroke = neutro ? 'rgb(var(--fg-rgb) / 0.3)' : 'rgb(var(--gold-rgb))'
  return (
    <svg viewBox={`0 0 ${S} ${S}`} style={{ width: size, height: size }} aria-hidden className="shrink-0">
      <path d={arc} fill="none" stroke="rgb(var(--fg-rgb) / 0.10)" strokeWidth={5} strokeLinecap="round" />
      <path d={arc} fill="none" stroke={stroke} strokeWidth={5} strokeLinecap="round" className="ring-sweep"
        style={{ ['--len' as string]: `${len}`, strokeDashoffset: len * (1 - done), animationDelay: '.3s' }} />
      {!pagada && !neutro && c.tono !== 'vencida' && <circle cx={dx} cy={dy} r={4} fill="rgb(var(--fg-rgb))" stroke="rgb(var(--bg-rgb))" strokeWidth={2} />}
      {pagada
        ? <path d="M26 37l7 7 13-15" fill="none" stroke="rgb(var(--gold-rgb))" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" className="check-draw" />
        : <text x={C} y={C + 2} textAnchor="middle" dominantBaseline="middle" fontSize={c.numero != null && c.numero > 9 ? 20 : 23} fontWeight={900}
          fill="rgb(var(--fg-rgb))" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {c.numero == null ? '·' : c.tono === 'hoy' ? '!' : c.numero}
        </text>}
    </svg>
  )
}

/** Inicio's attention slot + the day's event, as quiet notification rows (gym news: components/telon). */
export function Attention({ h, onGoRecords }: { h: HomeData; onGoRecords: () => void }) {
  const [recapOpen, setRecapOpen] = useState(false)
  const [anualOpen, setAnualOpen] = useState(false)
  // offered = fetched, so the tap opens it at once
  useEffect(() => { if (h.alerta === 'recap') RecapStory.preload().catch(() => {}) }, [h.alerta])
  useEffect(() => { if (h.anual) YearRecapStory.preload().catch(() => {}) }, [!!h.anual]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <EventThemeBanner />
      {h.alerta === 'cumple' && (
        <Note icon={<Cake size={18} />} title={`¡Feliz cumpleaños${h.first ? `, ${h.first}` : ''}!`}>
          Hoy entrenás con todo. La sala te festeja.
        </Note>
      )}
      {h.alerta === 'anual' && h.anual && (
        <Note icon={<Sparkles size={18} />} title={<>Tu {h.anual.year} en FORCE ya está</>}
          go="abrir" onClick={() => setAnualOpen(true)} onClose={() => { setYearRecapSeen(h.anual!.year); h.setAnual(null) }}>
          {h.anual.days.length} días entrenando, contados uno por uno. Miralo y compartilo.
        </Note>
      )}
      {anualOpen && h.anual && <Suspense fallback={null}><YearRecapStory data={h.anual} onClose={() => { setAnualOpen(false); setYearRecapSeen(h.anual!.year); h.setAnual(null) }} /></Suspense>}
      {h.alerta === 'recap' && h.recap && (
        <Note icon={<Disc3 size={18} />} title={<>Tu <span className="capitalize">{h.recap.label}</span> en FORCE está listo</>}
          go="abrir" onClick={() => setRecapOpen(true)} onClose={() => { dismissRecap(h.recap!.ym); h.setRecap(null) }}>
          {h.recap.sessions} entrenamiento{h.recap.sessions === 1 ? '' : 's'} para revivir.
        </Note>
      )}
      {recapOpen && h.recap && <Suspense fallback={null}><RecapStory data={h.recap} onClose={() => { setRecapOpen(false); h.setRecap(null) }} /></Suspense>}
      {h.alerta === 'rival' && h.rivals.length > 0 && (
        <Note icon={<Flame size={18} />} title="Te pasaron un récord" go="panel" onClick={onGoRecords}
          onClose={() => { clearRivalPending(); h.setRivals([]) }}>
          {h.rivals[h.rivals.length - 1].text} La revancha se gana con constancia.
        </Note>
      )}
      {h.otherBdays.length > 0 && (
        <Note icon={<Cake size={18} />} title={`Hoy cumple${h.otherBdays.length > 1 ? 'n' : ''} años ${h.otherBdays.map((b) => b.client.split(' ')[0]).join(', ')}`}>
          Si {h.otherBdays.length > 1 ? 'los cruzás' : 'lo cruzás'} en la sala, saludá.
        </Note>
      )}
    </>
  )
}

function Note({ icon, title, children, onClick, onClose, go }: {
  icon: React.ReactNode; title: React.ReactNode; children?: React.ReactNode; onClick?: () => void; onClose?: () => void; go?: GoTo
}) {
  const Body = onClick ? 'button' : 'div'
  return (
    <div className="widget flex items-center gap-3 p-3 mb-3">
      <Body onClick={onClick} className={`flex items-center gap-3 flex-1 min-w-0 text-left ${onClick ? 'tap -m-1 p-1 rounded-[18px]' : ''}`}>
        <span className="note-icon h-10 w-10 shrink-0 grid place-items-center rounded-[14px] bg-gold/[0.12] border border-gold/25 text-gold">{icon}</span>
        <span className="min-w-0">
          <span className="block text-white font-extrabold text-[0.95rem] leading-tight">{title}</span>
          {children && <span className="block text-white/65 text-[0.8rem] font-medium leading-snug mt-1">{children}</span>}
        </span>
        {onClick && go && <span className="ml-auto"><GoChip to={go} i={0} /></span>}
      </Body>
      {onClose && <button onClick={onClose} aria-label="Cerrar" className="h-9 w-9 grid place-items-center text-white/40 shrink-0"><X size={16} /></button>}
    </div>
  )
}

export function BwNudge({ h, onProfile }: { h: HomeData; onProfile: () => void }) {
  if (!h.needBw) return null
  return (
    <button onClick={onProfile} className="tap press w-full text-left flex items-center gap-3 py-3 border-t border-white/[0.07]">
      <Scale size={18} className="text-gold/80 shrink-0" />
      <span className="text-white/70 text-[0.88rem] font-medium flex-1 min-w-0">
        {h.bodyweightMissing ? 'Cargá tu peso para clasificar tus récords por categoría.' : 'Pasó un mes: actualizá tu peso para mantener tu categoría.'}
      </span>
      <GoChip to="perfil" i={4} />
    </button>
  )
}

export const fechaLarga = (d: Date) => d.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })
const WD = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
export const shortDay = (iso: string) => WD[new Date(iso + 'T00:00:00').getDay()]

/** The greeting's sky: the time of day as a gold line glyph (rain wins over the hour). */
export function GreetingSky({ hour, code, size = 28, className = '' }: { hour: number; code?: number; size?: number; className?: string }) {
  const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  const wet = code != null && code >= 51
  const night = hour >= 20 || hour < 6
  if (wet && !night) return <SkyGlyph code={code!} size={size} className={className} />
  if (night) {
    const star = (x: number, y: number, r: number, d: number) => (
      <path key={`${x}`} className="sky-twinkle" style={{ animationDelay: `${d}s` }} fill="currentColor"
        d={`M${x} ${y - r}L${x + r * 0.3} ${y - r * 0.3}L${x + r} ${y}L${x + r * 0.3} ${y + r * 0.3}L${x} ${y + r}L${x - r * 0.3} ${y + r * 0.3}L${x - r} ${y}L${x - r * 0.3} ${y - r * 0.3}Z`} />
    )
    return (
      <svg viewBox="0 0 48 48" width={size} height={size} className={className} aria-hidden>
        <path {...s} d="M29 11a14 14 0 1 0 9 22A11 11 0 0 1 29 11Z" />
        {star(36, 12, 3, 0)}{star(42, 22, 2, 1.1)}{star(12, 9, 2, 2)}
      </svg>
    )
  }
  if (hour < 12) {
    // morning: the sun clearing the horizon
    return (
      <svg viewBox="0 0 48 48" width={size} height={size} className={className} aria-hidden>
        <defs><clipPath id="gs-hz"><rect x="0" y="0" width="48" height="33" /></clipPath></defs>
        <g clipPath="url(#gs-hz)">
          <g className="sky-rise">
            <g>
              {[-150, -120, -90, -60, -30].map((a) => {
                const r = (a * Math.PI) / 180
                return <line key={a} {...s} x1={24 + Math.cos(r) * 13} y1={33 + Math.sin(r) * 13} x2={24 + Math.cos(r) * 18} y2={33 + Math.sin(r) * 18} />
              })}
            </g>
            <circle {...s} cx={24} cy={33} r={9} />
          </g>
        </g>
        <line {...s} x1={6} y1={33} x2={42} y2={33} />
        <line {...s} x1={14} y1={39} x2={34} y2={39} opacity={0.45} />
      </svg>
    )
  }
  return <SkyGlyph code={code ?? 0} size={size} className={className} />
}

export interface RingSpec { key: string; v: number; color: string; label: string; value: string; sub?: string; onClick?: () => void }

/** The watch-face rings, shrunk to a complication: week, cuota, next turno. */
export function StatusRings({ rings, size = 100, onClick, open, bauble = false }: { rings: RingSpec[]; size?: number; onClick: () => void; open: boolean; bauble?: boolean }) {
  const S = 100, C = 50, W = 8.5, GAP = 2.5
  const btn = (
    <button onClick={onClick} aria-expanded={open} aria-label={`Tu día: ${rings.map((r) => `${r.label} ${r.value}`).join(', ')}`}
      className="tap press rings-halo relative shrink-0 rounded-full" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${S} ${S}`} className="w-full h-full -rotate-90" aria-hidden>
        {rings.map((r, i) => {
          const rad = C - W / 2 - 1 - i * (W + GAP)
          const len = 2 * Math.PI * rad
          return (
            <g key={r.key}>
              <circle cx={C} cy={C} r={rad} fill="none" stroke={r.color} strokeOpacity={0.14} strokeWidth={W} />
              {r.v > 0 && (
                <circle cx={C} cy={C} r={rad} fill="none" stroke={r.color} strokeWidth={W} strokeLinecap="round" className="ring-sweep"
                  style={{ ['--len' as string]: `${len}`, strokeDashoffset: len * (1 - Math.min(1, r.v)), animationDelay: `${450 + i * 150}ms` }} />
              )}
            </g>
          )
        })}
      </svg>
    </button>
  )
  // Christmas: a cap and a loop on top, and the rings hang and sway like a bauble
  if (!bauble) return btn
  return <span className="fx-bauble">{btn}<OrnamentCap size="1.35rem" /></span>
}

export function RingsLegend({ rings, open }: { rings: RingSpec[]; open: boolean }) {
  return (
    <div className="disclose" data-open={open ? '1' : '0'}>
      <div>
        <div className="widget mt-3 px-3.5 py-1">
          {rings.map((r) => {
            const Tag = r.onClick ? 'button' : 'div'
            return (
              <Tag key={r.key} onClick={r.onClick} className={`w-full text-left flex items-center gap-3 py-2.5 border-b border-white/[0.07] last:border-0 ${r.onClick ? 'tap' : ''}`}>
                <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: r.color }} />
                <span className="text-white/65 text-[0.8rem] font-semibold flex-1 min-w-0">{r.label}</span>
                <span className="text-right shrink-0">
                  <span className="text-white text-[0.9rem] font-black tabular-nums">{r.value}</span>
                  {r.sub && <span className="text-white/50 text-[0.75rem] font-semibold"> {r.sub}</span>}
                </span>
                {r.onClick && <ChevronRight size={14} className="text-gold/70 shrink-0 -mr-1" aria-hidden />}
              </Tag>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ---- tappable signposts ------------------------------------------------------

const GO_ICON = { cuenta: WalletCards, panel: BarChart3, perfil: UserCog, abrir: Play } as const
export type GoTo = keyof typeof GO_ICON

/** "Tap me — this opens <tab>": the destination's own nav icon + an arrow. */
export function GoChip({ to, i = 0 }: { to: GoTo; i?: number }) {
  const Icon = GO_ICON[to]
  return (
    <span className="go-chip" aria-hidden style={{ ['--nd' as string]: `${1.5 + i * 0.4}s` }}>
      <Icon size={13} strokeWidth={2.2} />
      <ChevronRight size={12} strokeWidth={2.6} className="go-chip-arrow" />
    </span>
  )
}

/** One document listener for every `.tap`: ripple from the finger + a tick of haptics. */
let tapFxOn = false
export function useTapFx() {
  useEffect(() => {
    if (tapFxOn) return
    tapFxOn = true
    const down = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.('.tap') as HTMLElement | null
      if (!el) return
      const r = el.getBoundingClientRect()
      el.style.setProperty('--tx', `${e.clientX - r.left}px`)
      el.style.setProperty('--ty', `${e.clientY - r.top}px`)
      el.dataset.rip = '0'
      void el.offsetWidth // restart the animation
      el.dataset.rip = '1'
      try { navigator.vibrate?.(6) } catch { /* no-op */ }
    }
    document.addEventListener('pointerdown', down, { passive: true })
    return () => { document.removeEventListener('pointerdown', down); tapFxOn = false }
  }, [])
}

/** First 3 visits to Inicio: the signposts take turns nudging. Then quiet forever. */
export function useTapTour(): boolean {
  const [on] = useState(() => {
    try {
      const n = Number(localStorage.getItem('force.tapTour') || 0)
      localStorage.setItem('force.tapTour', String(n + 1))
      return n < 3
    } catch { return false }
  })
  return on
}
