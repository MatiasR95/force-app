import './reglamento.css'
import { FERIADOS } from '../lib/feriados'
import { formatARS, recargoAcumulado } from '../lib/pagos'
import { EDICION, LEIDO_KEY } from '../lib/reglamento'
import type { Escena, Estado, Taller } from './taller'

const RECARGO = 5000
const PESOS = [20, 20, 15, 15, 10, 10, 5]
const $ = <T extends Element = HTMLElement>(q: string, r: ParentNode = document) => r.querySelector<T>(q)!
const $$ = <T extends Element = HTMLElement>(q: string, r: ParentNode = document) => [...r.querySelectorAll<T>(q)]
const params = new URLSearchParams(location.search)
const calma = matchMedia('(prefers-reduced-motion: reduce)').matches
const ancho = matchMedia('(min-width: 960px)')
const sala = params.has('sala')
const toque = (ms: number | number[]) => { try { navigator.vibrate?.(ms) } catch { /* no-op */ } }
const leer = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }

// ---- 3D stages ------------------------------------------------------------------------
interface Panel { id: Escena; caja: HTMLElement; sec: HTMLElement; ctx: CanvasRenderingContext2D; ver: boolean; sucio: boolean; e: Estado; meta: Pick<Estado, 'p' | 'k'> }
const paneles: Panel[] = $$('[data-escena]').map((caja) => ({
  id: caja.dataset.escena as Escena, caja, sec: caja.closest('section')!, ctx: $<HTMLCanvasElement>('canvas', caja).getContext('2d')!,
  ver: false, sucio: true, e: { p: 0, k: 0, tx: 0, ty: 0 }, meta: { p: 0, k: 0 },
}))
const panel = (id: Escena) => paneles.find((x) => x.id === id)!
const orden = panel('orden')
orden.e.guardados = [0, 0, 0, 0]
const vuelan = [false, false, false, false]

let taller: Taller | null = null
let calidad = Math.min(1, Math.max(0.4, Number(params.get('q')) || 1))
let raf = 0, antes = 0, tx = 0, ty = 0
let lentos = 0

function medir(s: Panel) {
  const c = s.ctx.canvas
  const dpr = Math.min(devicePixelRatio || 1, 3)
  // up to a full 4K frame per stage; past that nobody can tell and phones suffer
  const area = c.clientWidth * c.clientHeight * dpr * dpr
  const f = dpr * calidad * Math.min(1, Math.sqrt(8_294_400 / Math.max(1, area)))
  const w = Math.round(c.clientWidth * f), h = Math.round(c.clientHeight * f)
  if (w && h && (c.width !== w || c.height !== h)) { c.width = w; c.height = h; s.sucio = true }
}

function objetivo(s: Panel) {
  const vh = innerHeight
  if (s.id === 'tapa') return Math.min(1, Math.max(0, scrollY / Math.max(1, s.sec.offsetHeight)))
  const r = (ancho.matches ? s.sec : s.caja).getBoundingClientRect()
  return Math.min(1, Math.max(0, (vh - r.top) / (vh + r.height)))
}

