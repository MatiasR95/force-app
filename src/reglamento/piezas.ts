// The 3D pieces, all built in code from the gym's own kit: bumper discs with the real
// FORCE / TAURUS lettering, the bar with its knurling, the yellow lock collar and the
// disc rack. Units are metres. The bar lies along X; the camera looks at faces from +X.
import * as THREE from 'three'
import { EMBLEMA, LETRAS, pasos } from './marca'

export const R = 0.225
const SEG = 128

export interface Pesa { kg: 20 | 15 | 10 | 5; t: number }
/** Loading order = chapter order. 20 kg bar + both sides = 210 kg. */
export const PESAS: Pesa[] = [
  { kg: 20, t: 0.066 }, { kg: 20, t: 0.066 }, { kg: 15, t: 0.056 }, { kg: 15, t: 0.056 },
  { kg: 10, t: 0.042 }, { kg: 10, t: 0.042 }, { kg: 5, t: 0.028 },
]
const COLOR: Record<number, [string, string]> = {
  20: ['#1d2740', '#141b2e'], 15: ['#8a6a2e', '#6f5423'], 10: ['#1f5a48', '#174637'], 5: ['#1b1b1d', '#111112'],
}
const GAP = 0.0012
/** Centre of each disc once it is seated against the shoulder. */
export const ASIENTO = PESAS.reduce<number[]>((a, p, i) => {
  const prev = i ? a[i - 1] + PESAS[i - 1].t / 2 + GAP : 0.002
  a.push(prev + p.t / 2); return a
}, [])
export const FIN_PILA = ASIENTO[6] + PESAS[6].t / 2
export const MANGA = 0.462
const TROCHA = 1.31

// seeded, so every phone draws the same rubber
function azar(seed: number) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646 }

/** Splits every corner of a lathe profile so edges stay crisp under smooth normals. */
function filo(p: Array<[number, number]>, e = 0.0005): THREE.Vector2[] {
  const out: THREE.Vector2[] = []
  p.forEach(([x, y], i) => {
    const v = new THREE.Vector2(x, y)
    for (const q of [p[i - 1], p[i + 1]]) {
      if (!q) { if (!i || i === p.length - 1) out.push(v.clone()); continue }
      const d = new THREE.Vector2(q[0] - x, q[1] - y); const l = d.length()
      out.push(v.clone().add(d.multiplyScalar(Math.min(e, l * 0.4) / l)))
    }
  })
  return out
}
function torno(p: Array<[number, number]>, seg = SEG, e?: number) {
  return new THREE.LatheGeometry(filo(p, e), seg).rotateZ(-Math.PI / 2)
}

// ---- disc faces ---------------------------------------------------------------------
function trazo(d: string) { return new Path2D(d) }

