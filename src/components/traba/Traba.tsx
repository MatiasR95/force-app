import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight } from 'lucide-react'
import '../../styles/traba.css'
import { EDICION, MAX_AVISOS } from '../../lib/reglamento'
import { aceptarReglamento, avisoVisto, REGLAMENTO_URL, reglamentoAceptado } from '../../lib/reglamentoStore'
import { aMetros, ALTO, ANCHO, asiento, cargarImagenes, dibujar, enPantalla, ESPERA, PENDIENTE, tope, type Imagenes, type Pose } from './barra'

// "La traba" (Jan 2027): the notice that the year's reglamento is ready. A gold sheet hangs
// from a loaded bar; every showing adds a disc, and sliding the collar home accepts. The
// third showing closes the collar by itself. Rules in lib/reglamento.ts.
// `?traba=1|2|3` shows any of the three without counting or saving anything.

const calma = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const toque = (p: number | number[]) => { try { navigator.vibrate?.(p) } catch { /* no-op */ } }
const sale = (t: number) => 1 - (1 - t) ** 3
const clamp = (v: number) => Math.min(1, Math.max(0, v))
const ENTRADA = 1700 // ms until everything has landed: from here on the notice counts as seen

interface Anim { t0: number; ms: number; f: (k: number) => void; fin?: () => void; suave?: boolean }
type Fase = 'carga' | 'entra' | 'hecho' | 'sale' | 'fuera'