function cuadro(t: number) {
  raf = 0
  if (!taller) return
  const dt = Math.min(0.05, (t - antes) / 1000 || 0.016)
  // quality drops a step only after a run of slow frames, never for one hiccup
  if (antes && t - antes < 250) {
    lentos = t - antes > 26 ? lentos + 1 : Math.max(0, lentos - 0.5)
    if (lentos > 18 && calidad > 0.5 && !params.has('q')) { calidad *= 0.8; lentos = 0; paneles.forEach((s) => { if (s.ver) medir(s) }) } // the rest resize as they come into view
  }
  antes = t
  let vivo = false
  for (const s of paneles) {
    if (!s.ver) continue
    s.meta.p = calma ? (s.id === 'tapa' ? 0 : 0.5) : objetivo(s)
    const cerca = (a: number, b: number, v: number) => {
      const n = calma ? b : a + (b - a) * (1 - Math.exp(-dt * v))
      return Math.abs(b - n) < 0.0004 ? b : n
    }
    const e = s.e, p = cerca(e.p, s.meta.p, 9), k = cerca(e.k, s.meta.k, s.id === 'final' ? 8 : s.id === 'tapa' ? 1.7 : 12)
    const nx = cerca(e.tx, tx, 6), ny = cerca(e.ty, ty, 6)
    e.aire = !ancho.matches ? 1 : s.id === 'tapa' ? 1.08 : s.id === 'carta' ? 1.04 : 1.24
    let mueve = p !== e.p || k !== e.k || nx !== e.tx || ny !== e.ty || s.sucio
    e.p = p; e.k = k; e.tx = nx; e.ty = ny
    if (s === orden) e.guardados!.forEach((g, i) => {
      if (!vuelan[i] || g >= 1) return
      e.guardados![i] = calma ? 1 : Math.min(1, g + dt / 0.75); mueve = true
      if (e.guardados![i] >= 1) toque(18)
    })
    if (mueve) { taller.pintar(s.id, s.ctx, s.ctx.canvas.width, s.ctx.canvas.height, e); s.sucio = false; vivo = true; s.caja.classList.add('lista') }
  }
  if (vivo) pedir(); else antes = 0
}
function pedir() { if (!raf && taller) raf = requestAnimationFrame(cuadro) }

const vista = new IntersectionObserver((es) => {
  for (const x of es) { const s = paneles.find((q) => q.caja === x.target)!; s.ver = x.isIntersecting; if (s.ver) { medir(s); s.sucio = true } }
  pedir()
}, { rootMargin: '15% 0px' })

/** Draws every shot once, tiny and out of sight, while the reader is still on the cover:
 *  textures and shaders are ready before the scroll gets there, so it never hitches. */
function calentar() {
  if (!taller) return
  const c = document.createElement('canvas'); c.width = c.height = 48
  const ctx = c.getContext('2d')!, cola = paneles.filter((s) => !s.ver)
  taller.reservar(Math.max(...paneles.map((s) => s.ctx.canvas.width)), Math.max(...paneles.map((s) => s.ctx.canvas.height)))
  const una = () => {
    const s = cola.shift(); if (!s || !taller) return
    taller.pintar(s.id, ctx, 48, 48, { ...s.e, p: 0.5 }); paneles.forEach((x) => { if (x.ver) x.sucio = true })
    setTimeout(una, 60)
  }
  una()
}

async function montar() {
  try {
    const { Taller } = await import('./taller')
    taller = new Taller(ancho.matches || (devicePixelRatio >= 3 && (navigator.hardwareConcurrency ?? 4) >= 6))
    taller.gl.domElement.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); document.documentElement.classList.add('sin3d') })
    paneles.forEach((s) => { medir(s); vista.observe(s.caja) })
    const tapa = panel('tapa'); tapa.meta.k = 1
    if (scrollY > innerHeight * 0.5 || calma) tapa.e.k = 1
    pedir()
    setTimeout(calentar, 2400)
  } catch { document.documentElement.classList.add('sin3d') }
}

addEventListener('scroll', () => { pedir(); ubicar() }, { passive: true })
let anchoPrevio = 0
addEventListener('resize', () => {
  // the address bar hiding fires resize on phones: only a width change needs new canvases
  if (innerWidth !== anchoPrevio || ancho.matches) { anchoPrevio = innerWidth; paneles.forEach(medir) }
  pedir(); ubicar()
})
if (matchMedia('(hover: hover) and (pointer: fine)').matches && !calma) {
  addEventListener('pointermove', (e) => { tx = (e.clientX / innerWidth) * 2 - 1; ty = (e.clientY / innerHeight) * 2 - 1; pedir() }, { passive: true })
}

