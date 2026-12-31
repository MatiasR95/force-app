// The barbell of "La traba", drawn on a 2D canvas from pre-rendered pieces (the same 3D
// bar, discs and collar as the reglamento page, shot with an orthographic camera). In that
// view everything slides along ONE screen axis, so a disc going on or the collar under a
// finger is a translated picture: 110 KB of WebP, no three.js in the app.
import barra from '../../assets/traba/barra.webp'
import d20 from '../../assets/traba/d20.webp'
import d15 from '../../assets/traba/d15.webp'
import d10 from '../../assets/traba/d10.webp'
import t0 from '../../assets/traba/t0.webp'
import t1 from '../../assets/traba/t1.webp'
import t2 from '../../assets/traba/t2.webp'
import t3 from '../../assets/traba/t3.webp'
import t4 from '../../assets/traba/t4.webp'
import t5 from '../../assets/traba/t5.webp'

/** x, y = top-left corner relative to the piece's own centre, in render px (1400 px = 1 m) */
const PIEZAS = {
  barra: { src: barra, x: -750, y: -122, w: 1235, h: 219 },
  d20: { src: d20, x: -249, y: -317, w: 498, h: 634 },
  d15: { src: d15, x: -244, y: -317, w: 488, h: 634 },
  d10: { src: d10, x: -237, y: -316, w: 474, h: 632 },
  t0: { src: t0, x: -48, y: -67, w: 134, h: 191 },
  t1: { src: t1, x: -48, y: -67, w: 134, h: 176 },
  t2: { src: t2, x: -48, y: -67, w: 134, h: 153 },
  t3: { src: t3, x: -52, y: -67, w: 139, h: 138 },
  t4: { src: t4, x: -61, y: -77, w: 148, h: 148 },
  t5: { src: t5, x: -65, y: -90, w: 152, h: 161 },
}
type Pieza = keyof typeof PIEZAS
// one metre along the bar, up, and towards the camera, on screen
const EJE = [999.7, 135.9], ARRIBA = [0, -1386.5], FONDO = [-980.1, 138.6]

/** Design box of the drawing. The bar crosses its left edge exactly at y = ALTO / 2. */
export const ANCHO = 390, ALTO = 380
/** slope of the bar on screen: the sheet's top edge follows it */
export const PENDIENTE = EJE[1] / EJE[0]
const K = 0.4, OX = 104, AX = EJE[0] * K, AY = EJE[1] * K, OY = ALTO / 2 + OX * PENDIENTE
/** [piece, seat along the sleeve, half thickness], in metres */
const DISCOS: Array<[Pieza, number, number]> = [['d20', 0.035, 0.033], ['d15', 0.0972, 0.028], ['d10', 0.1474, 0.021]]
/** where the open collar waits */
export const ESPERA = 0.395
export const tope = (n: number) => DISCOS[n - 1][1] + DISCOS[n - 1][2] + 0.002
export const asiento = (n: number) => DISCOS[n - 1][1]
export const enPantalla = (m: number): [number, number] => [OX + m * AX, OY + m * AY]
export const aMetros = (px: number) => px / AX

export interface Pose {
  /** position of each disc, or null while it is not there */
  discos: Array<number | null>
  traba: number | null
  /** 0 = lever open, 1 = locked */
  palanca: number
  golpe: number
}

export type Imagenes = Record<Pieza, HTMLImageElement>
/** All or nothing: without the pictures (no signal) the notice waits for another day. */
export function cargarImagenes(): Promise<Imagenes> {
  const ks = Object.keys(PIEZAS) as Pieza[]
  return Promise.all(ks.map((k) => new Promise<[Pieza, HTMLImageElement]>((ok, no) => {
    const im = new Image()
    im.onload = () => ok([k, im]); im.onerror = () => no(new Error(k))
    im.src = PIEZAS[k].src
  }))).then((xs) => Object.fromEntries(xs) as Imagenes)
}

export function dibujar(c: CanvasRenderingContext2D, im: Imagenes, p: Pose, escala: number) {
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.clearRect(0, 0, c.canvas.width, c.canvas.height)
  c.setTransform(escala, 0, 0, escala, 0, p.golpe * escala)
  const pieza = (k: Pieza, m: number) => {
    const q = PIEZAS[k], [a, b] = enPantalla(m)
    c.drawImage(im[k], a + q.x * K, b + q.y * K, q.w * K, q.h * K)
  }
  // The sleeve comes out through a hole: the bar again, clipped to that ellipse and to
  // everything on its right.
  const manga = (cara: number, r: number) => {
    const [a, b] = enPantalla(cara)
    const e = (t: number): [number, number] => [
      a + (ARRIBA[0] * Math.cos(t) + FONDO[0] * Math.sin(t)) * r * K,
      b + (ARRIBA[1] * Math.cos(t) + FONDO[1] * Math.sin(t)) * r * K,
    ]
    const arriba = e(0), abajo = e(Math.PI)
    const formas: Array<Array<[number, number]>> = [
      [arriba, [arriba[0] + AX, arriba[1] + AY], [abajo[0] + AX, abajo[1] + AY], abajo],
      Array.from({ length: 40 }, (_, i) => e((i / 40) * Math.PI * 2)),
    ]
    for (const f of formas) {
      c.save(); c.beginPath(); f.forEach(([x, y]) => c.lineTo(x, y)); c.closePath(); c.clip()
      pieza('barra', 0); c.restore()
    }
  }
  pieza('barra', 0)
  DISCOS.forEach(([k, , medio], i) => {
    const m = p.discos[i]
    if (m == null) return
    pieza(k, m)
    if (m < 0.5) manga(m + medio, 0.0256)
  })
  if (p.traba != null) {
    pieza(`t${Math.round(p.palanca * 5)}` as Pieza, p.traba)
    if (p.traba < 0.44) manga(p.traba + 0.033, 0.0256)
  }
}
