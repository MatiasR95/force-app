// One WebGL renderer for the whole page. Each stage on the page is a plain 2D canvas that
// scrolls with the text; the shot is rendered off screen and copied in. That keeps the
// metal glued to the page while scrolling (a fixed WebGL layer lags a frame on iOS) and
// costs one GPU context instead of nine.
import * as THREE from 'three'
import { ASIENTO, ALTO_RACK, Discos, FIN_PILA, PESAS, R, RANURAS, barra, emblema, rack, reloj, traba } from './piezas'

export type Escena = 'tapa' | 'carta' | 'horarios' | 'puntualidad' | 'feriados' | 'cuota' | 'orden' | 'plan' | 'metodo' | 'final'
export interface Estado {
  /** 0 = stage entering from below, 0.5 = centred, 1 = gone above */
  p: number
  /** scene specific, 0..1: intro (tapa), late share (puntualidad), lock (final) */
  k: number
  /** pointer tilt, -1..1 */
  tx: number; ty: number
  /** breathing room around the shot, 1 = tight (phones) */
  aire?: number
  /** tidy-up progress per disc (orden) */
  guardados?: number[]
}

const clamp = (v: number) => Math.min(1, Math.max(0, v))
const paso = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const sale = (t: number) => 1 - (1 - t) ** 3

interface Toma { dir: [number, number, number]; mira: [number, number, number]; w: number; h: number; fov?: number }

export class Taller {
  readonly gl: THREE.WebGLRenderer
  private escena = new THREE.Scene()
  private cam = new THREE.PerspectiveCamera(26, 1, 0.05, 20)
  private barra = barra()
  private discos: THREE.Group[]
  private izq: THREE.Group[]
  private traba = traba()
  private reloj = reloj()
  private emblema = emblema()
  private rack = rack()
  private sueltos: THREE.Group[]
  private piso: THREE.Mesh
  private pieza = new THREE.Group()
  private sol: THREE.DirectionalLight
  private W = 0
  private H = 0