// ---- where am I: the little bar at the bottom loads as you read ---------------------------
const caps = $$('.cap')
const COL: Record<number, string> = { 20: '#2b3a63', 15: '#a47c33', 10: '#2a7a61', 5: '#3a3a3d' }
const ANCHO: Record<number, number> = { 20: 11, 15: 9.5, 10: 8, 5: 6 }
{
  let x = 36
  $('[data-pesas]').innerHTML = PESOS.map((p) => { const r = `<rect x="${x}" y="2" width="${ANCHO[p]}" height="30" rx="2.6" fill="${COL[p]}"/>`; x += ANCHO[p] + 1; return r }).join('')
  $('[data-lista]').innerHTML = caps.map((c, i) => `<li><a href="#${c.id}"><i style="background:${COL[PESOS[i]]}">${PESOS[i]}</i><span>${c.dataset.nombre}</span></a></li>`).join('')
}
const pesas = $$<SVGRectElement>('[data-pesas] rect'), filas = $$('[data-lista] a')
const barrita = $('.barrita')
let nivel = -1
function ubicar() {
  let n = 0
  caps.forEach((c, i) => { if (c.getBoundingClientRect().top < innerHeight * 0.55) n = i + 1 })
  barrita.classList.toggle('sale', scrollY > innerHeight * 0.55)
  if (n === nivel) return
  nivel = n
  pesas.forEach((r, i) => r.classList.toggle('on', i < n))
  filas.forEach((a, i) => (i === n - 1 ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')))
  $('[data-kg]').textContent = String(20 + 2 * PESOS.slice(0, n).reduce((a, b) => a + b, 0))
  $('[data-donde]').textContent = n ? caps[n - 1].dataset.nombre! : 'Índice'
}
const indice = $<HTMLDialogElement>('.indice')
$('[data-indice]').addEventListener('click', () => indice.showModal())
indice.addEventListener('click', (e) => { if (e.target === indice || (e.target as Element).closest('a')) indice.close() })

// ---- reveals ---------------------------------------------------------------------------
const aparece = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('ve'); aparece.unobserve(x.target) } }), { rootMargin: '0px 0px -8% 0px' })
$$('.rev, .texto > h2, .texto > .cab, .medalla').forEach((el) => aparece.observe(el))

// ---- Horarios: the turno that is running right now -------------------------------------------
{
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((p) => [p.type, p.value]))
  const min = Number(partes.hour) * 60 + Number(partes.minute)
  const fecha = `${partes.year}-${partes.month}-${partes.day}`
  const dias = partes.weekday === 'Sat' ? 'sab' : partes.weekday === 'Sun' ? '' : 'sem'
  const m = (s: string) => { const [h, x] = s.split(':').map(Number); return h * 60 + x }
  if (dias && !FERIADOS.some((f) => f.date === fecha)) {
    const li = $$(`[data-dias="${dias}"] li`).find((l) => min >= m(l.dataset.de!) && min < m(l.dataset.a!))
    if (li) { li.classList.add('va'); const a = $('[data-ahora]'); a.hidden = false; a.textContent = `Ahora va el turno de ${li.dataset.de} a ${li.dataset.a}` }
  }
}

// ---- Puntualidad: how much session is left ----------------------------------------------------
{
  const inp = $<HTMLInputElement>('#llegada')
  const ver = () => {
    const v = Number(inp.value), t = 9 * 60 + 30 + v, q = 75 - v
    const hora = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
    $('[data-llegue]').textContent = hora
    $('[data-quedan]').textContent = v ? `Te quedan ${q} minutos` : 'Tenés la sesión completa'
    inp.setAttribute('aria-valuetext', hora); inp.style.setProperty('--v', `${(v / 60) * 100}%`)
    panel('puntualidad').meta.k = v / 75; pedir()
  }
  inp.addEventListener('input', () => { ver(); toque(4) }); ver()
}

// ---- Cuota: what each day of payment means ------------------------------------------------------
{
  const mes = $('[data-mes]')
  mes.innerHTML = Array.from({ length: 31 }, (_, i) => `<button type="button" data-d="${i + 1}" class="${i < 10 ? 'bien' : ''}" aria-pressed="false">${i + 1}</button>`).join('')
  const elegir = (d: number) => {
    $$('button', mes).forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.d) === d)))
    // same rule the app charges with, so the page and Cuenta can never disagree
    const r = recargoAcumulado({ alias: '', recargoSemanal: RECARGO }, new Date(2027, 0, d))
    $('[data-pago]').textContent = `Día ${d}`
    $('[data-recargo]').textContent = r ? `Cuota + ${formatARS(r).replace(/\s/g, '')} de recargo` : 'Cuota sin recargo'
  }
  mes.addEventListener('click', (e) => { const b = (e.target as Element).closest<HTMLElement>('button'); if (b) { elegir(Number(b.dataset.d)); toque(6) } })
  elegir(8)
}

