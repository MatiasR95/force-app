import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, Check, ChevronDown, X } from 'lucide-react'
import emblem from '../../assets/logo/emblem_gold_t.png'
import { fetchNews, isDemo, type NewsItem } from '../../lib/api'
import { getToken, localDate } from '../../lib/store'
import { formatARS } from '../../lib/pagos'
import type { CuotaResumen } from '../../lib/cuotaResumen'
import { DEMO_NEWS, marcarVistos, pendientes, telonItems, tituloPartes, type TelonItem } from '../../lib/telon'
import { RollNumber } from '../RollNumber'
import { TelonGlyph } from './TelonGlyph'

// El Telón (dic 2026) — how Inicio delivers news. See lib/telon.ts for the rules.
//
// Two bodies, one object:
//  - the TELÓN: a sheet that drops from the top over half of Inicio, story-style
//    (segments at the top, tap right/left to move, hold to pause, swipe up or the
//    grip to fold it). Portalled to <body>, sized to the app shell (448px max).
//  - the CÁPSULA: where it folds to, under the greeting. The telón's clip-path
//    shrinks onto the capsule's exact rect, so the fold reads as one continuous
//    object, not a close + a new widget. The capsule keeps rotating the news.
// Cuota owes → ember instead of gold, always first, can't be dismissed from the capsule.

const SEEN_KEY = 'force.telon.seen'
const readSeen = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') ?? {} } catch { return {} } }
const writeSeen = (s: Record<string, string>) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify(s)) } catch { /* private mode */ } }

/** the drop: a spring with one soft overshoot (WAAPI can't read CSS vars) */
const SPRING = 'linear(0, 0.012, 0.048 2.3%, 0.19 5%, 0.737 13.3%, 0.94 17.5%, 1.02 20.6%, 1.06 23.6%, 1.072 26.4%, 1.067 29.6%, 1.012 39%, 0.995 44.5%, 0.993 51%, 1.001 67%, 1)'
const FOLD = 'cubic-bezier(.7,0,.18,1)'
const RM = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
const DUR = { cuota: 9000, cerrado: 6500, horario: 6500, info: 6500 }

// one auto-drop per app session: switching tabs back to Inicio must not drop it again
let droppedThisSession = false

// The last good news list, so the drop never waits on Apps Script (a cold call can
// take seconds). Paint from it, refresh behind; expired notices are filtered here
// too, since the cache can be days old.
const NEWS_KEY = 'force.telon.news'
// Inicio mounts again on every return to the tab; the notices don't change that fast
const NEWS_TTL = 5 * 60_000
let newsReadAt = 0
function cachedNews(): NewsItem[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(NEWS_KEY) || 'null')
    if (!Array.isArray(v)) return null
    const hoy = localDate()
    return v.filter((n: NewsItem) => (!n.desde || n.desde <= hoy) && (!n.hasta || n.hasta >= hoy))
  } catch { return null }
}