/** Letters along an arc. `ang` is the clock angle of the word's centre (0 = top). */
function arco(c: CanvasRenderingContext2D, word: string, ang: number, radio: number, alto: number, abre = 1.28) {
  const k = alto / 59
  const ws = [...word].map((l) => LETRAS[l][1] * k)
  const gap = alto * 0.16 * abre
  const total = ws.reduce((a, b) => a + b, 0) + gap * (ws.length - 1)
  let s = -total / 2
  ;[...word].forEach((l, i) => {
    const a = ang + (s + ws[i] / 2) / radio
    c.save(); c.rotate(a); c.translate(-ws[i] / 2, -radio - alto / 2); c.scale(k, k); c.translate(0, -4)
    c.fill(trazo(LETRAS[l][0]), 'evenodd'); c.restore()
    s += ws[i] + gap
  })
}
function lienzo(n: number) {
  const el = document.createElement('canvas'); el.width = el.height = n
  return [el, el.getContext('2d')!] as const
}
function rotulos(c: CanvasRenderingContext2D, n: number, kg: number | null) {
  const u = n / 2 / R // px per metre
  arco(c, 'FORCE', 0, 0.147 * u, 0.05 * u)
  arco(c, 'TAURUS', Math.PI, 0.147 * u, 0.05 * u, 1.1)
  if (kg) for (const a of [Math.PI / 2, -Math.PI / 2]) arco(c, String(kg), a, 0.147 * u, 0.034 * u)
}
function caraTex(kg: number, n: number) {
  const [el, c] = lienzo(n); const rnd = azar(kg * 97 + 7)
  const [base, hondo] = COLOR[kg]
  c.fillStyle = base; c.fillRect(0, 0, n, n)
  c.translate(n / 2, n / 2)
  const u = n / 2 / R
  c.fillStyle = hondo; c.beginPath(); c.arc(0, 0, 0.194 * u, 0, 7); c.arc(0, 0, 0.096 * u, 0, 7, true); c.fill()
  c.fillStyle = '#ddd8c9'; rotulos(c, n, kg)
  // wear: the paint loses specks, the rubber keeps a little dust
  for (let i = 0; i < 5200; i++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * n / 2, s = (0.4 + rnd() * 1.5) * (n / 1024)
    c.fillStyle = rnd() < 0.55 ? hondo : `rgba(255,255,255,${0.03 + rnd() * 0.07})`
    c.fillRect(Math.cos(a) * r, Math.sin(a) * r, s, s)
  }
  const t = new THREE.CanvasTexture(el); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}
function relieveTex(n: number) {
  const [el, c] = lienzo(n); const rnd = azar(4242)
  c.fillStyle = '#707070'; c.fillRect(0, 0, n, n)
  const u = n / 1024
  for (let i = 0; i < 26000; i++) {
    const g = 88 + rnd() * 52 | 0
    c.fillStyle = `rgb(${g},${g},${g})`; const s = (1 + rnd() * 2) * u
    c.fillRect(rnd() * n, rnd() * n, s, s)
  }
  c.translate(n / 2, n / 2); c.fillStyle = '#e2e2e2'; rotulos(c, n, null)
  const t = new THREE.CanvasTexture(el); t.anisotropy = 8
  return t
}

const acero = new THREE.MeshStandardMaterial({ color: '#c9ccd2', metalness: 1, roughness: 0.27 })
const aceroMate = new THREE.MeshStandardMaterial({ color: '#a4a7ad', metalness: 1, roughness: 0.44 })

const geo = new Map<number, THREE.BufferGeometry>()
function discoGeo(t: number) {
  const hit = geo.get(t); if (hit) return hit
  const h = t / 2
  const g = torno([
    [R, 0], [R, h - 0.007], [R - 0.0025, h - 0.002], [R - 0.008, h], [0.2, h], [0.195, h - 0.004],
    [0.098, h - 0.004], [0.092, h - 0.0008], [0.066, h - 0.0008], [0.062, h - 0.0045], [0.044, h - 0.0045], [0.043, h - 0.006],
  ])
  const p = g.attributes.position, uv = g.attributes.uv
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 - p.getZ(i) / (2 * R), 0.5 + p.getY(i) / (2 * R))
  geo.set(t, g); return g
}
const insertoGeo = new Map<number, THREE.BufferGeometry>()
function inserto(t: number) {
  const hit = insertoGeo.get(t); if (hit) return hit
  const h = t / 2
  const g = torno([[0.046, h - 0.006], [0.046, h - 0.001], [0.0445, h + 0.0004], [0.0275, h + 0.0004], [0.0262, h - 0.001], [0.0262, 0]], 72)
  insertoGeo.set(t, g); return g
}

export class Discos {
  private mats = new Map<number, THREE.MeshStandardMaterial>()
  private relieve: THREE.Texture
  constructor(private n: number) { this.relieve = relieveTex(Math.min(n, 1024)) }
  private mat(kg: number) {
    let m = this.mats.get(kg)
    if (!m) {
      m = new THREE.MeshStandardMaterial({ map: caraTex(kg, this.n), bumpMap: this.relieve, bumpScale: 1.6, roughness: 0.66, metalness: 0.02 })
      this.mats.set(kg, m)
    }
    return m
  }
  hacer({ kg, t }: Pesa) {
    const g = new THREE.Group()
    for (const giro of [0, Math.PI]) {
      const cara = new THREE.Mesh(discoGeo(t), this.mat(kg)); const ins = new THREE.Mesh(inserto(t), aceroMate)
      for (const m of [cara, ins]) { m.rotation.y = giro; m.castShadow = m.receiveShadow = true; g.add(m) }
    }
    g.userData.kg = kg
    return g
  }
}