  constructor(alta: boolean) {
    this.gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.gl.setPixelRatio(1)
    this.gl.toneMapping = THREE.NeutralToneMapping
    this.gl.toneMappingExposure = 1.08
    this.gl.shadowMap.enabled = true
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap
    this.gl.setClearColor(0, 0)

    const s = this.escena
    s.environment = this.estudio()
    s.environmentIntensity = 1
    this.sol = new THREE.DirectionalLight('#fff3dc', 2.6)
    this.sol.position.set(1.6, 2.2, 1.9); this.sol.castShadow = true
    this.sol.shadow.mapSize.set(alta ? 2048 : 1024, alta ? 2048 : 1024)
    const c = this.sol.shadow.camera; c.left = c.bottom = -0.75; c.right = c.top = 0.75; c.near = 0.5; c.far = 6
    this.sol.shadow.bias = -0.0004; this.sol.shadow.normalBias = 0.004; this.sol.shadow.radius = 5
    const contra = new THREE.DirectionalLight('#cfdcff', 0.9); contra.position.set(-1.8, 0.9, -1.2)
    s.add(this.sol, this.sol.target, contra)

    const fab = new Discos(alta ? 2048 : 1024)
    this.discos = PESAS.map((p) => fab.hacer(p))
    this.izq = PESAS.map((p) => fab.hacer(p))
    this.sueltos = [PESAS[0], PESAS[2], PESAS[4], PESAS[6]].map((p) => fab.hacer(p))
    this.piso = new THREE.Mesh(new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.42 }))
    this.piso.receiveShadow = true
    this.pieza.add(this.barra, ...this.discos, ...this.izq, this.traba.g)
    this.discos[1].add(this.reloj.g)
    this.reloj.g.position.x = PESAS[1].t / 2 - 0.0005
    s.add(this.pieza, this.emblema, this.rack, ...this.sueltos, this.piso)
  }

  /** A small photo studio: two soft boxes, a warm floor bounce and dark walls. */
  private estudio() {
    const e = new THREE.Scene(); e.background = new THREE.Color('#0d0d10')
    const luz = (w: number, h: number, x: number, y: number, z: number, col: string, f: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(f), side: THREE.DoubleSide }))
      m.position.set(x, y, z); m.lookAt(0, 0, 0); e.add(m)
    }
    luz(3.2, 1.1, 2.5, 4, 3, '#fff6e6', 9)
    luz(0.7, 5, 5, 1, -2.6, '#ffffff', 7)
    luz(0.5, 5, -3.6, 1.2, 4, '#dfe8ff', 5)
    luz(6, 0.5, 0, 5, -3, '#ffffff', 5)
    luz(8, 8, 0, -4, 0, '#4a3b22', 1)
    luz(5, 3, 5.4, 0.4, 2.6, '#a39a86', 1.5)
    luz(2.6, 4, -0.6, 1.6, 5, '#efe2c4', 2.1)
    luz(1.2, 4, 2.6, -0.4, 5, '#ffffff', 1.4)
    const pm = new THREE.PMREMGenerator(this.gl); const t = pm.fromScene(e, 0.03).texture; pm.dispose()
    return t
  }

  private encuadrar(t: Toma, w: number, h: number, e: Estado) {
    const cam = this.cam; cam.fov = t.fov ?? 26; cam.aspect = w / h
    const tan = Math.tan((cam.fov * Math.PI) / 360)
    const dist = (e.aire ?? 1) * Math.max(t.h / 2 / tan, t.w / 2 / (tan * cam.aspect))
    const d = new THREE.Vector3(...t.dir).normalize()
    d.applyAxisAngle(new THREE.Vector3(0, 1, 0), -e.tx * 0.13); d.y += e.ty * 0.09
    cam.position.set(...t.mira).addScaledVector(d, dist); cam.lookAt(...t.mira); cam.updateProjectionMatrix()
  }

  /** Seats the first `n` discs; the last one slides on along the sleeve by `carga`. */
  private cargar(n: number, carga: number, giro = 0) {
    this.discos.forEach((d, i) => {
      d.visible = i < n
      const ultimo = i === n - 1
      const f = ultimo ? sale(carga) : 1
      d.position.set(ASIENTO[i] + (1 - f) * 0.7, 0, 0)
      d.rotation.set((ultimo ? (1 - f) * 2.4 : 0) + giro + [0, 0, 0.5, -0.35, 0.8, -0.6, 0][i] * (ultimo ? 0 : 1), 0, 0)
    })
    this.izq.forEach((d) => (d.visible = false))
  }

  /** Sizes the shared buffer once, so it is not reallocated in the middle of a scroll. */
  reservar(w: number, h: number) {
    if (w <= this.W && h <= this.H) return
    this.W = Math.max(w, this.W); this.H = Math.max(h, this.H); this.gl.setSize(this.W, this.H, false)
  }

  pintar(id: Escena, ctx: CanvasRenderingContext2D, w: number, h: number, e: Estado) {
    if (w < 2 || h < 2) return
    const { p } = e
    this.pieza.visible = id !== 'carta' && id !== 'orden'
    this.emblema.visible = id === 'carta'
    this.rack.visible = id === 'orden'
    this.sueltos.forEach((d) => (d.visible = id === 'orden'))
    this.piso.visible = id === 'orden' || id === 'metodo'
    this.traba.g.visible = id === 'tapa' || id === 'final' || id === 'metodo'
    this.reloj.g.visible = id === 'puntualidad'
    this.pieza.position.set(0, 0, 0); this.pieza.rotation.set(0, 0, 0)
    this.traba.g.position.set(FIN_PILA + 0.002, 0, 0); this.traba.g.rotation.x = 0; this.traba.cerrar(1)
    this.sol.target.position.set(0.12, 0, 0)
    this.escena.environmentIntensity = id === 'carta' ? 1.7 : 1
    this.sol.position.set(1.6, 2.2, 1.9)
    this.sol.shadow.camera.right = this.sol.shadow.camera.top = 0.75
    this.sol.shadow.camera.left = this.sol.shadow.camera.bottom = -0.75

    const carga = paso(0.2, 0.48, p)
    let toma: Toma
    switch (id) {
      case 'tapa': {
        // loaded bar; the intro slides every disc on, scrolling away pulls the stack apart
        this.cargar(7, 1)
        this.discos.forEach((d, i) => {
          const f = sale(clamp(e.k * 2.1 - i * 0.16))
          d.position.x = ASIENTO[i] + (1 - f) * 1.3 + p * i * 0.085
          d.rotation.x = [0.3, -0.5, 0.5, -0.35, 0.8, -0.6, -0.12][i] + (1 - f) * 2 - p * (0.5 + i * 0.12)
        })
        const f = sale(clamp(e.k * 2.1 - 1.1))
        this.traba.g.position.x = FIN_PILA + 0.002 + (1 - f) * 1.3 + p * 0.62
        toma = { dir: [1, 0.16, mix(0.92, 1.5, p)], mira: [mix(0.2, 0.42, p), 0, 0], w: 0.62, h: 0.56 }
        break
      }
      case 'carta': {
        this.emblema.rotation.set(-0.2 + (p - 0.5) * 0.4 - e.ty * 0.2, mix(-1.2, 0.45, p) + e.tx * 0.35, 0)
        this.sol.target.position.set(0, 0, 0)
        toma = { dir: [0, 0.02, 1], mira: [0, 0, 0], w: 0.72, h: 0.4 }
        break
      }
      case 'horarios':
        this.cargar(1, carga)
        toma = { dir: [1, 0.14, mix(1.05, 0.5, p)], mira: [mix(0.14, 0.06, carga), 0, 0], w: 0.52, h: 0.54 }
        break
      case 'puntualidad':
        this.cargar(2, carga)
        this.reloj.poner(e.k)
        toma = { dir: [1, 0.05, mix(0.34, 0.1, p)], mira: [0.1, 0, 0], w: 0.53, h: 0.56 }
        break
      case 'feriados':
        this.cargar(3, carga, (p - 0.5) * 0.4)
        toma = { dir: [mix(0.42, 0.2, p), 0.16, 1], mira: [0.12, 0, 0], w: 0.6, h: 0.54 }
        break
      case 'cuota':
        this.cargar(4, carga)
        toma = { dir: [0.95, mix(-0.5, -0.2, p), 0.8], mira: [0.12, 0, 0], w: 0.58, h: 0.55 }
        break
      case 'plan':
        this.cargar(6, carga)
        toma = { dir: [mix(1.1, 0.5, p), mix(0.75, 0.3, p), 1], mira: [0.16, 0, 0], w: 0.6, h: 0.54 }
        break
      case 'metodo': {
        // the whole bar, both sides: it leaves the floor as the page moves on
        this.cargar(7, 1)
        const cae = paso(0.14, 0.38, p)
        const ult = this.discos[6]; ult.position.x += (1 - sale(cae)) * 0.8; ult.rotation.x = (1 - cae) * 2
        this.traba.g.position.x += (1 - sale(paso(0.22, 0.42, p))) * 0.8
        this.izq.forEach((d, i) => { d.visible = true; d.position.set(-1.31 - ASIENTO[i], 0, 0); d.rotation.set(i * 0.7, Math.PI, 0) })
        const sube = paso(0.44, 0.66, p)
        this.pieza.position.y = R + sube * 0.16
        this.piso.position.y = 0
        this.sol.target.position.set(-0.3, 0, 0); this.sol.position.set(1.2, 3, 1.6)
        this.sol.shadow.camera.right = this.sol.shadow.camera.top = 1.5; this.sol.shadow.camera.left = this.sol.shadow.camera.bottom = -1.5
        toma = { dir: [1, 0.2, 0.86], mira: [-0.2, 0.28, 0], w: 1.5, h: 0.84, fov: 38 }
        break
      }
      case 'orden': {
        this.piso.position.y = 0
        const g = e.guardados ?? [0, 0, 0, 0]
        const de: Array<[THREE.Vector3, THREE.Euler]> = [
          [new THREE.Vector3(0.0, 0.034, 0.66), new THREE.Euler(0, 0.4, Math.PI / 2)],
          [new THREE.Vector3(0.2, 0.09, 0.5), new THREE.Euler(0.16, 0.9, Math.PI / 2 - 0.16)],
          [new THREE.Vector3(0.52, 0.022, 0.22), new THREE.Euler(0, 2.2, Math.PI / 2)],
          [new THREE.Vector3(-0.36, 0.014, 0.42), new THREE.Euler(0, 1.1, Math.PI / 2)],
        ]
        this.sueltos.forEach((d, i) => {
          const f = g[i], s = f * f * (3 - 2 * f)
          const fin = new THREE.Vector3(RANURAS[i], ALTO_RACK, 0)
          d.position.lerpVectors(de[i][0], fin, s)
          d.position.y += Math.sin(Math.PI * s) * 0.3
          d.quaternion.setFromEuler(de[i][1]).slerp(new THREE.Quaternion(), clamp(s * 1.25))
        })
        this.sol.target.position.set(0, 0, 0.2); this.sol.position.set(1.4, 2.6, 1.5)
        this.sol.shadow.camera.right = this.sol.shadow.camera.top = 1; this.sol.shadow.camera.left = this.sol.shadow.camera.bottom = -1
        toma = { dir: [mix(0.72, 0.5, p), mix(0.95, 0.72, p), 1], mira: [0.05, 0.12, 0.24], w: 1.14, h: 0.9, fov: 30 }
        break
      }
      case 'final': {
        this.cargar(7, 1)
        const ent = paso(0.14, 0.42, p)
        this.traba.g.position.x = FIN_PILA + 0.002 + (1 - sale(ent)) * 0.6
        this.traba.g.rotation.x = (1 - ent) * -1.6
        this.traba.cerrar(e.k)
        const z = paso(0, 1, e.k)
        toma = { dir: [1, 0.2, mix(0.62, 0.42, z)], mira: [mix(0.4, 0.3, z), mix(0.012, 0, z), 0], w: mix(0.3, 0.54, z), h: mix(0.3, 0.54, z) }
        break
      }
    }
    // wide screens: step back and look ahead while the disc comes in, so it never leaves the frame
    if ((e.aire ?? 1) > 1.1 && id !== 'orden' && id !== 'metodo' && id !== 'final') {
      const falta = clamp(1 - sale(carga))
      toma.mira[0] += falta * 0.36; toma.w *= 1 + falta * 0.5; toma.h *= 1 + falta * 0.5
    }
    // the shadow frustum only follows when it is asked to
    this.sol.shadow.camera.updateProjectionMatrix()
    this.encuadrar(toma, w, h, e)

    this.reservar(w, h)
    this.gl.setViewport(0, 0, w, h); this.gl.setScissor(0, 0, w, h); this.gl.setScissorTest(true)
    this.gl.clear(); this.gl.render(this.escena, this.cam)
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(this.gl.domElement, 0, this.H - h, w, h, 0, 0, w, h)
  }

  /** Which loose disc is under a tap (x, y in -1..1), or -1. Uses the last 'orden' shot. */
  tocar(x: number, y: number, guardados: number[]) {
    const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(x, y), this.cam)
    const libres = this.sueltos.filter((_, i) => !guardados[i])
    const hit = rc.intersectObjects(libres, true)[0]
    return hit ? this.sueltos.findIndex((g) => g === hit.object.parent) : -1
  }
}