export function Traba({ n, prueba = false, dondeQueda, tab, onCerrada, onFin, onFallo }: {
  n: number
  prueba?: boolean
  /** where the member finds it later: "Cuenta", or "Mi progreso" in Modo Simple */
  dondeQueda: string
  tab: string
  /** the sheet left: the screen underneath can carry on */
  onCerrada: () => void
  onFin: () => void
  /** pictures didn't load (no signal): nothing shown, nothing counted */
  onFallo: () => void
}) {
  const [fase, setFase] = useState<Fase>('carga')
  const [im, setIm] = useState<Imagenes | null>(null)
  const [guia, setGuia] = useState(false)
  const [seña, setSeña] = useState<{ x: number; y: number } | null>(null)
  const auto = n >= MAX_AVISOS

  const cb = useRef({ onCerrada, onFin, onFallo }); cb.current = { onCerrada, onFin, onFallo }
  useEffect(() => {
    let vivo = true
    // the headline face is only used here: ready before the sheet rises, never swapped mid-air
    const letra = Promise.race([Promise.all([document.fonts?.load('900 26px Archivo'), document.fonts?.load('700 23px Caveat')]), new Promise((r) => setTimeout(r, 1500))]).catch(() => {})
    const corte = new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), 7000))
    Promise.race([Promise.all([cargarImagenes(), letra]), corte])
      .then(([x]) => { if (vivo) { setIm(x); setFase('entra') } }, () => { if (vivo) cb.current.onFallo() })
    return () => { vivo = false }
  }, [])

  // ---- the drawing: one pose, one animation loop ------------------------------------------
  const lienzo = useRef<HTMLCanvasElement>(null)
  const pose = useRef<Pose>({ discos: [0, 1, 2].map((i) => (i < n - 1 ? asiento(i + 1) : null)), traba: null, palanca: 0, golpe: 0 })
  const anims = useRef<Anim[]>([])
  const raf = useRef(0)
  const relojes = useRef<number[]>([])
  const luego = useCallback((f: () => void, ms: number) => { relojes.current.push(window.setTimeout(f, ms)) }, [])
  const pintar = useCallback(() => {
    const cv = lienzo.current, c = cv?.getContext('2d')
    if (cv && c && im) dibujar(c, im, pose.current, cv.width / ANCHO)
  }, [im])
  const paso = useCallback((t: number) => {
    raf.current = 0
    for (const a of [...anims.current]) {
      const k = (t - a.t0) / a.ms
      if (k < 0) continue
      a.f(clamp(k))
      if (k >= 1) { anims.current = anims.current.filter((x) => x !== a); a.fin?.() }
    }
    pintar()
    if (anims.current.length && !raf.current) raf.current = requestAnimationFrame(paso)
  }, [pintar])
  const animar = useCallback((ms: number, f: (k: number) => void, fin?: () => void, espera = 0, suave = false) => {
    if (calma()) { f(1); pintar(); fin?.(); return }
    anims.current.push({ t0: performance.now() + espera, ms, f, fin, suave })
    if (!raf.current) raf.current = requestAnimationFrame(paso)
  }, [paso, pintar])
  useEffect(() => () => { cancelAnimationFrame(raf.current); raf.current = 0; anims.current = []; relojes.current.forEach(clearTimeout) }, [])

  // ---- size: the bar shrinks before the text ever has to ----------------------------------
  const raiz = useRef<HTMLDivElement>(null)
  const cuerpo = useRef<HTMLDivElement>(null)
  const escala = useRef(1)
  useLayoutEffect(() => {
    const r = raiz.current, c = cuerpo.current
    if (!r || !c || fase === 'carga') return
    const medir = () => {
      const w = r.clientWidth, libre = r.clientHeight - parseFloat(getComputedStyle(r).paddingTop) - c.scrollHeight - 12
      const s = Math.min(w / ANCHO, Math.max(0.46, libre / 300))
      escala.current = s
      r.style.setProperty('--s', String(s))
      r.style.setProperty('--cae', `${w * PENDIENTE}px`)
      r.toggleAttribute('data-chica', s < 0.66)
      r.toggleAttribute('data-corre', c.scrollHeight > c.clientHeight + 1)
      const cv = lienzo.current!, dpr = Math.min(3, Math.max(2, devicePixelRatio || 1))
      const px = Math.round(ANCHO * s * dpr)
      if (cv.width !== px) { cv.width = px; cv.height = Math.round(ALTO * s * dpr) }
      pintar()
    }
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(r); ro.observe(c)
    return () => ro.disconnect()
  }, [fase, pintar])

  // ---- leaving ------------------------------------------------------------------------------
  const cerrada = useRef(false)
  const irse = useCallback((conSeña: boolean) => {
    if (cerrada.current) return
    cerrada.current = true
    if (!prueba) avisoVisto() // closed by hand = it was seen, however fast
    setGuia(false); setFase('sale')
    luego(() => {
      setFase('fuera'); cb.current.onCerrada()
      if (!conSeña) { cb.current.onFin(); return }
      const b = document.querySelector(`[data-tab="${tab}"]`)?.getBoundingClientRect()
      setSeña(b ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : { x: innerWidth / 2, y: innerHeight - 40 })
      luego(() => cb.current.onFin(), 3300)
    }, calma() ? 0 : 430)
  }, [luego, prueba, tab])

  // ---- the collar -----------------------------------------------------------------------------
  const hecho = useRef(false)
  const golpe = useCallback(() => {
    toque(14)
    animar(260, (k) => { pose.current.golpe = Math.sin(k * Math.PI * 2) * (1 - k) * 4 })
  }, [animar])
  const cerrar = useCallback((como: 'traba' | 'boton' | 'auto') => {
    if (hecho.current) return
    hecho.current = true
    setGuia(false)
    if (como !== 'auto' && !prueba) { avisoVisto(); aceptarReglamento(como) }
    if (cuerpo.current) cuerpo.current.style.minHeight = `${cuerpo.current.offsetHeight}px` // "Trato hecho" is shorter: the bar must not drop
    anims.current = anims.current.filter((a) => !a.suave)
    const de = pose.current.traba ?? ESPERA, a = tope(n), solo = como === 'auto'
    animar(solo ? 1100 : 260, (k) => { pose.current.traba = de + (a - de) * (solo ? k * k * (3 - 2 * k) : sale(k)) }, () => {
      toque([12, 50, 24])
      animar(230, (k) => { pose.current.palanca = k * k }, () => {
        golpe()
        if (!solo) { setFase('hecho'); luego(() => irse(true), 1900) }
      })
    })
  }, [animar, golpe, irse, luego, n, prueba])

  // ---- the arrival ------------------------------------------------------------------------------
  const listo = useRef(false)
  useEffect(() => {
    if (fase !== 'entra' || listo.current) return
    listo.current = true
    const s = asiento(n)
    animar(620, (k) => { pose.current.discos[n - 1] = s + (1 - sale(k)) * 0.75 }, golpe, 420)
    animar(560, (k) => { pose.current.traba = ESPERA + (1 - sale(k)) * 0.5 }, () => {
      if (auto) luego(() => cerrar('auto'), 450)
      else setGuia(true)
    }, 950)
    // seen = it was on screen, landed, with the app in front
    const contar = () => {
      if (document.visibilityState !== 'visible') { luego(contar, 1000); return }
      if (!prueba) avisoVisto()
    }
    luego(contar, ENTRADA)
  }, [fase, n, auto, prueba, animar, golpe, cerrar, luego])

  // while nobody touches it, the collar hints which way it goes
  useEffect(() => {
    if (!guia || calma()) return
    const t = window.setInterval(() => {
      const de = pose.current.traba ?? ESPERA
      animar(900, (k) => { pose.current.traba = de - Math.sin(k * Math.PI) * 0.035 }, undefined, 0, true)
    }, 3000)
    return () => clearInterval(t)
  }, [guia, animar])

  const agarre = useRef<{ x: number; de: number } | null>(null)
  const punto = (e: React.PointerEvent) => {
    const r = lienzo.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / escala.current, (e.clientY - r.top) / escala.current]
  }
  const baja = (e: React.PointerEvent) => {
    if (hecho.current || auto || !guia || pose.current.traba == null) return
    const [x, y] = punto(e), [a, b] = enPantalla(pose.current.traba)
    if (Math.hypot(x - a, y - b) > 58) return
    anims.current = anims.current.filter((q) => !q.suave)
    agarre.current = { x, de: pose.current.traba }
    setGuia(false); toque(6)
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ }
  }
  const mueve = (e: React.PointerEvent) => {
    const g = agarre.current
    if (!g) return
    const fin = tope(n)
    pose.current.traba = Math.min(0.43, Math.max(fin, g.de + aMetros(punto(e)[0] - g.x)))
    pintar()
    if (pose.current.traba <= fin + 0.006) { agarre.current = null; cerrar('traba') }
  }
  const suelta = () => {
    if (!agarre.current) return
    agarre.current = null
    const de = pose.current.traba ?? ESPERA, fin = tope(n)
    if (de < fin + (ESPERA - fin) * 0.45) { cerrar('traba'); return }
    animar(420, (k) => { pose.current.traba = de + (ESPERA - de) * sale(k) }, () => { if (!hecho.current) setGuia(true) })
  }

  // ---- focus, keyboard, coming back from the page ---------------------------------------------------
  const hoja = useRef<HTMLDivElement>(null)
  const descartar = useCallback(() => {
    if (hecho.current && !auto) return // accepted: it is already saying goodbye
    irse(auto)
  }, [auto, irse])
  useEffect(() => {
    if (fase !== 'entra') return
    const antes = document.activeElement as HTMLElement | null
    hoja.current?.focus({ preventScroll: true })
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') descartar()
      if (e.key !== 'Tab') return
      const xs = [...hoja.current!.querySelectorAll<HTMLElement>('a,button')]
      if (!xs.length) return
      const i = xs.indexOf(document.activeElement as HTMLElement)
      e.preventDefault(); xs[(i + (e.shiftKey ? -1 : 1) + xs.length) % xs.length].focus()
    }
    // "Volver a la app" can restore this very page: accepted over there, nothing left to ask
    const vuelve = (e: PageTransitionEvent) => { if (e.persisted && !prueba && !auto && reglamentoAceptado()) irse(true) }
    addEventListener('keydown', tecla); addEventListener('pageshow', vuelve)
    return () => { removeEventListener('keydown', tecla); removeEventListener('pageshow', vuelve); antes?.focus?.({ preventScroll: true }) }
  }, [fase, auto, prueba, descartar, irse])

  if (fase === 'carga') return null
  if (fase === 'fuera') return seña && createPortal(
    <div className="tr-seña" role="status" style={{ ['--x' as string]: `${seña.x}px`, ['--y' as string]: `${seña.y}px` }}>
      <i aria-hidden /><i aria-hidden /><b>Lo encontrás en {dondeQueda}</b>
    </div>, document.body)

  const [titulo, texto] = fase === 'hecho' || (fase === 'sale' && hecho.current && !auto)
    ? ['Trato hecho', 'Gracias. Nos vemos en tu turno.']
    : auto ? ['Reglamento aceptado', `Ya te lo mostramos tres veces, así que cerramos la traba por vos. Podés leerlo cuando quieras en ${dondeQueda}.`]
      : n === 1 ? [`Ya está el reglamento ${EDICION}`, 'Siete acuerdos para que cada turno salga bien. Te recomendamos leerlo.']
        : ['¿Pudiste leer el reglamento?', 'Ahí están los horarios, la cuota, los feriados y el orden del espacio.']
  const fin = titulo === 'Trato hecho'
  return createPortal(
    <div ref={raiz} className="tr-root" data-sale={fase === 'sale' ? '' : undefined}>
      <div className="tr-velo" onClick={() => { if (guia || (auto && hecho.current)) descartar() }} aria-hidden />
      <div ref={hoja} className="tr-hoja" role="dialog" aria-modal="true" aria-labelledby="tr-titulo" tabIndex={-1}>
        <div className="tr-oro" aria-hidden />
        <div className="tr-figura" aria-hidden>
          <canvas ref={lienzo} onPointerDown={baja} onPointerMove={mueve} onPointerUp={suelta} onPointerCancel={suelta} />
          <div className="tr-guia" data-on={guia ? '' : undefined}>
            <svg viewBox="0 0 44 34"><path d="M40 31C36 14 24 7 6 9M14 2 5 9l8 8" /></svg>
            <span>cerrá la traba<br />para aceptar</span>
          </div>
        </div>
        <div ref={cuerpo} className="tr-cuerpo">
          <div className="tr-texto" key={titulo} aria-live="polite">
            {!fin && <p className="tr-n">Aviso {n} de {MAX_AVISOS}</p>}
            <h2 id="tr-titulo" data-fin={fin ? '' : undefined}>{titulo}</h2>
            <p className="tr-p">{texto}</p>
          </div>
          <div className="tr-acts" data-fin={fin ? '' : undefined} aria-hidden={fin || undefined}>
            <a className="tr-leer" href={REGLAMENTO_URL} tabIndex={fin ? -1 : undefined} onClick={() => { if (!prueba) avisoVisto() }}>
              Leer el reglamento <ArrowRight size="1.15em" strokeWidth={2.8} aria-hidden />
            </a>
            <div className="tr-dos">
              {auto
                ? <button className="tr-si" onClick={descartar}>Entendido</button>
                : <>
                  <button className="tr-si" tabIndex={fin ? -1 : undefined} onClick={() => cerrar('boton')}>Acepto</button>
                  <button className="tr-no" tabIndex={fin ? -1 : undefined} onClick={descartar}>Ahora no</button>
                </>}
            </div>
            <p className="tr-legal">Al pagar tu cuota y usar la app, lo aceptás.</p>
          </div>
        </div>
      </div>
    </div>, document.body)
}