// ---- bar ----------------------------------------------------------------------------
function moleteado() {
  const [el, c] = lienzo(64)
  c.fillStyle = '#000'; c.fillRect(0, 0, 64, 64); c.strokeStyle = '#fff'; c.lineWidth = 9
  for (let i = -64; i <= 128; i += 32) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 64, 64); c.moveTo(i, 64); c.lineTo(i + 64, 0); c.stroke() }
  const t = new THREE.CanvasTexture(el); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8
  return t
}
function eje(r: number, x0: number, x1: number, m: THREE.Material, seg = 48) {
  const g = new THREE.CylinderGeometry(r, r, x1 - x0, seg, 1, true).rotateZ(-Math.PI / 2)
  const mesh = new THREE.Mesh(g, m); mesh.position.x = (x0 + x1) / 2; mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
function tapaTex() {
  const [el, c] = lienzo(512)
  c.fillStyle = '#121213'; c.fillRect(0, 0, 512, 512)
  c.strokeStyle = '#C6AE78'; c.lineWidth = 9; c.beginPath(); c.arc(256, 256, 214, 0, 7); c.stroke()
  c.fillStyle = '#C6AE78'; c.save(); c.translate(256 - 150, 150); c.scale(300 / 367, 300 / 367); EMBLEMA.forEach((d) => c.fill(trazo(d))); c.restore()
  c.save(); c.translate(256 - 75, 300); c.scale(0.62, 0.62); let x = 0
  c.fillStyle = '#f5f4f2'
  for (const l of 'FORCE') { c.save(); c.translate(x, 0); c.fill(trazo(LETRAS[l][0]), 'evenodd'); c.restore(); x += LETRAS[l][1] + 8 }
  c.restore()
  const t = new THREE.CanvasTexture(el); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}
export function barra() {
  const g = new THREE.Group()
  const bump = moleteado(); bump.repeat.set(26, 150)
  const agarre = new THREE.MeshStandardMaterial({ color: '#b3b6bc', metalness: 1, roughness: 0.42, bumpMap: bump, bumpScale: 2.4 })
  const r = 0.0142
  g.add(eje(r, -0.17, 0, acero), eje(r, -0.555, -0.17, agarre), eje(r, -0.755, -0.555, acero), eje(r, -1.14, -0.755, agarre), eje(r, -1.31, -1.14, acero))
  const manga = () => {
    const s = new THREE.Group()
    const hombro = new THREE.Mesh(torno([[r, -0.034], [0.024, -0.034], [0.026, -0.031], [0.026, -0.012], [0.0375, -0.0105], [0.039, -0.009], [0.039, -0.001], [0.0375, 0], [0.025, 0]], 72), acero)
    const estrias = new THREE.MeshStandardMaterial({ color: '#c3c6cc', metalness: 1, roughness: 0.3 })
    const cuerpo = new THREE.Mesh(torno([[0.025, 0], [0.025, MANGA - 0.004], [0.0235, MANGA], [0.021, MANGA], [0.0205, MANGA - 0.0015]], 72), estrias)
    const tapa = new THREE.Mesh(new THREE.CircleGeometry(0.0207, 64).rotateY(Math.PI / 2), new THREE.MeshStandardMaterial({ map: tapaTex(), roughness: 0.4, metalness: 0.25 }))
    tapa.position.x = MANGA - 0.0014
    for (const m of [hombro, cuerpo, tapa]) { m.castShadow = m.receiveShadow = true; s.add(m) }
    return s
  }
  const der = manga(), izq = manga()
  izq.position.x = -TROCHA; izq.rotation.y = Math.PI
  g.add(der, izq)
  return g
}

// ---- yellow lock collar ---------------------------------------------------------------
export function traba() {
  const g = new THREE.Group()
  const plast = new THREE.MeshPhysicalMaterial({ color: '#f0b400', roughness: 0.36, clearcoat: 0.55, clearcoatRoughness: 0.25 })
  const goma = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.85 })
  const ext = (s: THREE.Shape, d: number, m: THREE.Material, x = 0) => {
    const geom = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.0016, bevelThickness: 0.0016, bevelSegments: 3, curveSegments: 40 }).rotateY(Math.PI / 2)
    const mesh = new THREE.Mesh(geom, m); mesh.position.x = x; mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
  // body: a chunky ring with flats, a hinge ear and a latch ear
  const cuerpo = new THREE.Shape()
  const lados = 9
  for (let i = 0; i <= lados; i++) {
    const a = (i / lados) * Math.PI * 2 + 0.2, q = 0.0455
    if (!i) cuerpo.moveTo(Math.cos(a) * q, Math.sin(a) * q)
    else { const m = a - Math.PI / lados; cuerpo.quadraticCurveTo(Math.cos(m) * q * 1.09, Math.sin(m) * q * 1.09, Math.cos(a) * q, Math.sin(a) * q) }
  }
  cuerpo.holes.push(new THREE.Path().absarc(0, 0, 0.0275, 0, Math.PI * 2, true))
  g.add(ext(cuerpo, 0.03, plast))
  const banda = new THREE.Shape().absarc(0, 0, 0.0292, 0, Math.PI * 2, false) as THREE.Shape
  banda.holes.push(new THREE.Path().absarc(0, 0, 0.0256, 0, Math.PI * 2, true))
  g.add(ext(banda, 0.032, goma, -0.0004))
  // lever, hinged on the viewer's right
  const piv = new THREE.Group(); const px = 0.0475, py = 0.022
  piv.position.set(0, py, -px)
  const a0 = Math.atan2(py, px), a1 = Math.PI * 0.86
  const lev = new THREE.Shape()
  lev.absarc(0, 0, 0.0635, a0 - 0.12, a1, false)
  lev.lineTo(Math.cos(a1 + 0.16) * 0.071, Math.sin(a1 + 0.16) * 0.071)
  lev.lineTo(Math.cos(a1 + 0.19) * 0.053, Math.sin(a1 + 0.19) * 0.053)
  lev.absarc(0, 0, 0.0505, a1, a0 - 0.12, true)
  const lm = ext(lev, 0.02, plast, 0.005); lm.position.y = -py; lm.position.z = px
  piv.add(lm)
  const perno = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.036, 24).rotateZ(Math.PI / 2), acero)
  perno.position.x = 0.015; piv.add(perno)
  const oreja = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.03, 32).rotateZ(Math.PI / 2), plast)
  oreja.position.set(0.015, py, -px); g.add(oreja, piv)
  for (const a of [2.6, 3.9, 5.2]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.0033, 0.0033, 0.002, 20).rotateZ(Math.PI / 2), acero)
    t.position.set(0.0325, Math.sin(a) * 0.0385, -Math.cos(a) * 0.0385); g.add(t)
  }
  /** 0 = open, 1 = locked */
  const cerrar = (k: number) => { piv.rotation.x = (1 - k) * 1.15 }
  cerrar(0)
  return { g, cerrar }
}