export function Telon({ cuota, periodo, cumple, onPagar, held = false, quieto = false }: {
  cuota: CuotaResumen | null
  periodo?: string
  cumple: boolean
  onPagar: () => void
  /** something covers Inicio right now (intro, first-run gates): wait for it */
  held?: boolean
  /** another notice already took this opening: go straight to the capsule, drop next time */
  quieto?: boolean
}) {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('telon') : null
  const demoNews = q === 'demo' && isDemo()
  const [news, setNews] = useState<NewsItem[] | null>(() => (demoNews ? DEMO_NEWS : isDemo() ? null : cachedNews()))
  useEffect(() => {
    if (demoNews) return
    if (Date.now() - newsReadAt < NEWS_TTL && cachedNews()) return
    let live = true
    fetchNews(getToken()).then((n) => {
      if (!live) return
      // null = the read failed: keep what we had. Taking it as "no news" used to wipe a
      // holiday notice off the phone on one bad answer.
      if (!n) { setNews((x) => x ?? []); return }
      newsReadAt = Date.now()
      setNews(n)
      if (!isDemo()) try { localStorage.setItem(NEWS_KEY, JSON.stringify(n)) } catch { /* quota */ }
    }).catch(() => { if (live) setNews((x) => x ?? []) })
    return () => { live = false }
  }, [demoNews])

  // `cuota` is a fresh object on every Inicio render (weather, clock, cuenta refresh):
  // key the list on its content, or every re-render would restart the drop's timer.
  const cuotaSig = cuota ? `${cuota.tono}|${cuota.montoN}|${cuota.numero}|${cuota.recargo?.monto}|${cuota.recargo?.enDias}|${cuota.puedePagar}` : ''
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const items = useMemo(() => telonItems(news ?? [], cuota, periodo), [news, cuotaSig, periodo])
  const [open, setOpen] = useState(false)
  const [idx, setIdx] = useState(0)
  const [first, setFirst] = useState(true) // first open drops from the top; later ones grow out of the capsule
  const pillRef = useRef<HTMLButtonElement>(null)
  const [pillIdx, setPillIdx] = useState(0)

  const markSeen = useCallback((ids: string[]) => {
    writeSeen(marcarVistos(readSeen(), ids, items.map((i) => i.id), localDate()))
  }, [items])

  // the drop on entering. Until it's decided the capsule keeps its space but stays
  // invisible, so it never blinks in and straight back out under the telón.
  // Re-runs when fresher news lands: a notice that arrives after the cached list
  // still drops (once). A pending drop is never restarted by a re-render (the cuota
  // landing, the clock ticking): it reads the latest list when it fires. The session
  // flag is set only when it actually drops.
  const [decided, setDecided] = useState(false)
  const latest = useRef({ items, cumple, held })
  latest.current = { items, cumple, held }
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (news == null || held || open || timer.current) return
    if (droppedThisSession || quieto) { setDecided(true); return }
    const dueNow = q != null ? items : pendientes(items, readSeen(), localDate(), cumple)
    if (!dueNow.length) { setDecided(true); return }
    timer.current = window.setTimeout(() => {
      timer.current = undefined
      const { items: it, cumple: c, held: h } = latest.current
      if (h) return // covered meanwhile: the effect runs again when it's uncovered
      const due = q != null ? it : pendientes(it, readSeen(), localDate(), c)
      if (!due.length) { setDecided(true); return }
      droppedThisSession = true
      setIdx(it.indexOf(due[0])); setFirst(true); setOpen(true); setDecided(true)
    }, 380) // just behind Inicio's own entrance
  }, [news, items, cumple, q, held, open, quieto])
  useEffect(() => () => { clearTimeout(timer.current); timer.current = undefined }, [])

  // the handwritten face is only used here: start loading it before the drop
  useEffect(() => { if (items.length) document.fonts?.load('700 1.6rem Caveat').catch(() => {}) }, [items.length])

  // the capsule's rotation (paused while the telón is down)
  useEffect(() => {
    if (open || items.length < 2) return
    const t = window.setInterval(() => setPillIdx((i) => (i + 1) % items.length), 4200)
    return () => clearInterval(t)
  }, [open, items.length])
  useEffect(() => { if (pillIdx >= items.length) setPillIdx(0) }, [items.length, pillIdx])

  if (!items.length) return null
  const pi = items[Math.min(pillIdx, items.length - 1)]
  const debt = items.some((i) => i.kind === 'cuota')
  return (
    <>
      <button ref={pillRef} onClick={() => { setIdx(items.indexOf(pi)); setFirst(false); setOpen(true) }}
        className="telon-pill tap" data-kind={pi.kind} data-debt={debt ? '1' : undefined} data-hidden={open || !decided ? '1' : undefined} tabIndex={open || !decided ? -1 : undefined}
        aria-label={`${pi.kicker}: ${pi.corto}. Abrir ${items.length > 1 ? `los ${items.length} avisos` : 'el aviso'}`}>
        <span className="tp-tile">
          <TelonGlyph kind={pi.kind} key={`g${pi.id}`} />
          {items.length > 1 && !open && (
            <svg className="tp-ring" viewBox="0 0 40 40" aria-hidden key={`r${pillIdx}`}>
              <circle cx={20} cy={20} r={18.5} pathLength={1} />
            </svg>
          )}
        </span>
        <span className="tp-text">
          <span className="tp-kick">{pi.kicker}{items.length > 1 && <span className="tp-n"> · {pillIdx + 1}/{items.length}</span>}</span>
          <span className="tp-title" key={pi.id} style={{ ['--n' as string]: pi.corto.length }}>{pi.corto}</span>
        </span>
        <span className="tp-open" data-owe={debt && pi.kind !== 'cuota' ? '1' : undefined} aria-hidden><ChevronDown size={18} strokeWidth={2.6} /></span>
      </button>
      {open && createPortal(
        <Sheet items={items} start={idx} first={first} pillRef={pillRef} onPagar={onPagar} onSeen={markSeen}
          onClosed={(at) => { setOpen(false); setPillIdx(at) }} />,
        document.body,
      )}
    </>
  )
}