// ---- Orden: put the discs back -------------------------------------------------------------------
const btnGuardar = $<HTMLButtonElement>('[data-guardar]')
function guardar(i = vuelan.indexOf(false)) {
  if (i < 0 || vuelan[i]) return
  vuelan[i] = true; toque(8)
  const n = vuelan.filter(Boolean).length
  $('[data-cuenta]').textContent = `${n} de 4`
  if (n === 4) { btnGuardar.disabled = true; $('span', btnGuardar).textContent = 'Todo en su lugar'; $('[data-gracias]').hidden = false }
  pedir()
}
btnGuardar.addEventListener('click', () => guardar())
orden.ctx.canvas.addEventListener('click', (e) => {
  if (!taller) return
  const c = orden.ctx.canvas, r = c.getBoundingClientRect()
  taller.pintar('orden', orden.ctx, c.width, c.height, orden.e) // leaves the camera on this shot
  const i = taller.tocar(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, vuelan.map(Number))
  if (i >= 0) guardar(i)
})

// ---- the deal -----------------------------------------------------------------------------------------
const btnTrato = $<HTMLButtonElement>('[data-trato]')
function trato(guarda = true) {
  panel('final').meta.k = 1; btnTrato.disabled = true
  $('span', btnTrato).textContent = 'Traba cerrada'; $('[data-hecho]').hidden = false
  barrita.classList.add('cerrada')
  if (guarda) { toque([14, 60, 26]); try { localStorage.setItem(LEIDO_KEY, EDICION) } catch { /* private mode */ } }
  pedir()
}
btnTrato.addEventListener('click', () => trato())
if (leer(LEIDO_KEY) === EDICION) trato(false)

// ---- share, way back ------------------------------------------------------------------------------------
let avisoT = 0
function avisar(t: string) { const a = $('[data-aviso]'); a.textContent = t; a.classList.add('ve'); clearTimeout(avisoT); avisoT = window.setTimeout(() => a.classList.remove('ve'), 2200) }
$$('[data-pasar]').forEach((b) => b.addEventListener('click', async () => {
  const id = b.dataset.pasar!, url = `${location.origin}${location.pathname}${id ? `#${id}` : ''}`
  const text = id ? `Reglamento de Force: ${document.getElementById(id)!.dataset.nombre}` : 'Reglamento interno de Force 2027'
  try {
    if (navigator.share) await navigator.share({ title: 'FORCE', text, url })
    else { await navigator.clipboard.writeText(url); avisar('Enlace copiado') }
  } catch (err) { if ((err as Error).name !== 'AbortError') avisar('No se pudo compartir. Copiá el enlace del navegador.') }
}))
const instalada = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
if (instalada) document.documentElement.classList.add('instalada')
if (params.get('desde') === 'app' || instalada) $$<HTMLAnchorElement>('[data-volver]').forEach((a) => {
  a.hidden = false
  a.addEventListener('click', (e) => {
    // back keeps the app where the member left it; the link itself is the fallback
    if (params.get('desde') === 'app' && document.referrer.startsWith(location.origin) && history.length > 1) { e.preventDefault(); history.go(-1 - saltos) }
  })
})
let saltos = 0
addEventListener('hashchange', () => { saltos++ })

if (sala) import('./sala').then((m) => m.sala({ guardar: () => guardar(), trato: () => trato(false) }))

ubicar()
// text first, metal after: the 3D never delays the page
if ('requestIdleCallback' in window) requestIdleCallback(() => montar(), { timeout: 600 }); else setTimeout(montar, 120)