// ---- emblem in gold -------------------------------------------------------------------
export function emblema() {
  const g = new THREE.Group()
  const oro = new THREE.MeshPhysicalMaterial({ color: '#c79f52', metalness: 1, roughness: 0.22, clearcoat: 0.4, clearcoatRoughness: 0.2 })
  const s = 0.6 / 367
  for (const d of EMBLEMA) {
    const sh = new THREE.Shape()
    for (const { t, n } of pasos(d)) {
      const X = (i: number) => (n[i] - 183.5) * s, Y = (i: number) => (76 - n[i]) * s
      if (t === 'M') sh.moveTo(X(0), Y(1)); else if (t === 'L') sh.lineTo(X(0), Y(1))
      else if (t === 'C') sh.bezierCurveTo(X(0), Y(1), X(2), Y(3), X(4), Y(5))
    }
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.01, bevelEnabled: true, bevelSize: 0.0045, bevelThickness: 0.012, bevelSegments: 8, curveSegments: 40 }), oro)
    m.position.z = -0.008; m.castShadow = m.receiveShadow = true; g.add(m)
  }
  return g
}

// ---- clock ring on the disc face (Puntualidad) ------------------------------------------
export function reloj() {
  const N = 300
  const aro = (color: string, x: number) => {
    const geom = new THREE.RingGeometry(0.2005, 0.2165, N, 1, Math.PI / 2, -Math.PI * 2).rotateY(Math.PI / 2)
    const m = new THREE.Mesh(geom, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false })); m.position.x = x
    return m
  }
  const g = new THREE.Group(); const fondo = aro('#39425c', 0.0006), queda = aro('#f0dca6', 0.0012)
  g.add(fondo, queda)
  const aguja = new THREE.Group()
  const cuerpo = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.15, 0.009), new THREE.MeshBasicMaterial({ color: '#f0dca6', toneMapped: false }))
  cuerpo.position.y = 0.137; aguja.add(cuerpo); aguja.position.x = 0.004; g.add(aguja)
  /** share of the turno already gone, 0..1 */
  const poner = (f: number) => {
    const i = Math.round(f * N)
    queda.geometry.setDrawRange(i * 6, (N - i) * 6)
    aguja.rotation.x = f * Math.PI * 2
  }
  poner(0)
  return { g, poner }
}