function Sheet({ items, start, first, pillRef, onPagar, onSeen, onClosed }: {
  items: TelonItem[]; start: number; first: boolean
  pillRef: React.RefObject<HTMLButtonElement | null>
  onPagar: () => void
  onSeen: (ids: string[]) => void
  onClosed: (at: number) => void
}) {
  const [i, setI] = useState(start)
  const [held, setHeld] = useState(false)
  const [closing, setClosing] = useState(false)
  const sheet = useRef<HTMLElement>(null)
  const primary = useRef<HTMLButtonElement>(null)
  const it = items[i]
  const last = i === items.length - 1

  useEffect(() => { onSeen([it.id]) }, [it.id, onSeen])

  // does this notice fit? if not, the sheet scrolls (see .telon[data-scroll])
  const inner = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState(false)
  useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const fit = () => setScroll(el.scrollHeight > el.clientHeight + 1)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [i])

  // the arrival: a drop from above (first time) or growing out of the capsule
  useLayoutEffect(() => {
    const el = sheet.current
    if (!el) return
    primary.current?.focus({ preventScroll: true })
    if (RM()) return
    const full = 'inset(0px 0px 0px 0px round 0px 0px 32px 32px)'
    const from = !first && clipToPill(el, pillRef.current)
    el.animate(from
      ? [{ clipPath: from }, { clipPath: full }]
      : [{ transform: 'translateY(-104%)' }, { transform: 'none' }],
    { duration: from ? 620 : 950, easing: from ? 'cubic-bezier(.16,1,.3,1)' : SPRING })
  }, [first, pillRef])

  const close = useCallback(() => {
    if (closing) return
    setClosing(true)
    const el = sheet.current
    const to = el && clipToPill(el, pillRef.current)
    if (!el || RM()) { onClosed(i); return }
    const a = to
      ? el.animate([{ clipPath: 'inset(0px 0px 0px 0px round 0px 0px 32px 32px)' }, { clipPath: to }], { duration: 640, delay: 160, easing: FOLD, fill: 'forwards' })
      : el.animate([{ transform: 'none' }, { transform: 'translateY(-104%)' }], { duration: 420, delay: 120, easing: 'cubic-bezier(.55,0,.75,.2)', fill: 'forwards' })
    a.onfinish = () => onClosed(i)
  }, [closing, i, onClosed, pillRef])

  const go = useCallback((n: number) => {
    if (n >= items.length) return close()
    setI(Math.max(0, n))
  }, [items.length, close])

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      if (e.key === 'ArrowRight') go(i + 1)
      if (e.key === 'ArrowLeft') go(i - 1)
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [close, go, i])

  // story gestures: tap right/left third = next/prev, hold = pause, swipe up = fold
  const g = useRef<{ x: number; y: number; t: number; hold?: number } | null>(null)
  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button,a')) return
    g.current = { x: e.clientX, y: e.clientY, t: performance.now(), hold: window.setTimeout(() => setHeld(true), 220) }
  }
  const onUp = (e: React.PointerEvent) => {
    const s = g.current
    g.current = null
    if (!s) return
    clearTimeout(s.hold)
    const wasHeld = performance.now() - s.t > 220
    setHeld(false)
    const dy = e.clientY - s.y, dx = e.clientX - s.x
    if (dy < -48 && Math.abs(dy) > Math.abs(dx)) return close()
    if (wasHeld || Math.abs(dx) > 12 || Math.abs(dy) > 12) return
    const r = sheet.current!.getBoundingClientRect()
    go(e.clientX - r.left < r.width * 0.3 ? i - 1 : i + 1)
  }

  const debt = it.kind === 'cuota'
  const c = it.cuota
  return (
    <div className="telon-root" data-closing={closing ? '1' : undefined}>
      <div className="telon-scrim" onClick={close} aria-hidden />
      <section ref={sheet} className="telon cq" data-kind={it.kind} data-held={held ? '1' : undefined} data-scroll={scroll ? '1' : undefined}
        role="dialog" aria-modal="false" aria-roledescription="avisos" aria-label={`Novedades de FORCE, ${i + 1} de ${items.length}`}
        onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={() => { g.current = null; setHeld(false) }}>
        <div className="telon-glow" aria-hidden />
        <div className="telon-sweep" key={`s${i}`} aria-hidden />
        <div className="telon-in" ref={inner}>
          <div className="telon-bars" aria-hidden>
            {items.map((x, k) => (
              <span key={x.id} className="tb" data-state={k < i ? 'done' : k === i ? 'now' : 'next'}>
                <i key={k === i ? `on${i}` : 'off'} style={{ animationDuration: `${DUR[x.kind]}ms` }}
                  onAnimationEnd={k === i ? () => go(i + 1) : undefined} />
              </span>
            ))}
          </div>
          <div className="telon-top">
            <img src={emblem} alt="" className="telon-emblem" />
            <span className="telon-kick">{it.kicker}</span>
            {items.length > 1 && <span className="telon-count">{i + 1}<span>/{items.length}</span></span>}
            <button className="telon-x" onClick={close} aria-label="Plegar los avisos"><X size={18} strokeWidth={2.6} /></button>
          </div>

          <div className="telon-body" key={it.id}>
            <div className="telon-tile"><TelonGlyph kind={it.kind} /></div>
            <h2 className="telon-title">
              {tituloPartes(it.titulo).map((p, k) => (
                <Fragment key={k}><span className="tw"><span className={p.num ? 'num' : undefined} style={{ ['--k' as string]: k }}>{p.w}</span></span>{' '}</Fragment>
              ))}
            </h2>
            {it.nota && (
              <p className="telon-nota">{it.nota}
                <svg viewBox="0 0 120 10" preserveAspectRatio="none" aria-hidden><path d="M2 7c20-5 44-6 70-3s34 2 46-1" pathLength={1} /></svg>
              </p>
            )}
            {it.mensaje && <p className="telon-msg">{it.mensaje}</p>}
            {debt && c && (
              <div className="telon-debt">
                <div className="min-w-0">
                  <div className="td-label">{c.tono === 'hoy' ? 'Vence hoy' : 'A pagar'}</div>
                  {c.monto != null && <div className="td-amount"><RollNumber value={formatARS(c.monto)} delay={520} step={55} /></div>}
                  {c.recargo && <span className="td-chip">{c.recargo}</span>}
                </div>
                {c.dias != null && (
                  <div className="td-ring" aria-label={`${c.dias} días de atraso`}>
                    <svg viewBox="0 0 56 56" aria-hidden>
                      <circle cx={28} cy={28} r={24} className="trk" />
                      <circle cx={28} cy={28} r={24} pathLength={1} className="arc" style={{ ['--to' as string]: 1 - Math.min(1, c.dias / 14) }} />
                    </svg>
                    <b>{c.dias}</b><span>{c.dias === 1 ? 'día' : 'días'}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="telon-acts" key={`a${it.id}`}>
            {debt ? (
              <>
                <button ref={primary} className="tl-btn tl-ember" onClick={() => { onPagar(); close() }}>
                  <span className="tl-label">Ver cómo pagar</span><span className="tl-knob"><ArrowRight size={18} strokeWidth={2.6} /></span>
                </button>
                <button className="tl-ghost" onClick={() => go(i + 1)}>{last ? 'Después' : 'Seguir'}</button>
              </>
            ) : (
              <button ref={primary} className="tl-btn tl-gold" onClick={() => go(i + 1)}>
                <span className="sheen" aria-hidden />
                <span className="tl-label">{last ? 'Entendido' : 'Siguiente'}</span>
                <span className="tl-knob">{last ? <Check size={18} strokeWidth={3} /> : <ArrowRight size={18} strokeWidth={2.6} />}</span>
              </button>
            )}
          </div>
        </div>
        <button className="telon-grip" onClick={close} aria-label="Plegar"><i /></button>
      </section>
    </div>
  )
}

/** The capsule's rect, as a clip-path on the sheet (null if it's off screen). */
function clipToPill(sheet: HTMLElement, pill: HTMLElement | null): string | null {
  if (!pill) return null
  const T = sheet.getBoundingClientRect(), P = pill.getBoundingClientRect()
  if (P.bottom < 0 || P.top > innerHeight || P.width === 0) return null
  const r = P.height / 2
  return `inset(${P.top - T.top}px ${T.right - P.right}px ${T.bottom - P.bottom}px ${P.left - T.left}px round ${r}px)`
}