// ---- disc rack (Orden y limpieza) -------------------------------------------------------
export const RANURAS = [0.205, 0.075, -0.055, -0.175]
export const ALTO_RACK = 0.232
export function rack() {
  const g = new THREE.Group()
  const negro = new THREE.MeshStandardMaterial({ color: '#17181b', roughness: 0.42, metalness: 0.55 })
  const ama = new THREE.MeshStandardMaterial({ color: '#edb100', roughness: 0.45, metalness: 0.1 })
  const caja = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; g.add(b); return b
  }
  for (const z of [-0.12, 0.12]) caja(0.62, 0.042, 0.042, 0.01, 0.021, z, negro)
  for (const x of [0.272, 0.14, 0.01, -0.115, -0.235]) {
    for (const z of [-0.12, 0.12]) {
      const p = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.2, 6, 20), x > 0.25 || x < -0.2 ? ama : negro)
      p.position.set(x, 0.142, z); p.castShadow = p.receiveShadow = true; g.add(p)
    }
  }
  for (const x of [0.301, -0.281]) caja(0.042, 0.042, 0.34, x, 0.021, 0, negro)
  // yellow plate with the wordmark, like the benches at Force
  const el = document.createElement('canvas'); el.width = 1024; el.height = 256
  const c = el.getContext('2d')!; c.fillStyle = '#edb100'; c.fillRect(0, 0, 1024, 256); c.fillStyle = '#121212'
  const k = 2.35; let x = 0; const total = [...'FORCE'].reduce((a, l) => a + LETRAS[l][1] + 9, -9)
  c.translate(512 - (total * k) / 2, 48); c.scale(k, k)
  for (const l of 'FORCE') { c.save(); c.translate(x, 0); c.fill(trazo(LETRAS[l][0]), 'evenodd'); c.restore(); x += LETRAS[l][1] + 9 }
  const tx = new THREE.CanvasTexture(el); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8
  const pl = caja(0.4, 0.1, 0.008, 0.01, 0.1, 0.146, ama)
  pl.material = [ama, ama, ama, ama, new THREE.MeshStandardMaterial({ map: tx, roughness: 0.5 }), ama] as unknown as THREE.Material
  return g
}
