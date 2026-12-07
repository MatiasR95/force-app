import type { MovementPattern } from './types'
import { deburr } from './normalize'

// Exercise demos as a jointed figure, not sliding pieces.
//
// The old icons moved one rigid chunk of the drawing with a CSS translate, so
// limbs came off their joints mid-rep (the "broken knee / broken elbow" look).
// Here every frame is solved from a skeleton with FIXED bone lengths: planted
// feet and gripping hands are end-effectors, knees and elbows come out of a
// two-bone IK solve, so a joint can only bend, never stretch, detach or snap
// backwards. Each exercise is a few key poses (start ⇄ working position) eased
// between; the bar path is whatever the hands do, so it stays honest too.
//
// Side view faces RIGHT. Every side pose is a rotation of a person standing and
// facing right (supine = head left, prone = head right), never a mirror, so the
// knee-bend sign below is anatomical for every position.
//
// Pure TS (no React): tests sample every motion and assert no joint is ever
// asked to reach further than its bones allow.

export type Impl = 'barbell' | 'dumbbell' | 'kettlebell' | 'cable' | 'band' | 'bodyweight'
export type V = [number, number]
export type StyleKey = 'body' | 'far' | 'gear' | 'gearSoft' | 'load' | 'loadFill' | 'loadFar' | 'plate' | 'band' | 'cable' | 'floor'
  // Christmas dress-up (festive frames only): Santa hat + baubles on the plates
  | 'hat' | 'hatTrim' | 'pom' | 'bauble' | 'baubleHi' | 'cap'
export interface Prim { d: string; s: StyleKey }
export type Family = 'squat' | 'bench' | 'deadlift' | 'overhead' | 'row' | 'pulldown' | 'hipthrust' | 'lunge' | 'curl' | 'core' | 'general'

// ---------------------------------------------------------------- geometry
const RAD = Math.PI / 180
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1]]
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1]]
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k]
const dist = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1])
const unit = (a: V): V => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l] }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const lerpV = (a: V, b: V, t: number): V => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
/** screen-angle direction: 0 = right, 90 = down */
const dirDeg = (deg: number): V => [Math.cos(deg * RAD), Math.sin(deg * RAD)]
/** rotate clockwise on screen */
const rot = (v: V, deg: number): V => { const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c] }
/** torso direction from the hip: 0 = upright, +90 = pitched forward (prone), -90 = lying back (supine) */
const leanV = (deg: number): V => [Math.sin(deg * RAD), -Math.cos(deg * RAD)]
/** arm/limb swing from the shoulder: 0 = hanging, 90 = straight forward, 180 = overhead */
const swingV = (deg: number): V => [Math.sin(deg * RAD), Math.cos(deg * RAD)]
/** posterior normal of a torso direction (the back side) */
const back = (d: V): V => [d[1], -d[0]]
/** smooth 0→1→0 bump over one cycle */
const bump = (ph: number) => 0.5 - 0.5 * Math.cos(2 * Math.PI * ph)
/** 0→1→0 inside one half of the cycle, 0 in the other (for alternating limbs) */
const half = (ph: number, second: boolean) => {
  const q = second ? ph - 0.5 : ph
  return q >= 0 && q < 0.5 ? Math.sin(Math.PI * 2 * q) : 0
}

// ---------------------------------------------------------------- the body
export const BONE = { torso: 21, upper: 13, fore: 13, thigh: 17.5, shin: 17, head: 5.3, neck: 2.2, foot: 5.5 }
const ARM = BONE.upper + BONE.fore
const LEG = BONE.thigh + BONE.shin
const GY = 90 // floor line
const AY = 87.4 // ankle height for a planted foot
const HEAD_OFF = BONE.neck + BONE.head
// Knee sign for a hip→ankle solve; an ankle→hip solve uses the opposite sign.
const KNEE = -1

let misses: number[] | null = null
/** test hook: collect IK reach violations (how far past the bones a target was) */
export function trackMisses(on: boolean): number[] | null { const m = misses; misses = on ? [] : null; return m }

/** Two-bone IK. Returns [middle joint, end point]; the end is clamped to reach. */
function ik(a: V, t: V, l1: number, l2: number, bend: number): [V, V] {
  const dx = t[0] - a[0], dy = t[1] - a[1]
  const d = Math.hypot(dx, dy)
  const max = l1 + l2 - 0.02, min = Math.abs(l1 - l2) + 0.02
  if (misses && (d > max + 0.9 || d < min - 0.9)) misses.push(d > max ? d - max : min - d)
  const dc = clamp(d, min, max)
  const base = Math.atan2(dy, dx)
  const A = Math.acos(clamp((l1 * l1 + dc * dc - l2 * l2) / (2 * l1 * dc), -1, 1))
  return [
    [a[0] + l1 * Math.cos(base + bend * A), a[1] + l1 * Math.sin(base + bend * A)],
    [a[0] + dc * Math.cos(base), a[1] + dc * Math.sin(base)],
  ]
}
/** IK choosing the bend whose middle joint lands nearer `pole` */
function ikPole(a: V, t: V, l1: number, l2: number, pole: V): [V, V] {
  const p = ik(a, t, l1, l2, 1)
  const q = ik(a, t, l1, l2, -1)
  return dist(p[0], pole) <= dist(q[0], pole) ? p : q
}

// ---------------------------------------------------------------- drawing
const fmt = (n: number) => String(Math.round(n * 10) / 10)
const pt = (p: V) => `${fmt(p[0])},${fmt(p[1])}`

export class Pen {
  out: Prim[] = []
  // what was drawn where, so a festive pass can dress the figure afterwards
  bodyPts: V[] = []
  heads: V[] = []
  plates: { c: V; r: number }[] = []
  path(s: StyleKey, d: string) { this.out.push({ s, d }) }
  line(s: StyleKey, ...p: V[]) { if (s === 'body') this.bodyPts.push(...p); this.path(s, 'M' + p.map(pt).join('L')) }
  quad(s: StyleKey, a: V, c: V, b: V) { if (s === 'body') this.bodyPts.push(a, b); this.path(s, `M${pt(a)}Q${pt(c)} ${pt(b)}`) }
  circle(s: StyleKey, c: V, r: number) {
    if (s === 'body' && Math.abs(r - BONE.head) < 0.01) this.heads.push(c)
    if (s === 'load' && r >= 4.5) this.plates.push({ c, r })
    const R = fmt(r), D = fmt(2 * r)
    this.path(s, `M${fmt(c[0] - r)},${fmt(c[1])}a${R},${R} 0 1,0 ${D},0a${R},${R} 0 1,0 -${D},0`)
  }
  rect(s: StyleKey, x: number, y: number, w: number, h: number) {
    this.line(s, [x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y])
  }
}

// equipment -----------------------------------------------------------------
const floor = (pen: Pen) => pen.line('floor', [8, GY], [92, GY])
function bench(pen: Pen, x1: number, x2: number, top: number) {
  pen.line('gear', [x1, top], [x2, top])
  pen.line('gearSoft', [x1 + 4, top], [x1 + 4, GY], [x1 + 1, GY])
  pen.line('gearSoft', [x2 - 4, top], [x2 - 4, GY], [x2 - 1, GY])
}
const box = (pen: Pen, x1: number, x2: number, top: number) => pen.rect('gear', x1, top, x2 - x1, GY - top)

// loads ---------------------------------------------------------------------
/** barbell seen end-on (side view): the plate */
function plateSide(pen: Pen, c: V, r = 6.4) { pen.circle('load', c, r); pen.circle('loadFill', c, 1.5) }
/** kettlebell: handle in the hand, bell hanging along `down` */
function kettlebell(pen: Pen, hand: V, down: V = [0, 1], far = false) {
  const d = unit(down), p = back(d)
  pen.quad(far ? 'far' : 'load', add(hand, add(mul(p, 2.6), mul(d, 1.8))), add(hand, mul(d, -1.6)), add(hand, add(mul(p, -2.6), mul(d, 1.8))))
  pen.circle(far ? 'loadFar' : 'loadFill', add(hand, mul(d, 5.6)), 4.2)
}
/** dumbbell seen end-on */
const dbEnd = (pen: Pen, c: V, far = false) => pen.circle(far ? 'loadFar' : 'loadFill', c, 3.3)
/** dumbbell seen along its handle (front view) */
function dbAcross(pen: Pen, c: V) {
  pen.line('load', [c[0] - 3.5, c[1]], [c[0] + 3.5, c[1]])
  pen.line('plate', [c[0] - 4.4, c[1] - 3.4], [c[0] - 4.4, c[1] + 3.4])
  pen.line('plate', [c[0] + 4.4, c[1] - 3.4], [c[0] + 4.4, c[1] + 3.4])
}
/** barbell across both hands (front view) */
function barAcross(pen: Pen, l: V, r: V, plates = true) {
  const u = unit(sub(r, l))
  const a = sub(l, mul(u, 11)), b = add(r, mul(u, 11))
  pen.line('load', a, b)
  if (plates) {
    const n: V = [-u[1], u[0]]
    for (const e of [add(a, mul(u, 2.5)), sub(b, mul(u, 2.5))]) pen.line('plate', add(e, mul(n, 7)), sub(e, mul(n, 7)))
  }
}
/** whatever the hand holds, side view */
function holdSide(pen: Pen, impl: Impl, hand: V, o: { down?: V; anchor?: V; far?: boolean; plate?: number } = {}) {
  switch (impl) {
    case 'barbell': return plateSide(pen, hand, o.plate)
    case 'dumbbell': return dbEnd(pen, hand, o.far)
    case 'kettlebell': return kettlebell(pen, hand, o.down, o.far)
    case 'band': if (o.anchor) pen.line('band', hand, o.anchor); return
    case 'cable': if (o.anchor) { pen.line('cable', hand, o.anchor); pen.circle('gear', o.anchor, 2.2) } pen.circle('loadFill', hand, 1.6); return
    default: return
  }
}

// ---------------------------------------------------------------- side figure
interface LegIn { ankle: V; foot?: number; far?: boolean; up?: boolean }
interface ArmIn { hand: V; pole?: V; elbow?: V; far?: boolean; fromHand?: boolean }
interface Solved { hip: V; sh: V; dir: V; post: V; front: V; head: V }
interface SideIn {
  hip: V; sh: V; bow?: number; tilt?: number
  legs?: LegIn[]
  arms?: (b: Solved) => ArmIn[]
}
interface SideOut extends Solved { hands: V[]; elbows: V[]; knees: V[]; ankles: V[] }

/**
 * Solve and draw a side-view figure. A leg with `up` is planted: it is solved
 * from the ankle and the whole torso hangs off wherever its hip lands, so feet
 * never float or slide. Draw order: far limbs, torso, near limbs.
 */
function side(pen: Pen, o: SideIn): SideOut {
  let hip = o.hip, sh = o.sh
  const legs = o.legs ?? []
  const legSol: { k: V; a: V; spec: LegIn }[] = []
  legs.forEach((L, i) => {
    if (L.up && i === 0) {
      const [k, h] = ik(L.ankle, hip, BONE.shin, BONE.thigh, -KNEE)
      const shift = sub(h, hip)
      hip = h; sh = add(sh, shift)
      legSol.push({ k, a: L.ankle, spec: L })
    } else {
      const [k, a] = ik(hip, L.ankle, BONE.thigh, BONE.shin, KNEE)
      legSol.push({ k, a, spec: L })
    }
  })
  const dir = unit(sub(sh, hip))
  const post = back(dir)
  const head = add(sh, mul(rot(dir, o.tilt ?? 0), HEAD_OFF))
  const b: Solved = { hip, sh, dir, post, front: mul(post, -1), head }
  const armSpec = o.arms ? o.arms(b) : []
  const armSol = armSpec.map(A => {
    if (A.elbow) return { e: A.elbow, h: A.hand, spec: A }
    if (A.fromHand) {
      const [e] = A.pole ? ikPole(A.hand, sh, BONE.fore, BONE.upper, A.pole) : ik(A.hand, sh, BONE.fore, BONE.upper, -1)
      return { e, h: A.hand, spec: A }
    }
    const [e, h] = A.pole ? ikPole(sh, A.hand, BONE.upper, BONE.fore, A.pole) : ik(sh, A.hand, BONE.upper, BONE.fore, 1)
    return { e, h, spec: A }
  })
  const drawLeg = (l: typeof legSol[number]) => {
    const toe = add(l.a, mul(dirDeg(l.spec.foot ?? 14), BONE.foot))
    pen.line(l.spec.far ? 'far' : 'body', hip, l.k, l.a, toe)
  }
  const drawArm = (a: typeof armSol[number]) => pen.line(a.spec.far ? 'far' : 'body', sh, a.e, a.h)
  armSol.filter(a => a.spec.far).forEach(drawArm)
  legSol.filter(l => l.spec.far).forEach(drawLeg)
  const bow = o.bow ?? 0
  if (bow) pen.quad('body', hip, add(lerpV(hip, sh, 0.5), mul(post, bow)), sh)
  else pen.line('body', hip, sh)
  pen.circle('body', head, BONE.head)
  legSol.filter(l => !l.spec.far).forEach(drawLeg)
  armSol.filter(a => !a.spec.far).forEach(drawArm)
  return { ...b, hands: armSol.map(a => a.h), elbows: armSol.map(a => a.e), knees: legSol.map(l => l.k), ankles: legSol.map(l => l.a) }
}

/** a straight two-segment limb drawn by hand (rigid plank bodies, leg FK) */
const limb = (pen: Pen, s: StyleKey, a: V, b: V, l1: number, toe?: number) => {
  const u = unit(sub(b, a)), m = add(a, mul(u, l1))
  if (toe === undefined) pen.line(s, a, m, b)
  else pen.line(s, a, m, b, add(b, mul(dirDeg(toe), BONE.foot)))
}

// ---------------------------------------------------------------- front figure
interface FrontArm { hand?: V; pole?: V; fk?: [number, number]; far?: boolean }
interface FrontLeg { ankle?: V; lift?: number }
interface FrontIn { pelvis: V; chest: V; shW?: number; hipW?: number; head?: V; legs: [FrontLeg, FrontLeg]; arms?: [FrontArm, FrontArm] }
interface FrontOut { sh: [V, V]; hips: [V, V]; hands: V[]; elbows: V[]; knees: V[]; ankles: V[]; head: V }

/** Front view (facing the viewer). Index 0 = screen-left limb, 1 = screen-right. */
function front(pen: Pen, o: FrontIn): FrontOut {
  const shW = o.shW ?? 8, hipW = o.hipW ?? 4.5
  const sh: [V, V] = [add(o.chest, [-shW, 0]), add(o.chest, [shW, 0])]
  const hips: [V, V] = [add(o.pelvis, [-hipW, 0]), add(o.pelvis, [hipW, 0])]
  const head = o.head ?? add(o.chest, [0, -HEAD_OFF - 0.6])
  const knees: V[] = [], ankles: V[] = [], hands: V[] = [], elbows: V[] = []
  o.legs.forEach((L, i) => {
    const s = i ? 1 : -1, h = hips[i]
    let k: V, a: V
    if (L.lift !== undefined) {
      // knee raised toward the viewer: the thigh foreshortens, the shin hangs
      k = add(h, [s * 0.6, BONE.thigh * Math.cos(L.lift * RAD)])
      a = add(k, [s * 0.3, BONE.shin])
    } else {
      [k, a] = ikPole(h, L.ankle!, BONE.thigh, BONE.shin, add(h, [s * 16, 12]))
    }
    knees.push(k); ankles.push(a)
    pen.line('body', h, k, a, add(a, [s * 3.6, 1.6]))
  })
  pen.line('body', hips[0], sh[0], sh[1], hips[1], hips[0])
  pen.circle('body', head, BONE.head)
  ;(o.arms ?? []).forEach((A, i) => {
    const s = i ? 1 : -1, S = sh[i]
    let e: V, h: V
    if (A.fk) {
      const [u, w] = A.fk
      e = add(S, [s * BONE.upper * Math.sin(u * RAD), BONE.upper * Math.cos(u * RAD)])
      h = add(e, [s * BONE.fore * Math.sin(w * RAD), BONE.fore * Math.cos(w * RAD)])
    } else {
      [e, h] = ikPole(S, A.hand!, BONE.upper, BONE.fore, A.pole ?? add(S, [s * 14, 9]))
    }
    elbows.push(e); hands.push(h)
    pen.line(A.far ? 'far' : 'body', S, e, h)
  })
  return { sh, hips, hands, elbows, knees, ankles, head }
}

// ---------------------------------------------------------------- motions
export type P = Record<string, number>
type Key = [number, P]
export interface Ctx {
  impl: Impl
  uniArm: boolean
  uniLeg: boolean
  alt: boolean
  flags: Record<string, boolean>
}
interface Motion {
  family: Family
  period?: number
  ground?: boolean
  keys?: (c: Ctx) => Key[]
  draw: (p: P, pen: Pen, c: Ctx, ph: number) => void
}

/** one rep: start pose → working pose → start, with short holds at each end */
function rep(A: P, B: P, o: { at?: number; hold?: number } = {}): Key[] {
  const at = o.at ?? 0.48, hold = o.hold ?? 0.1
  return [[0, A], [0.06, A], [at, B], [at + hold, B], [0.96, A], [1, A]]
}

function sample(keys: Key[], t: number): P {
  let i = 0
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++
  const [t0, a] = keys[i], [t1, b] = keys[i + 1]
  const u = t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 0
  const e = u * u * (3 - 2 * u)
  const out: P = {}
  for (const k in a) out[k] = lerp(a[k], b[k] ?? a[k], e)
  return out
}

const A0: V = [48, AY]

/** Straight arms hanging from the shoulder to a bar kept at x = `bx`: the bar
 *  height follows the arms, never lower than `floorY` (the plate on the floor). */
function hang(sh: V, bx: number, floorY: number): V {
  const R = ARM - 0.1, dx = bx - sh[0]
  return [bx, Math.min(floorY, sh[1] + Math.sqrt(Math.max(0, R * R - dx * dx)))]
}

/** hand placement for a squat/lunge by implement (back rack, front rack, goblet, arms out) */
function rackArms(c: Ctx, b: Solved): ArmIn[] {
  const { sh, dir, post, front: fr } = b
  if (c.impl === 'barbell' && !c.flags.front) return [{ hand: add(sh, add(mul(post, 3.6), mul(dir, -2.6))), pole: add(sh, add(mul(post, 8), mul(dir, -12))) }]
  if (c.impl === 'barbell') return [{ hand: add(sh, add(mul(fr, 3.4), mul(dir, 1.6))), pole: add(sh, add(mul(fr, 14), mul(dir, -3))) }]
  if (c.impl === 'bodyweight' || c.impl === 'cable') return [{ hand: add(sh, [24.5, 2.5]), pole: add(sh, [9, 14]) }]
  return [{ hand: add(sh, add(mul(fr, 5.5), mul(dir, -8))), pole: add(sh, add(mul(dir, -14), mul(fr, 2))) }]
}
function rackLoad(pen: Pen, c: Ctx, o: SideOut) {
  const h = o.hands[0]
  if (c.impl === 'barbell') plateSide(pen, h)
  else if (c.impl === 'kettlebell') kettlebell(pen, h)
  else if (c.impl === 'dumbbell') dbEnd(pen, add(h, [0, 1]))
  else if (c.impl === 'band') pen.line('band', h, [o.ankles[0][0] + 3, GY - 1])
}
/** weights hanging at the sides (lunges, step-ups, carries in side view) */
function hangArms(c: Ctx, b: Solved): ArmIn[] {
  if (c.impl === 'barbell') return rackArms(c, b)
  if (c.impl === 'bodyweight') return [{ hand: add(b.hip, [3, -2]), pole: add(b.sh, [-9, 9]) }]
  return [{ hand: add(b.sh, [0.8, 25.4]), pole: add(b.sh, [-6, 13]) }]
}
function hangLoad(pen: Pen, c: Ctx, o: SideOut) {
  if (c.impl === 'barbell') return plateSide(pen, o.hands[0])
  if (c.impl === 'dumbbell' || c.impl === 'kettlebell') holdSide(pen, c.impl, o.hands[0])
}

const M: Record<string, Motion> = {}

// ---- LEGS ------------------------------------------------------------------

M.squat = {
  family: 'squat',
  keys: c => c.flags.wall
    ? rep({ hx: 47.5, hy: 54, ln: 1 }, { hx: 43.5, hy: 72.5, ln: 3 })
    : c.flags.front || c.impl === 'kettlebell' || c.impl === 'dumbbell'
      ? rep({ hx: 47, hy: 53.8, ln: 5 }, { hx: 40, hy: 73.5, ln: 24 })
      : rep({ hx: 47, hy: 53.8, ln: 7 }, { hx: 38.5, hy: 72.5, ln: 40 }),
  draw(p, pen, c) {
    const ankle: V = c.flags.wall ? [54, AY] : A0
    if (c.flags.box) box(pen, 27, 41, 77.5)
    if (c.flags.wall) pen.line('gear', [30, 20], [30, GY])
    const hip: V = [p.hx, p.hy]
    const o = side(pen, { hip, sh: add(hip, mul(leanV(p.ln), BONE.torso)), legs: [{ ankle, up: true }], arms: b => rackArms(c, b) })
    if (c.flags.wall) pen.circle('gear', [36.6, lerp(o.hip[1], o.sh[1], 0.6)], 6.4)
    rackLoad(pen, c, o)
  },
}

// Sumo / open stance, front view: knees track out over the toes.
M.sumo = {
  family: 'squat',
  keys: c => c.impl === 'barbell'
    ? rep({ py: 54.5, ch: 21, hy: 57.5 }, { py: 67, ch: 10, hy: 82.5 })
    : rep({ py: 55, ch: 21, hy: 59 }, { py: 70, ch: 19, hy: 76 }),
  draw(p, pen, c) {
    const pelvis: V = [50, p.py], chest: V = [50, p.py - p.ch]
    const grip = c.impl === 'barbell' ? 7.5 : 1.6
    const o = front(pen, {
      pelvis, chest,
      legs: [{ ankle: [37, AY] }, { ankle: [63, AY] }],
      arms: [{ hand: [50 - grip, p.hy], pole: [36, 50] }, { hand: [50 + grip, p.hy], pole: [64, 50] }],
    })
    const [l, r] = o.hands
    if (c.impl === 'barbell') barAcross(pen, l, r)
    else if (c.impl === 'dumbbell') dbEnd(pen, lerpV(l, r, 0.5))
    else if (c.impl !== 'bodyweight') kettlebell(pen, lerpV(l, r, 0.5))
  },
}

// Cossack: weight shifts side to side, one leg deep, the other long.
M.cossack = {
  family: 'squat',
  period: 3.6,
  draw(_p, pen, c, ph) {
    const s = Math.sin(2 * Math.PI * ph)
    const pelvis: V = [50 + 11 * s, 58 + 13 * Math.abs(s)]
    const o = front(pen, {
      pelvis, chest: add(pelvis, [-2 * s, -19]),
      legs: [{ ankle: [32, AY] }, { ankle: [68, AY] }],
      arms: [{ hand: [pelvis[0] - 2, pelvis[1] - 9], pole: [pelvis[0] - 16, pelvis[1] - 6] }, { hand: [pelvis[0] + 2, pelvis[1] - 9], pole: [pelvis[0] + 16, pelvis[1] - 6] }],
    })
    if (c.impl === 'kettlebell') kettlebell(pen, lerpV(o.hands[0], o.hands[1], 0.5))
    else if (c.impl === 'dumbbell') dbEnd(pen, lerpV(o.hands[0], o.hands[1], 0.5))
  },
}

// Split squat / static lunge: hips go straight down, both knees ~90° at the bottom.
M.lunge = {
  family: 'lunge',
  keys: () => rep({ hx: 46, hy: 57 }, { hx: 45, hy: 71.5 }),
  draw(p, pen, c) {
    const hip: V = [p.hx, p.hy]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(4), BONE.torso)),
      legs: [{ ankle: [60, AY], up: true }, { ankle: [33, 85], foot: 58, far: true }],
      arms: b => hangArms(c, b),
    })
    hangLoad(pen, c, o)
  },
}

// Bulgarian split squat: rear instep on a bench.
M.bulgarian = {
  family: 'lunge',
  keys: () => rep({ hx: 44.5, hy: 56.5 }, { hx: 43.5, hy: 71 }),
  draw(p, pen, c) {
    bench(pen, 10, 31, 72.5)
    const hip: V = [p.hx, p.hy]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(6), BONE.torso)),
      legs: [{ ankle: [58, AY], up: true }, { ankle: [29.5, 69.8], foot: 165, far: true }],
      arms: b => hangArms(c, b),
    })
    hangLoad(pen, c, o)
  },
}

// Reverse / walking lunge: the rear foot steps back, the body drops, then returns.
M.lungeback = {
  family: 'lunge',
  period: 3.2,
  keys: () => [
    [0, { hx: 47, hy: 53.8, rx: 47.5, ry: AY, rf: 14 }],
    [0.08, { hx: 47, hy: 53.8, rx: 47.5, ry: AY, rf: 14 }],
    [0.24, { hx: 44.5, hy: 58, rx: 37, ry: 80, rf: 40 }],
    [0.46, { hx: 36, hy: 71.5, rx: 22, ry: 85, rf: 58 }],
    [0.58, { hx: 36, hy: 71.5, rx: 22, ry: 85, rf: 58 }],
    [0.78, { hx: 44.5, hy: 58, rx: 37, ry: 80, rf: 40 }],
    [0.95, { hx: 47, hy: 53.8, rx: 47.5, ry: AY, rf: 14 }],
    [1, { hx: 47, hy: 53.8, rx: 47.5, ry: AY, rf: 14 }],
  ],
  draw(p, pen, c) {
    const hip: V = [p.hx, p.hy]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(4), BONE.torso)),
      legs: [{ ankle: A0, up: true }, { ankle: [p.rx, p.ry], foot: p.rf, far: true }],
      arms: b => hangArms(c, b),
    })
    hangLoad(pen, c, o)
  },
}

// Step-up: lead foot on the box drives the body up; trail knee follows through.
M.stepup = {
  family: 'lunge',
  period: 3,
  keys: () => [
    [0, { hx: 47, hy: 55, ln: 14, fx: 40, fy: AY, ff: 14 }],
    [0.06, { hx: 47, hy: 55, ln: 14, fx: 40, fy: AY, ff: 14 }],
    [0.3, { hx: 54, hy: 45, ln: 9, fx: 45, fy: 74, ff: 50 }],
    [0.46, { hx: 59, hy: 37, ln: 3, fx: 53, fy: 63, ff: 60 }],
    [0.56, { hx: 59, hy: 37, ln: 3, fx: 53, fy: 63, ff: 60 }],
    [0.76, { hx: 54, hy: 45, ln: 9, fx: 45, fy: 74, ff: 50 }],
    [0.96, { hx: 47, hy: 55, ln: 14, fx: 40, fy: AY, ff: 14 }],
    [1, { hx: 47, hy: 55, ln: 14, fx: 40, fy: AY, ff: 14 }],
  ],
  draw(p, pen, c) {
    box(pen, 54, 78, 73)
    const hip: V = [p.hx, p.hy]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(p.ln), BONE.torso)),
      legs: [{ ankle: [61, 70.4], up: true }, { ankle: [p.fx, p.fy], foot: p.ff, far: true }],
      arms: b => hangArms(c, b),
    })
    hangLoad(pen, c, o)
  },
}

// Single-leg sit-to-stand from a bench: free leg held long in front.
M.sitstand = {
  family: 'lunge',
  keys: () => rep({ hx: 38, hy: 66.5, ln: 34 }, { hx: 52, hy: 54, ln: 8 }, { at: 0.46 }),
  draw(p, pen, c) {
    bench(pen, 20, 42, 70.5)
    const hip: V = [p.hx, p.hy]
    const free = add(hip, mul(dirDeg(lerp(22, 30, (p.hx - 38) / 14)), LEG - 0.6))
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(p.ln), BONE.torso)),
      legs: [{ ankle: [55, AY], up: true }, { ankle: free, foot: -60, far: true }],
      arms: b => [{ hand: add(b.sh, [24.5, 2]), pole: add(b.sh, [8, 14]) }],
    })
    if (c.impl === 'kettlebell' || c.impl === 'dumbbell') holdSide(pen, c.impl, o.hands[0])
  },
}

// Leg press (45° sled): knees fold toward the chest, press to almost-straight.
M.legpress = {
  family: 'squat',
  keys: () => rep({ e: 32.5 }, { e: 18.5 }),
  draw(p, pen) {
    const hip: V = [36, 80], sh: V = [21.5, 64.5], u: V = [0.707, -0.707]
    pen.line('gearSoft', [44, 88], [88, 44])
    pen.line('gear', add(hip, [1, 4]), add(sh, [-3, 3]))
    const ankle = add(hip, mul(u, p.e))
    const plate = add(ankle, mul(u, 1.6)), n: V = [0.707, 0.707]
    pen.line('gear', add(plate, mul(n, -9)), add(plate, mul(n, 9)))
    side(pen, { hip, sh, legs: [{ ankle, foot: -135 }], arms: () => [{ hand: add(hip, [4, -3]), pole: add(hip, [-2, 10]) }] })
  },
}

// Leg extension machine: thigh fixed on the seat, shin swings to straight.
M.legext = {
  family: 'squat',
  keys: () => rep({ a: 96 }, { a: 6 }),
  draw(p, pen) {
    pen.line('gear', [28, 67.5], [58, 67.5]); pen.line('gear', [30, 67.5], [26, 42]); pen.line('gearSoft', [44, 67.5], [44, GY])
    const hip: V = [40, 64], knee: V = [57.5, 64]
    const ankle = add(knee, mul(dirDeg(p.a), BONE.shin))
    pen.circle('gearSoft', knee, 1.6)
    pen.circle('gear', add(ankle, mul(dirDeg(p.a - 90), 3.2)), 2.6)
    const sh = add(hip, mul(leanV(-10), BONE.torso))
    pen.line('body', hip, sh)
    pen.circle('body', add(sh, mul(unit(sub(sh, hip)), HEAD_OFF)), BONE.head)
    pen.line('body', hip, knee, ankle, add(ankle, mul(dirDeg(p.a - 90), BONE.foot)))
    const [e, h] = ikPole(sh, [43, 67], BONE.upper, BONE.fore, add(sh, [-6, 12]))
    pen.line('body', sh, e, h)
  },
}

// Hamstring curl on sliders / fitball: hips stay bridged, heels pull in.
M.hamcurl = {
  family: 'deadlift',
  keys: c => c.flags.fitball
    ? rep({ th: -14.6, hx: 80.5 }, { th: -35, hx: 62 })
    : rep({ th: -10.7, hx: 82 }, { th: -32, hx: 60 }),
  draw(p, pen, c) {
    const sh: V = [27, 85.6]
    const hip = add(sh, mul(dirDeg(p.th), BONE.torso))
    const heel: V = c.flags.fitball ? [p.hx, 72] : [p.hx, AY]
    if (c.flags.fitball) pen.circle('gear', [p.hx, 81], 9)
    else pen.rect('gear', p.hx - 3.5, AY + 0.8, 7, 1.8)
    side(pen, { hip, sh, tilt: 8, legs: [{ ankle: heel, foot: -76 }], arms: b => [{ hand: [b.sh[0] + 22, 88.2], pole: [b.sh[0] + 11, 92] }] })
  },
}

// Nordic / GHD: knees anchored, the body lowers as one rigid line.
M.nordic = {
  family: 'deadlift',
  keys: () => [[0, { a: 0 }], [0.06, { a: 0 }], [0.62, { a: 58 }], [0.7, { a: 58 }], [0.96, { a: 0 }], [1, { a: 0 }]],
  draw(p, pen) {
    const knee: V = [40, 87.5], ankle: V = [23.5, 87]
    pen.rect('gear', 19, 83, 8, 3)
    const hip = add(knee, mul(leanV(p.a), BONE.thigh))
    const sh = add(hip, mul(leanV(p.a + 4), BONE.torso))
    pen.line('body', ankle, knee, hip, sh)
    pen.circle('body', add(sh, mul(leanV(p.a + 4), HEAD_OFF)), BONE.head)
    const d = leanV(p.a + 4), f: V = [-d[1], d[0]]
    const [e, h] = ikPole(sh, add(sh, add(mul(f, 10), mul(d, -9))), BONE.upper, BONE.fore, add(sh, mul(d, -14)))
    pen.line('body', sh, e, h)
  },
}

// Reverse hyper: torso prone on a high bench, straight legs swing up behind.
M.revhyper = {
  family: 'deadlift',
  keys: () => rep({ a: 82 }, { a: 182 }, { at: 0.42 }),
  draw(p, pen) {
    pen.line('gear', [44, 55], [88, 55]); pen.line('gearSoft', [52, 55], [52, GY]); pen.line('gearSoft', [82, 55], [82, GY])
    const hip: V = [46, 52.5], sh: V = [67, 52.5]
    const ankle = add(hip, mul(dirDeg(p.a), LEG - 0.4))
    limb(pen, 'body', hip, ankle, BONE.thigh, p.a - 90)
    pen.line('body', hip, sh)
    pen.circle('body', add(sh, [HEAD_OFF, 0]), BONE.head)
    const [e, h] = ikPole(sh, [84, 57], BONE.upper, BONE.fore, add(sh, [8, 10]))
    pen.line('body', sh, e, h)
  },
}

// Conventional / hex / KB deadlift: bar over mid-foot, vertical path, shins
// clear first, then the hips come through to lockout.
M.deadlift = {
  family: 'deadlift',
  keys: c => {
    const by = c.impl === 'kettlebell' ? 79.8 : c.impl === 'dumbbell' ? 82 : 82.8
    const A = { hx: 35.3, hy: c.impl === 'kettlebell' ? 66.2 : c.impl === 'dumbbell' ? 68.4 : 69.2, ln: 55, by }
    const K = { hx: 39, hy: 60, ln: 50, by: 72 }
    const T = { hx: 47, hy: 53.8, ln: -2, by: 58.5 }
    return [[0, A], [0.06, A], [0.28, K], [0.44, T], [0.56, T], [0.76, K], [0.95, A], [1, A]]
  },
  draw(p, pen, c) {
    const hip: V = [p.hx, p.hy]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(p.ln), BONE.torso)),
      legs: [{ ankle: A0, up: true }],
      arms: b => [{ hand: hang(b.sh, 51, p.by), pole: add(b.sh, [-7, 13]) }],
    })
    holdSide(pen, c.impl === 'bodyweight' ? 'barbell' : c.impl, o.hands[0])
  },
}

// Romanian deadlift: soft knees fixed, hips travel back, bar slides down the thighs.
M.rdl = {
  family: 'deadlift',
  keys: () => rep({ hx: 47, hy: 53.8, ln: -1, bx: 50.5, by: 58.6 }, { hx: 35, hy: 56.2, ln: 72, bx: 52, by: 75 }),
  draw(p, pen, c) {
    const hip: V = [p.hx, p.hy]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(p.ln), BONE.torso)),
      legs: [{ ankle: A0, up: true }],
      arms: b => [{ hand: hang(b.sh, p.bx, p.by), pole: add(b.sh, [-7, 13]) }],
    })
    holdSide(pen, c.impl === 'bodyweight' ? 'barbell' : c.impl, o.hands[0])
  },
}

// Good morning: bar (or band) on the upper back, hinge with soft knees.
M.goodmorning = {
  family: 'deadlift',
  keys: () => rep({ hx: 47, hy: 53.8, ln: 4 }, { hx: 36.5, hy: 55.6, ln: 76 }),
  draw(p, pen, c) {
    const hip: V = [p.hx, p.hy]
    const cc: Ctx = { ...c, impl: c.impl === 'band' ? 'band' : 'barbell', flags: { ...c.flags, front: false } }
    const o = side(pen, { hip, sh: add(hip, mul(leanV(p.ln), BONE.torso)), legs: [{ ankle: A0, up: true }], arms: b => rackArms({ ...cc, impl: 'barbell' }, b) })
    if (cc.impl === 'band') pen.line('band', o.hands[0], [50, GY - 1])
    else plateSide(pen, o.hands[0])
  },
}

// Single-leg RDL: stance knee soft, free leg rises behind in line with the torso.
M.sldl = {
  family: 'deadlift',
  keys: () => rep({ hx: 47, hy: 53.8, ln: 0 }, { hx: 38.5, hy: 54.6, ln: 80 }),
  draw(p, pen, c) {
    const hip: V = [p.hx, p.hy]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(p.ln), BONE.torso)),
      legs: [{ ankle: A0, up: true }],
      arms: b => [{ hand: add(b.sh, [0.6, 25.3]), pole: add(b.sh, [-6, 13]) }],
    })
    const freeDir = rot(unit(sub(o.hip, o.sh)), 12)
    const fa = add(o.hip, mul(freeDir, LEG - 0.8))
    const [k, a] = ik(o.hip, fa, BONE.thigh, BONE.shin, KNEE)
    pen.line('far', o.hip, k, a, add(a, mul(rot(freeDir, -90), BONE.foot)))
    holdSide(pen, c.impl === 'bodyweight' ? 'kettlebell' : c.impl, o.hands[0])
  },
}

// Hip thrust: upper back pinned on the bench edge, hips arc up to a flat bridge,
// shins vertical at the top, chin tucked.
M.hipthrust = {
  family: 'hipthrust',
  keys: () => rep({ th: 44 }, { th: 2 }, { at: 0.42, hold: 0.16 }),
  draw(p, pen, c) {
    bench(pen, 6, 30, 69.5)
    const sh: V = [27, 66.2]
    const hip = add(sh, mul(dirDeg(p.th), BONE.torso))
    const legs: LegIn[] = [{ ankle: [64, AY] }]
    if (c.uniLeg) legs.push({ ankle: add(hip, mul(dirDeg(-24), LEG - 0.8)), foot: -100, far: true })
    const barPos = add(hip, [0, -4.5])
    const o = side(pen, {
      hip, sh, tilt: 25, legs,
      arms: () => [c.impl === 'barbell' || c.impl === 'dumbbell' || c.impl === 'kettlebell'
        ? { hand: barPos, pole: add(sh, [8, -12]) }
        : { hand: [31, 69.6], pole: add(sh, [-4, 12]) }],
    })
    if (c.impl === 'barbell') plateSide(pen, barPos)
    else if (c.impl === 'dumbbell' || c.impl === 'kettlebell') dbEnd(pen, add(o.hands[0], [0, -1.5]))
    else if (c.impl === 'band') pen.quad('band', [hip[0] - 5, GY - 1], [hip[0], hip[1] - 9], [hip[0] + 5, GY - 1])
  },
}

// Glute bridge from the floor.
M.bridge = {
  family: 'hipthrust',
  keys: () => rep({ th: -1 }, { th: -32 }, { at: 0.42, hold: 0.16 }),
  draw(p, pen, c) {
    const sh: V = [26, 85.5]
    const hip = add(sh, mul(dirDeg(p.th), BONE.torso))
    const legs: LegIn[] = [{ ankle: [62, AY] }]
    if (c.uniLeg) legs.push({ ankle: add(hip, mul(dirDeg(-28), LEG - 0.8)), foot: -100, far: true })
    side(pen, { hip, sh, legs, arms: b => [{ hand: [b.sh[0] + 21, 88.2], pole: [b.sh[0] + 10, 93] }] })
    if (c.impl === 'band') pen.quad('band', [hip[0] - 5, GY - 1], [hip[0], hip[1] - 9], [hip[0] + 5, GY - 1])
  },
}

// Kettlebell swing: a hip hinge, not a squat; arms stay long, the bell floats to
// chest height (or overhead for the American swing).
M.swing = {
  family: 'deadlift',
  period: 2,
  keys: c => {
    const T = { hx: 47, hy: 53.8, ln: -3, ar: c.flags.americano ? 160 : 84 }
    const Md = { hx: 43, hy: 56, ln: 30, ar: 30 }
    const B = { hx: 36, hy: 60.5, ln: 62, ar: -22 }
    return [[0, T], [0.1, T], [0.3, Md], [0.46, B], [0.52, B], [0.7, Md], [0.9, T], [1, T]]
  },
  draw(p, pen, c) {
    const hip: V = [p.hx, p.hy]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(p.ln), BONE.torso)),
      legs: [{ ankle: A0, up: true }],
      arms: b => [{ hand: add(b.sh, mul(swingV(p.ar), ARM - 0.1)) }],
    })
    if (c.impl === 'dumbbell') dbEnd(pen, o.hands[0])
    else kettlebell(pen, o.hands[0], swingV(p.ar))
  },
}

// Lateral band walk, front view: quarter squat, band at the knees, step-and-follow.
M.bandwalk = {
  family: 'lunge',
  period: 3.2,
  ground: true,
  draw(_p, pen, _c, ph) {
    const seg = Math.floor(ph * 4), u = ph * 4 - seg, e = u * u * (3 - 2 * u)
    const lift = Math.sin(Math.PI * u) * 3
    let lx = 39, rx = 61, ly = AY, ry = AY
    if (seg === 0) { rx = lerp(61, 69, e); ry -= lift }
    else if (seg === 1) { rx = 69; lx = lerp(39, 47, e); ly -= lift }
    else if (seg === 2) { rx = 69; lx = lerp(47, 39, e); ly -= lift }
    else { rx = lerp(69, 61, e); ry -= lift }
    const cx = (lx + rx) / 2
    const pelvis: V = [cx, 61]
    const o = front(pen, {
      pelvis, chest: [cx, 41.5],
      legs: [{ ankle: [lx, ly] }, { ankle: [rx, ry] }],
      arms: [{ hand: [cx - 2.2, 53], pole: [cx - 16, 50] }, { hand: [cx + 2.2, 53], pole: [cx + 16, 50] }],
    })
    pen.line('band', lerpV(o.knees[0], o.ankles[0], 0.18), lerpV(o.knees[1], o.ankles[1], 0.18))
  },
}

// Loaded carry / march, front view: tall posture, small even steps.
M.carry = {
  family: 'general',
  period: 1.4,
  draw(_p, pen, c, ph) {
    const amp = c.flags.march ? 52 : 16
    const s = Math.sin(2 * Math.PI * ph)
    const pelvis: V = [50, 54 - Math.abs(s) * 0.8]
    const chest: V = [50, pelvis[1] - BONE.torso]
    const free: FrontArm = { fk: [24, 22] }
    const hang = (i: number): FrontArm => ({ hand: add(chest, [(i ? 1 : -1) * 10.5, 25.2]), pole: add(chest, [(i ? 1 : -1) * 18, 12]) })
    const o = front(pen, {
      pelvis, chest,
      legs: [s > 0 ? { lift: amp * s } : { ankle: [45.5, AY] }, s < 0 ? { lift: -amp * s } : { ankle: [54.5, AY] }],
      arms: [c.uniArm ? free : hang(0), hang(1)],
    })
    const loaded = c.uniArm ? [1] : [0, 1]
    for (const i of loaded) {
      if (c.impl === 'dumbbell') dbEnd(pen, add(o.hands[i], [0, 1.5]))
      else if (c.impl !== 'bodyweight') kettlebell(pen, o.hands[i])
    }
  },
}

// ---- PUSH ------------------------------------------------------------------

// Bench / DB press: bar lowers to the lower chest, elbows dip below the bench,
// presses back up over the shoulders (a slight J path).
M.bench = {
  family: 'bench',
  keys: c => c.flags.incline
    ? rep({ x: 31, y: 35.6 }, { x: 36.5, y: 53.5 })
    : c.flags.floor
      ? rep({ x: 29.5, y: 60.6 }, { x: 35, y: 75 })
      : rep({ x: 29.5, y: 41.2 }, { x: 35.5, y: c.impl === 'dumbbell' ? 60.5 : 59.5 }),
  draw(p, pen, c) {
    let sh: V, hip: V, ankle: V, pole: V
    if (c.flags.incline) {
      hip = [47, 72]; sh = add(hip, mul(dirDeg(-148), BONE.torso)); ankle = [64, AY]; pole = [43, 70]
      const d = unit(sub(sh, hip)), po = back(d)
      pen.line('gear', add(hip, add(mul(po, 4), [8, 0])), add(hip, mul(po, 4)), add(sh, add(mul(po, 4), mul(d, 7))))
      pen.line('gearSoft', add(hip, mul(po, 4)), [hip[0] - 1, GY])
    } else if (c.flags.floor) {
      sh = [28, 85.5]; hip = [49, 85.5]; ankle = [63, AY]; pole = [37, 93]
    } else {
      bench(pen, 12, 62, 70.5)
      sh = [28, 66.5]; hip = [49, 66.5]; ankle = c.flags.larsen ? [82, 69] : [66, AY]; pole = [40, 79]
    }
    const o = side(pen, { hip, sh, legs: [{ ankle, foot: c.flags.larsen ? -70 : 14 }], arms: () => [{ hand: [p.x, p.y], pole }] })
    holdSide(pen, c.impl === 'dumbbell' || c.impl === 'kettlebell' ? 'dumbbell' : 'barbell', o.hands[0])
  },
}

// Seated machine chest press (Hammer): horizontal press from the chest.
M.machinepress = {
  family: 'bench',
  keys: () => rep({ k: 0 }, { k: 1 }, { at: 0.42 }),
  draw(p, pen) {
    pen.line('gear', [30, 69.5], [50, 69.5]); pen.line('gear', [32, 69.5], [27, 40]); pen.line('gearSoft', [40, 69.5], [40, GY])
    const hip: V = [40, 66]
    const sh = add(hip, mul(leanV(-10), BONE.torso))
    const hand = lerpV(add(sh, [7, 5]), add(sh, [24.8, 3]), p.k)
    const o = side(pen, { hip, sh, legs: [{ ankle: [57, AY] }], arms: b => [{ hand, pole: add(b.sh, [-6, 11]) }] })
    pen.line('gearSoft', o.hands[0], [46, 10])
    pen.line('load', add(o.hands[0], [0, -3.5]), add(o.hands[0], [0, 3.5]))
  },
}

// Push-up: one rigid line pivoting on the toes (or knees), hands fixed under
// the shoulders, elbows travel back toward the feet.
M.pushup = {
  family: 'bench',
  keys: c => c.flags.kneel ? rep({ f: 39.5 }, { f: 11 }) : rep({ f: 25 }, { f: 7 }),
  draw(p, pen, c) {
    const kneel = c.flags.kneel
    const pivot: V = kneel ? [36, 87.4] : [20, 85.6]
    const d = dirDeg(-p.f)
    const hip = add(pivot, mul(d, kneel ? BONE.thigh : LEG))
    const sh = add(pivot, mul(d, kneel ? BONE.thigh + BONE.torso : LEG + BONE.torso))
    const hand: V = kneel ? [69, 88] : [71.5, 88]
    if (kneel) pen.line('body', [19.5, 85.6], pivot, hip)
    else limb(pen, 'body', hip, pivot, BONE.thigh, 56)
    pen.line('body', hip, sh)
    pen.circle('body', add(sh, mul(d, HEAD_OFF)), BONE.head)
    const [e] = ikPole(hand, sh, BONE.fore, BONE.upper, add(sh, [-9, 3]))
    pen.line('body', sh, e, hand)
  },
}

// Plank walk-out: hinge, walk the hands out to a plank, walk back, stand.
M.walkout = {
  family: 'core',
  period: 4.2,
  keys: () => {
    const S = { a: -90, ln: 0 }, F = { a: -86, ln: 150 }, Pl = { a: -24, ln: 66 }
    return [[0, S], [0.06, S], [0.28, F], [0.5, Pl], [0.6, Pl], [0.8, F], [0.96, S], [1, S]]
  },
  draw(p, pen) {
    const ankle: V = [24, AY]
    const hip = add(ankle, mul(dirDeg(p.a), LEG - 0.2))
    const sh = add(hip, mul(leanV(p.ln), BONE.torso))
    const foot = lerp(14, 56, clamp((p.a + 90) / 66, 0, 1))
    limb(pen, 'body', hip, ankle, BONE.thigh, foot)
    pen.line('body', hip, sh)
    pen.circle('body', add(sh, mul(unit(sub(sh, hip)), HEAD_OFF)), BONE.head)
    const hand: V = [sh[0] + 1.5, Math.min(88, sh[1] + 25.2)]
    const [e, h] = ikPole(sh, hand, BONE.upper, BONE.fore, add(sh, [-10, 8]))
    pen.line('body', sh, e, h)
  },
}

// Dips on bars: torso leans slightly forward, elbows travel straight back.
M.dip = {
  family: 'bench',
  ground: false,
  keys: () => rep({ sx: 47.5, sy: 27 }, { sx: 46.5, sy: 39.5 }),
  draw(p, pen) {
    const hand: V = [50, 52]
    pen.circle('gear', hand, 1.8); pen.line('gearSoft', [50, 54], [50, 92])
    const sh: V = [p.sx, p.sy]
    const hip = sub(sh, mul(leanV(12), BONE.torso))
    side(pen, { hip, sh, legs: [{ ankle: add(hip, [-6, 27]), foot: 60 }], arms: () => [{ hand, fromHand: true, pole: add(hand, [-12, -3]) }] })
  },
}

// Bench dips: hands on the bench behind, hips drop straight down beside it.
M.benchdip = {
  family: 'bench',
  keys: () => rep({ sx: 39, sy: 39.2 }, { sx: 39.6, sy: 50.5 }),
  draw(p, pen) {
    bench(pen, 14, 38, 64)
    const hand: V = [37, 64]
    const sh: V = [p.sx, p.sy]
    const hip = sub(sh, mul(leanV(2), BONE.torso))
    side(pen, { hip, sh, legs: [{ ankle: [58, AY] }], arms: () => [{ hand, fromHand: true, pole: add(hand, [-12, -6]) }] })
  },
}

// Overhead press (barbell, side): bar from the front rack straight up over
// mid-foot; the head moves back to clear the bar, then through.
M.overhead = {
  family: 'overhead',
  keys: c => {
    const A = { x: 6.4, y: -0.6, t: -8, d: 0 }, Mi = { x: 6.5, y: -13.6, t: -14, d: 0 }, B = { x: 1.5, y: -25.3, t: 0, d: 0 }
    if (c.flags.push) {
      const Dp = { ...A, d: 4.5 }
      return [[0, A], [0.1, A], [0.24, Dp], [0.34, { ...Mi, d: -0.5 }], [0.44, B], [0.56, B], [0.78, Mi], [0.96, A], [1, A]]
    }
    return [[0, A], [0.06, A], [0.26, Mi], [0.46, B], [0.56, B], [0.76, Mi], [0.96, A], [1, A]]
  },
  draw(p, pen, c) {
    const seated = c.flags.seated
    const hip: V = seated ? [38, 84] : [47, 53.8 + p.d]
    const legs: LegIn[] = seated ? [{ ankle: [72, 85.6], foot: -70 }] : [{ ankle: A0, up: true }]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(seated ? 0 : -1), BONE.torso)), tilt: p.t, legs,
      arms: b => [{ hand: add(b.sh, [p.x, p.y]), pole: add(b.sh, [11, 11]) }],
    })
    if (c.impl === 'kettlebell') kettlebell(pen, o.hands[0], [-0.55, 0.83])
    else holdSide(pen, c.impl === 'dumbbell' ? 'dumbbell' : 'barbell', o.hands[0])
  },
}

// Dumbbell / KB press, front view: shows one arm vs both arms vs alternating.
M.dbpress = {
  family: 'overhead',
  keys: () => rep({ k: 0 }, { k: 1 }, { at: 0.44 }),
  draw(p, pen, c, ph) {
    const chest: V = [50, 33], pelvis: V = [50, 54]
    const arm = (i: number, k: number): FrontArm => {
      const s = i ? 1 : -1
      return { hand: [50 + s * lerp(16, 8.2, k), lerp(30, 7.6, k)], pole: [50 + s * 26, 42] }
    }
    const rest = (i: number): FrontArm => ({ hand: [50 + (i ? 1 : -1) * 9, 51], pole: [50 + (i ? 1 : -1) * 22, 44] })
    const kL = c.alt ? half(ph, true) : p.k, kR = c.alt ? half(ph, false) : p.k
    const o = front(pen, {
      pelvis, chest,
      legs: [{ ankle: [45, AY] }, { ankle: [55, AY] }],
      arms: [c.uniArm ? rest(0) : arm(0, kL), arm(1, kR)],
    })
    const loaded = c.uniArm ? [1] : [0, 1]
    for (const i of loaded) {
      if (c.impl === 'kettlebell') kettlebell(pen, o.hands[i], [i ? 0.6 : -0.6, 0.8])
      else dbAcross(pen, o.hands[i])
    }
  },
}

// Arnold press: palms-in in front of the face, elbows sweep out, press up.
M.arnold = {
  family: 'overhead',
  keys: () => {
    const A = { hx: 5.5, hy: 32.8, px: 4, py: 48 }, W = { hx: 16, hy: 30, px: 26, py: 42 }, B = { hx: 8.2, hy: 7.6, px: 26, py: 30 }
    return [[0, A], [0.06, A], [0.26, W], [0.44, B], [0.54, B], [0.74, W], [0.96, A], [1, A]]
  },
  draw(p, pen) {
    const o = front(pen, {
      pelvis: [50, 54], chest: [50, 33],
      legs: [{ ankle: [45, AY] }, { ankle: [55, AY] }],
      arms: [{ hand: [50 - p.hx, p.hy], pole: [50 - p.px, p.py] }, { hand: [50 + p.hx, p.hy], pole: [50 + p.px, p.py] }],
    })
    o.hands.forEach(h => dbAcross(pen, h))
  },
}

// Cuban press: upright row to elbows-high, rotate the forearms up, press.
M.cuban = {
  family: 'overhead',
  period: 3.6,
  keys: () => {
    const A = { u: 7, w: 5 }, B = { u: 88, w: 6 }, C = { u: 88, w: 176 }, D = { u: 166, w: 172 }
    return [[0, A], [0.06, A], [0.24, B], [0.4, C], [0.54, D], [0.62, D], [0.76, C], [0.86, B], [0.98, A], [1, A]]
  },
  draw(p, pen, c) {
    const o = front(pen, {
      pelvis: [50, 54], chest: [50, 33],
      legs: [{ ankle: [45, AY] }, { ankle: [55, AY] }],
      arms: [{ fk: [p.u, p.w] }, { fk: [p.u, p.w] }],
    })
    if (c.impl === 'barbell') barAcross(pen, o.hands[0], o.hands[1], false)
    else o.hands.forEach(h => dbAcross(pen, h))
  },
}

// Lateral raise: near-straight arms out to shoulder height, no higher.
M.lateral = {
  family: 'overhead',
  keys: () => rep({ u: 9 }, { u: 84 }, { at: 0.44 }),
  draw(p, pen, c, ph) {
    const uL = c.alt ? lerp(9, 84, half(ph, true)) : p.u, uR = c.alt ? lerp(9, 84, half(ph, false)) : p.u
    const o = front(pen, {
      pelvis: [50, 54], chest: [50, 33],
      legs: [{ ankle: [45, AY] }, { ankle: [55, AY] }],
      arms: [{ fk: c.uniArm ? [7, 5] : [uL, uL - 9] }, { fk: [uR, uR - 9] }],
    })
    const loaded = c.uniArm ? [1] : [0, 1]
    for (const i of loaded) {
      if (c.impl === 'band' || c.impl === 'cable') pen.line(c.impl === 'band' ? 'band' : 'cable', o.hands[i], [50 - (i ? 1 : -1) * 6, GY - 1])
      else dbEnd(pen, o.hands[i])
    }
  },
}

// Rear-delt fly (pájaro), front view of a hinged torso: arms open out wide.
M.reversefly = {
  family: 'row',
  keys: () => rep({ u: 4 }, { u: 80 }, { at: 0.44 }),
  draw(p, pen, c) {
    const o = front(pen, {
      pelvis: [50, 55], chest: [50, 45.5], head: [50, 38],
      legs: [{ ankle: [46, AY] }, { ankle: [54, AY] }],
      arms: [{ fk: [p.u, p.u - 10] }, { fk: [p.u, p.u - 10] }],
    })
    if (c.impl === 'band') pen.line('band', o.hands[0], o.hands[1])
    else o.hands.forEach(h => dbEnd(pen, h))
  },
}

// Chest fly, seen from above the bench: arms open in a wide arc, elbows soft.
M.fly = {
  family: 'bench',
  ground: false,
  keys: () => rep({ a: 12 }, { a: 80 }),
  draw(p, pen) {
    pen.rect('gear', 41.5, 12, 17, 54)
    const s = Math.sin(p.a * RAD)
    const o = front(pen, {
      pelvis: [50, 51], chest: [50, 29], head: [50, 20],
      legs: [{ ankle: [46, 85] }, { ankle: [54, 85] }],
    })
    // arms rise toward the camera at the top of a fly, so draw them projected
    o.sh.forEach((S, i) => {
      const k = i ? 1 : -1
      const e = add(S, [k * BONE.upper * s, 3.2 * s]), h = add(S, [k * (ARM - 1.6) * s, 2.4 * s])
      pen.line('body', S, e, h)
      dbEnd(pen, h)
    })
  },
}

// Band pull-apart / scapular retraction: straight arms open at shoulder height.
M.pullapart = {
  family: 'row',
  keys: c => c.flags.iso ? rep({ a: 64 }, { a: 84 }) : rep({ a: 8 }, { a: 84 }),
  draw(p, pen, c) {
    const s = Math.sin(p.a * RAD)
    const o = front(pen, {
      pelvis: [50, 54], chest: [50, 33],
      legs: [{ ankle: [45, AY] }, { ankle: [55, AY] }],
    })
    const hs = o.sh.map((S, i) => {
      const k = i ? 1 : -1
      const e = add(S, [k * BONE.upper * s, 0.8]), h = add(S, [k * (ARM - 1) * s, 1.2])
      pen.line('body', S, e, h)
      return h
    })
    if (c.impl === 'dumbbell') hs.forEach(h => dbEnd(pen, h))
    else pen.line('band', hs[0], hs[1])
  },
}

// Pullover: straight-ish arms arc from over the chest to behind the head.
M.pullover = {
  family: 'bench',
  keys: () => rep({ a: 0 }, { a: 110 }),
  draw(p, pen, c) {
    bench(pen, 22, 62, 70.5)
    const sh: V = [28, 66.5], hip: V = [49, 66.5]
    const e = add(sh, mul([-Math.sin((p.a - 8) * RAD), -Math.cos((p.a - 8) * RAD)], BONE.upper))
    const h = add(e, mul([-Math.sin((p.a + 8) * RAD), -Math.cos((p.a + 8) * RAD)], BONE.fore))
    side(pen, { hip, sh, legs: [{ ankle: [66, AY] }], arms: () => [{ hand: h, elbow: e }] })
    if (c.impl === 'band') pen.line('band', h, [6, GY - 1])
    else holdSide(pen, c.impl === 'barbell' ? 'barbell' : 'dumbbell', h, { plate: 5 })
  },
}

// ---- ARMS ------------------------------------------------------------------

// Triceps pushdown: the upper arm stays pinned to the side, only the forearm moves.
M.pushdown = {
  family: 'general',
  keys: () => rep({ w: 104 }, { w: 6 }, { at: 0.42 }),
  draw(p, pen, c) {
    const hip: V = [47, 53.8]
    const sh = add(hip, mul(leanV(12), BONE.torso))
    const elbow = add(sh, [-0.4, BONE.upper])
    const hand = add(elbow, mul(swingV(p.w), BONE.fore))
    const anchor: V = [66, 8]
    pen.line('gearSoft', [66, 4], [66, 8])
    side(pen, { hip, sh, legs: [{ ankle: A0, up: true }], arms: () => [{ hand, elbow }] })
    pen.line(c.impl === 'band' ? 'band' : 'cable', hand, anchor)
    pen.circle('gear', anchor, 2.2)
  },
}

// Overhead triceps extension: elbows point up beside the head, forearm drops behind it.
M.ohext = {
  family: 'general',
  keys: () => rep({ b: 148 }, { b: 6 }, { at: 0.42 }),
  draw(p, pen, c) {
    const hip: V = [47, 53.8]
    const sh = add(hip, mul(leanV(0), BONE.torso))
    const elbow = add(sh, [2.6, -12.7])
    const hand = add(elbow, mul([-Math.sin(p.b * RAD), -Math.cos(p.b * RAD)], BONE.fore))
    side(pen, { hip, sh, legs: [{ ankle: A0, up: true }], arms: () => [{ hand, elbow }] })
    if (c.impl === 'cable') { pen.line('cable', hand, [20, 82]); pen.circle('gear', [20, 82], 2.2) }
    else if (c.impl === 'band') pen.line('band', hand, [44, GY - 1])
    else if (c.impl !== 'bodyweight') dbEnd(pen, hand)
  },
}

// Skull crusher (francés): upper arm fixed near vertical, forearm lowers toward the forehead.
M.skull = {
  family: 'general',
  keys: () => rep({ b: 12 }, { b: 118 }, { at: 0.46 }),
  draw(p, pen, c) {
    bench(pen, 14, 62, 70.5)
    const sh: V = [28, 66.5], hip: V = [49, 66.5]
    const elbow = add(sh, mul([-Math.sin(12 * RAD), -Math.cos(12 * RAD)], BONE.upper))
    const hand = add(elbow, mul([-Math.sin(p.b * RAD), -Math.cos(p.b * RAD)], BONE.fore))
    side(pen, { hip, sh, legs: [{ ankle: [66, AY] }], arms: () => [{ hand, elbow }] })
    holdSide(pen, c.impl === 'dumbbell' ? 'dumbbell' : 'barbell', hand, { plate: 5 })
  },
}

// Triceps kickback: hinged, upper arm parallel to the torso, forearm extends back.
M.kickback = {
  family: 'general',
  keys: () => rep({ k: 0 }, { k: 1 }, { at: 0.42 }),
  draw(p, pen, c) {
    bench(pen, 62, 88, 63)
    const hip: V = [38, 56]
    const o0 = { hip, sh: add(hip, mul(leanV(72), BONE.torso)) }
    const ua = unit(add(sub(o0.hip, o0.sh), [0, 3]))
    const elbow = add(o0.sh, mul(ua, BONE.upper))
    const hand = add(elbow, mul(unit(lerpV([0, 1], ua, p.k)), BONE.fore))
    side(pen, {
      ...o0, legs: [{ ankle: A0, up: true }],
      arms: () => [{ hand: [67, 63], pole: add(o0.sh, [6, 12]), far: true }, { hand, elbow }],
    })
    holdSide(pen, c.impl === 'bodyweight' ? 'dumbbell' : c.impl, hand, { anchor: [86, 74] })
  },
}

// Curl: elbow stays at the side, the forearm does all the work. Alternating and
// single-arm versions show the second arm (faint = the far side).
M.curl = {
  family: 'curl',
  keys: () => rep({ w: 6 }, { w: 138 }, { at: 0.46 }),
  draw(p, pen, c, ph) {
    const hip: V = [47, 53.8]
    const sh = add(hip, mul(leanV(2), BONE.torso))
    const elbow = add(sh, [0.4, BONE.upper])
    const wN = c.alt ? lerp(6, 138, half(ph, false)) : p.w
    const wF = c.alt ? lerp(6, 138, half(ph, true)) : c.uniArm ? 6 : null
    const handN = add(elbow, mul(swingV(wN), BONE.fore))
    const arms: ArmIn[] = []
    let handF: V | null = null
    if (wF !== null) { handF = add(add(elbow, [-1.5, 0]), mul(swingV(wF), BONE.fore)); arms.push({ hand: handF, elbow: add(elbow, [-1.5, 0]), far: true }) }
    arms.push({ hand: handN, elbow })
    side(pen, { hip, sh, legs: [{ ankle: A0, up: true }], arms: () => arms })
    const draw = (h: V, far: boolean) => {
      if (c.impl === 'barbell') plateSide(pen, h, 5)
      else if (c.impl === 'band') pen.line('band', h, [52, GY - 1])
      else if (c.impl === 'cable') { pen.line('cable', h, [70, 86]); pen.circle('gear', [70, 86], 2.2) }
      else if (c.impl === 'kettlebell') kettlebell(pen, h, [0, 1], far)
      else dbEnd(pen, h, far)
    }
    if (handF && (c.alt || !c.uniArm)) draw(handF, true)
    draw(handN, false)
  },
}

// Spider curl: chest on an incline bench, arms hang straight down and curl.
M.spidercurl = {
  family: 'curl',
  keys: () => rep({ w: 4 }, { w: 128 }, { at: 0.46 }),
  draw(p, pen, c) {
    const hip: V = [44, 58]
    const sh = add(hip, mul(leanV(45), BONE.torso))
    const d = unit(sub(sh, hip)), fr = mul(back(d), -1)
    pen.line('gear', add(hip, add(mul(fr, 3.8), mul(d, -2))), add(sh, add(mul(fr, 3.8), mul(d, -3))))
    pen.line('gearSoft', add(hip, mul(fr, 4.5)), [hip[0] + 5, GY])
    const elbow = add(sh, [0, BONE.upper])
    const hand = add(elbow, mul(swingV(p.w), BONE.fore))
    side(pen, { hip, sh, legs: [{ ankle: [28, AY], foot: 32 }], arms: () => [{ hand, elbow }] })
    holdSide(pen, c.impl === 'barbell' ? 'barbell' : c.impl === 'kettlebell' ? 'kettlebell' : 'dumbbell', hand, { plate: 5 })
  },
}

// Incline curl: seated leaning back, arms hang behind the torso line and curl.
M.inclinecurl = {
  family: 'curl',
  keys: () => rep({ w: 0 }, { w: 124 }, { at: 0.46 }),
  draw(p, pen, c) {
    const hip: V = [46, 70]
    const sh = add(hip, mul(leanV(-42), BONE.torso))
    const d = unit(sub(sh, hip)), po = back(d)
    pen.line('gear', add(hip, add(mul(po, 4), [9, 0])), add(hip, mul(po, 4)), add(sh, add(mul(po, 4), mul(d, 6))))
    pen.line('gearSoft', add(hip, mul(po, 4)), [hip[0] - 2, GY])
    const elbow = add(sh, [-1.5, 12.9])
    const hand = add(elbow, mul(swingV(p.w), BONE.fore))
    side(pen, { hip, sh, legs: [{ ankle: [64, AY] }], arms: () => [{ hand, elbow }] })
    holdSide(pen, c.impl === 'kettlebell' ? 'kettlebell' : 'dumbbell', hand)
  },
}

// External rotation: elbow pinned at the side at 90°, forearm swings outward.
M.extrot = {
  family: 'general',
  keys: () => rep({ r: -16 }, { r: 74 }, { at: 0.44 }),
  draw(p, pen, c) {
    // forearm points at the viewer at r=0 (foreshortened), swings out to the side
    const o = front(pen, { pelvis: [50, 54], chest: [50, 33], legs: [{ ankle: [45, AY] }, { ankle: [55, AY] }] })
    o.sh.forEach((S, i) => {
      const s = i ? 1 : -1
      const e = add(S, [s, BONE.upper])
      const work = !c.uniArm || i === 1
      const h = work ? add(e, [s * BONE.fore * Math.sin(p.r * RAD), 0.6]) : add(e, [s * 0.6, BONE.fore])
      pen.line('body', S, e, h)
      if (!work) return
      if (c.impl === 'band') pen.line('band', h, [50 - s * 40, h[1]])
      else if (c.impl === 'cable') pen.line('cable', h, [50 - s * 40, h[1]])
      else if (c.impl === 'dumbbell') dbEnd(pen, h)
    })
  },
}

// Shrug: the shoulders rise straight up, arms stay long.
M.shrug = {
  family: 'row',
  keys: () => rep({ e: 0 }, { e: 4.6 }, { at: 0.42, hold: 0.14 }),
  draw(p, pen, c) {
    const chest: V = [50, 33 - p.e]
    const o = front(pen, {
      pelvis: [50, 54], chest, head: [50, 33 - HEAD_OFF - 0.6 - p.e * 0.25],
      legs: [{ ankle: [45, AY] }, { ankle: [55, AY] }],
      arms: [{ hand: [40.5, 58.6 - p.e], pole: [30, 46] }, { hand: [59.5, 58.6 - p.e], pole: [70, 46] }],
    })
    if (c.impl === 'barbell') barAcross(pen, o.hands[0], o.hands[1])
    else if (c.impl === 'kettlebell') o.hands.forEach(h => kettlebell(pen, h))
    else o.hands.forEach(h => dbEnd(pen, h))
  },
}

// ---- PULL ------------------------------------------------------------------

// Bent-over row: fixed hinge, the load rises from arms-long to the lower ribs.
M.row = {
  family: 'row',
  keys: () => rep({ k: 0 }, { k: 1 }, { at: 0.42 }),
  draw(p, pen, c) {
    const hip: V = [37, 56]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(65), BONE.torso)),
      legs: [{ ankle: A0, up: true }],
      arms: b => {
        const hang = add(b.sh, [0.6, 25.2])
        const top = add(lerpV(b.sh, b.hip, 0.52), mul(b.front, 5.2))
        return [{ hand: lerpV(hang, top, p.k), pole: add(b.sh, add(mul(b.post, 12), [-4, 0])) }]
      },
    })
    holdSide(pen, c.impl === 'bodyweight' ? 'barbell' : c.impl, o.hands[0], { anchor: [50, GY - 1] })
  },
}

// One-arm row: free hand braced on a bench, the working arm rows to the hip.
M.row1 = {
  family: 'row',
  keys: () => rep({ k: 0 }, { k: 1 }, { at: 0.42 }),
  draw(p, pen, c) {
    bench(pen, 60, 90, 62)
    const hip: V = [36, 55.5]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(80), BONE.torso)),
      legs: [{ ankle: [44, AY], up: true }, { ankle: [28, AY], far: true }],
      arms: b => {
        const hang = add(b.sh, [0.4, 25.2])
        const top = add(lerpV(b.sh, b.hip, 0.5), mul(b.front, 5))
        return [{ hand: [68, 62], pole: add(b.sh, [5, 12]), far: true }, { hand: lerpV(hang, top, p.k), pole: add(b.sh, add(mul(b.post, 12), [-4, 0])) }]
      },
    })
    holdSide(pen, c.impl === 'bodyweight' || c.impl === 'barbell' ? 'dumbbell' : c.impl, o.hands[1], { anchor: [64, GY - 1] })
  },
}

// Gorilla row: wide hinge over two bells on the floor, rowing one side at a time.
M.gorilla = {
  family: 'row',
  period: 3.2,
  draw(_p, pen, c, ph) {
    const hip: V = [36, 60]
    const kN = half(ph, false), kF = half(ph, true)
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(72), BONE.torso)),
      legs: [{ ankle: [50, AY], up: true }, { ankle: [44, AY], far: true }],
      arms: b => {
        const floorH: V = [b.sh[0] + 0.5, 79]
        const top = add(lerpV(b.sh, b.hip, 0.5), mul(b.front, 5))
        const pole = add(b.sh, add(mul(b.post, 12), [-4, 0]))
        return [{ hand: lerpV(add(floorH, [-2, 0]), top, kF), pole, far: true }, { hand: lerpV(floorH, top, kN), pole }]
      },
    })
    const impl = c.impl === 'dumbbell' ? 'dumbbell' : 'kettlebell'
    holdSide(pen, impl, o.hands[0], { far: true })
    holdSide(pen, impl, o.hands[1])
  },
}

// Chest-supported row (seal on a flat bench, Helms on an incline).
M.sealrow = {
  family: 'row',
  keys: () => rep({ k: 0 }, { k: 1 }, { at: 0.42 }),
  draw(p, pen, c) {
    let hip: V, sh: V, ankle: V, top: V
    if (c.flags.incline) {
      hip = [42, 58]; sh = add(hip, mul(dirDeg(-40), BONE.torso)); ankle = [30, AY]
      const d = unit(sub(sh, hip)), fr = mul(back(d), -1)
      pen.line('gear', add(hip, add(mul(fr, 3.8), mul(d, -3))), add(sh, add(mul(fr, 3.8), mul(d, -4))))
      pen.line('gearSoft', add(hip, mul(fr, 4.5)), [hip[0] + 6, GY])
      top = add(lerpV(sh, hip, 0.4), mul(fr, 4.5))
    } else {
      bench(pen, 26, 84, 59)
      hip = [44, 56]; sh = [65, 56]; ankle = [11, 61]
      top = [61, 66]
    }
    const hang = add(sh, [0.5, 25.3])
    const o = side(pen, { hip, sh, legs: [{ ankle, foot: c.flags.incline ? 14 : 70 }], arms: () => [{ hand: lerpV(hang, top, p.k), pole: add(sh, [-6, -12]) }] })
    holdSide(pen, c.impl === 'bodyweight' ? 'dumbbell' : c.impl, o.hands[0])
  },
}

// Seated cable row: torso near upright, hands to the belly, shoulders pull back.
M.cablerow = {
  family: 'row',
  keys: () => rep({ ln: 14, k: 0 }, { ln: -6, k: 1 }, { at: 0.44 }),
  draw(p, pen, c) {
    pen.line('gear', [26, 84], [46, 84]); pen.line('gear', [69, 72], [69, 88])
    const hip: V = [36, 80]
    const pulley: V = [92, 73]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(p.ln), BONE.torso)),
      legs: [{ ankle: [66, 80], foot: -76 }],
      arms: b => {
        const out = add(b.sh, mul(unit(sub(pulley, b.sh)), ARM - 0.6))
        const inn = add(lerpV(b.sh, b.hip, 0.45), mul(b.front, 5.5))
        const work: ArmIn = { hand: lerpV(out, inn, p.k), pole: add(b.sh, [-12, 6]) }
        return c.uniArm ? [{ hand: add(b.hip, [13, -3]), pole: add(b.sh, [-2, 12]), far: true }, work] : [work]
      },
    })
    const h = o.hands[o.hands.length - 1]
    pen.line(c.impl === 'band' ? 'band' : 'cable', h, pulley)
    pen.circle('gear', pulley, 2.2)
    pen.circle('loadFill', h, 1.6)
  },
}

// Standing band/cable row: anchor in front at chest height.
M.bandrow = {
  family: 'row',
  keys: () => rep({ k: 0 }, { k: 1 }, { at: 0.42 }),
  draw(p, pen, c) {
    const hip: V = [47, 54.2]
    const anchor: V = [94, 40]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(3), BONE.torso)),
      legs: [{ ankle: A0, up: true }],
      arms: b => {
        const work: ArmIn = { hand: lerpV(add(b.sh, [24.6, 5.5]), add(b.sh, [3.5, 11.5]), p.k), pole: add(b.sh, [-12, 8]) }
        return c.uniArm ? [{ hand: add(b.sh, [0.5, 25.4]), pole: add(b.sh, [-5, 13]), far: true }, work] : [work]
      },
    })
    const h = o.hands[o.hands.length - 1]
    pen.line(c.impl === 'cable' ? 'cable' : 'band', h, anchor)
    pen.circle('gear', anchor, 1.6)
  },
}

// Inverted / TRX row: rigid body pivots on the heels, chest rises to the hands.
M.invrow = {
  family: 'row',
  keys: () => rep({ b: 48 }, { b: 30 }, { at: 0.42 }),
  draw(p, pen) {
    const heel: V = [60, AY], anchor: V = [80, 5], L = 50
    const d: V = [-Math.sin(p.b * RAD), -Math.cos(p.b * RAD)]
    const hip = add(heel, mul(d, LEG)), sh = add(heel, mul(d, LEG + BONE.torso))
    const hand = add(anchor, mul(unit(sub(sh, anchor)), L))
    pen.line('gear', anchor, hand)
    limb(pen, 'body', hip, heel, BONE.thigh, -62)
    pen.line('body', hip, sh)
    pen.circle('body', add(sh, mul(d, HEAD_OFF)), BONE.head)
    const [e, h] = ikPole(sh, hand, BONE.upper, BONE.fore, add(sh, [-3, 12]))
    pen.line('body', sh, e, h)
  },
}

// Upright row, front view: elbows lead, up to shoulder height.
M.upright = {
  family: 'row',
  keys: () => rep({ y: 57.5, x: 4.5, py: 60, px: 4 }, { y: 36, x: 5, py: 27, px: 19 }, { at: 0.44 }),
  draw(p, pen, c) {
    const o = front(pen, {
      pelvis: [50, 54], chest: [50, 33],
      legs: [{ ankle: [45, AY] }, { ankle: [55, AY] }],
      arms: [{ hand: [50 - p.x, p.y], pole: [50 - p.px - 10, p.py] }, { hand: [50 + p.x, p.y], pole: [50 + p.px + 10, p.py] }],
    })
    if (c.impl === 'band') { pen.line('band', o.hands[0], [46, GY - 1]); pen.line('band', o.hands[1], [54, GY - 1]) }
    else if (c.impl === 'dumbbell' || c.impl === 'kettlebell') o.hands.forEach(h => dbEnd(pen, h))
    else barAcross(pen, o.hands[0], o.hands[1])
  },
}

// Lat pulldown: thighs locked under the pad, bar to the upper chest, slight lean back.
M.pulldown = {
  family: 'pulldown',
  keys: () => rep({ ln: -8, x: 42.5, y: 19.8 }, { ln: -16, x: 44.5, y: 42.5 }, { at: 0.42 }),
  draw(p, pen, c) {
    pen.line('gear', [32, 69.5], [52, 69.5]); pen.line('gearSoft', [42, 69.5], [42, GY])
    const hip: V = [44, 66]
    const pulley: V = [42, 3]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(p.ln), BONE.torso)),
      legs: [{ ankle: [60, AY] }],
      arms: b => [{ hand: [p.x, p.y], pole: add(b.sh, [-3, 14]) }],
    })
    pen.circle('gear', add(o.knees[0], [0, -3.6]), 2.4)
    pen.line(c.impl === 'band' ? 'band' : 'cable', o.hands[0], pulley)
    pen.line('load', add(o.hands[0], [-4, 1.6]), add(o.hands[0], [4, 1.6]))
  },
}

// Pull-up: hands fixed on the bar, body rises until the chin clears it.
M.pullup = {
  family: 'pulldown',
  ground: false,
  keys: c => c.flags.iso
    ? rep({ sx: 44.2, sy: 23, ln: -7 }, { sx: 43.8, sy: 21, ln: -8 })
    : rep({ sx: 48, sy: 37.7, ln: 0 }, { sx: 43.8, sy: 21, ln: -8 }, { at: 0.44 }),
  draw(p, pen, c) {
    const hand: V = [50, 12.5]
    if (c.flags.rings) { pen.line('gearSoft', [50, 0], [50, 9.8]); pen.circle('gear', [50, 12.6], 2.8) }
    else { pen.line('gearSoft', [50, 12.5], [86, 12.5]); pen.circle('gear', hand, 2) }
    const sh: V = [p.sx, p.sy]
    const hip = sub(sh, mul(leanV(p.ln), BONE.torso))
    let ankle = add(hip, [-7, 26])
    if (c.flags.box) { box(pen, 30, 58, 75); floor(pen); ankle = [44, 72.6] }
    side(pen, { hip, sh, legs: [{ ankle, foot: c.flags.box ? 14 : 62 }], arms: () => [{ hand, pole: add(sh, [8, 12]) }] })
  },
}

// Face pull: rope to the face, elbows high and wide, shoulders rotate back.
M.facepull = {
  family: 'row',
  keys: () => rep({ k: 0 }, { k: 1 }, { at: 0.42 }),
  draw(p, pen, c) {
    const hip: V = [47, 54], pulley: V = [93, 25]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(-3), BONE.torso)),
      legs: [{ ankle: A0, up: true }],
      arms: b => {
        const out = add(b.sh, mul(unit(sub(pulley, b.sh)), ARM - 0.6))
        return [{ hand: lerpV(out, add(b.sh, [3.5, -9.5]), p.k), pole: lerpV(add(b.sh, [8, 10]), add(b.sh, [-10, -3]), p.k) }]
      },
    })
    pen.line(c.impl === 'band' ? 'band' : 'cable', o.hands[0], pulley)
    pen.circle('gear', pulley, 2.2)
  },
}

// Pallof press: stand square, press the handle out and resist the cable's pull.
M.pallof = {
  family: 'core',
  keys: () => rep({ k: 0 }, { k: 1 }, { at: 0.4, hold: 0.2 }),
  draw(p, pen, c) {
    const kneel = c.flags.kneel
    const pulley: V = [24, kneel ? 52 : 44]
    pen.line('gearSoft', [24, 26], [24, GY])
    let o: SideOut
    const arms = (b: Solved): ArmIn[] => [{ hand: lerpV(add(b.sh, [6, 10.5]), add(b.sh, [24.8, 5]), p.k), pole: add(b.sh, [2, 14]) }]
    if (kneel) {
      const knee: V = [47, 87.5], hip: V = [47, 70]
      pen.line('body', [30.5, 87], knee)
      o = side(pen, { hip, sh: add(hip, mul(leanV(2), BONE.torso)), arms })
      pen.line('body', o.hip, knee)
    } else {
      const hip: V = c.flags.hinge ? [41, 57] : [47, 54]
      o = side(pen, { hip, sh: add(hip, mul(leanV(c.flags.hinge ? 38 : 2), BONE.torso)), legs: [{ ankle: A0, up: true }], arms })
    }
    pen.line(c.impl === 'band' ? 'band' : 'cable', o.hands[0], pulley)
    pen.circle('gear', pulley, 2.2)
    pen.line('load', add(o.hands[0], [0, -3]), add(o.hands[0], [0, 3]))
  },
}

// ---- CORE ------------------------------------------------------------------

// Forearm plank: one straight line from heels to head; only the breath moves.
M.plank = {
  family: 'core',
  period: 3.4,
  draw(_p, pen, c, ph) {
    const long = c.flags.long
    const elbow: V = long ? [77, 87.2] : [70, 87.2], sh: V = long ? [70, 76.2] : [70, 74.2]
    const ankle: V = [sh[0] - Math.sqrt((LEG + BONE.torso) ** 2 - (85.6 - sh[1]) ** 2), 85.6]
    const hip = add(ankle, mul(unit(sub(sh, ankle)), LEG))
    limb(pen, 'body', hip, ankle, BONE.thigh, 56)
    const breath = 0.7 * Math.sin(2 * Math.PI * ph)
    pen.quad('body', hip, add(lerpV(hip, sh, 0.5), [0, -breath]), sh)
    pen.circle('body', add(sh, mul(unit(sub(sh, hip)), HEAD_OFF)), BONE.head)
    pen.line('body', sh, elbow, add(elbow, [11, 0.4]))
  },
}

// High plank with alternating reach / pull-through / extension.
M.plankreach = {
  family: 'core',
  period: 3.2,
  draw(_p, pen, c, ph) {
    const sh: V = [72, 62.6]
    const ankle: V = [sh[0] - Math.sqrt((LEG + BONE.torso) ** 2 - (85.6 - sh[1]) ** 2), 85.6]
    const hip = add(ankle, mul(unit(sub(sh, ankle)), LEG))
    const support: V = [72.5, 88]
    const reach = (k: number): V => add(lerpV(support, add(sh, [24.6, -3]), k), [0, -6 * Math.sin(Math.PI * k)])
    const kN = half(ph, false), kF = half(ph, true)
    const [eF, hF] = ikPole(sh, reach(kF), BONE.upper, BONE.fore, add(sh, [-8, 8]))
    pen.line('far', sh, eF, hF)
    limb(pen, 'body', hip, ankle, BONE.thigh, 56)
    pen.line('body', hip, sh)
    pen.circle('body', add(sh, mul(unit(sub(sh, hip)), HEAD_OFF)), BONE.head)
    const [eN, hN] = ikPole(sh, reach(kN), BONE.upper, BONE.fore, add(sh, [-8, 8]))
    pen.line('body', sh, eN, hN)
    if (c.impl === 'kettlebell') kettlebell(pen, [62, 82])
  },
}

// Mountain climber / cross-body knee: knees drive to the chest one at a time.
M.climber = {
  family: 'core',
  period: 1.6,
  draw(_p, pen, _c, ph) {
    const sh: V = [72, 62.6]
    const ankle: V = [sh[0] - Math.sqrt((LEG + BONE.torso) ** 2 - (85.6 - sh[1]) ** 2), 85.6]
    const hip = add(ankle, mul(unit(sub(sh, ankle)), LEG))
    const drive: V = [52, 78]
    const kN = half(ph, false), kF = half(ph, true)
    const legT = (k: number): V => lerpV(ankle, drive, k)
    const [kf, af] = ik(hip, legT(kF), BONE.thigh, BONE.shin, KNEE)
    pen.line('far', hip, kf, af, add(af, mul(dirDeg(lerp(56, 30, kF)), BONE.foot)))
    pen.line('body', hip, sh)
    pen.circle('body', add(sh, mul(unit(sub(sh, hip)), HEAD_OFF)), BONE.head)
    const [kn, an] = ik(hip, legT(kN), BONE.thigh, BONE.shin, KNEE)
    pen.line('body', hip, kn, an, add(an, mul(dirDeg(lerp(56, 30, kN)), BONE.foot)))
    pen.line('body', sh, add(sh, [0.2, BONE.upper]), [72.5, 88])
  },
}

// Plank on a fitball: forearms stir small circles (stir the pot) or rock (saw).
M.ballplank = {
  family: 'core',
  period: 3.2,
  draw(_p, pen, c, ph) {
    const ankle: V = [19, 85.6]
    const o: V = c.flags.saw ? [4.5 * Math.sin(2 * Math.PI * ph), 0] : [3.4 * Math.cos(2 * Math.PI * ph), 1.7 * Math.sin(2 * Math.PI * ph)]
    const ball: V = [70 + o[0] * 0.6, 77.6]
    pen.circle('gear', ball, 12)
    const elbow = add([65.9, 66.2], o)
    const shT = add(elbow, [-0.5, -BONE.upper])
    const sh = add(ankle, mul(unit(sub(shT, ankle)), LEG + BONE.torso))
    const hip = add(ankle, mul(unit(sub(sh, ankle)), LEG))
    limb(pen, 'body', hip, ankle, BONE.thigh, 56)
    pen.line('body', hip, sh)
    pen.circle('body', add(sh, mul(unit(sub(sh, hip)), HEAD_OFF)), BONE.head)
    pen.line('body', sh, elbow, add(elbow, [10.5, 0.6]))
  },
}

// Plank saw on sliders: forearms planted, the body slides forward and back.
M.saw = {
  family: 'core',
  period: 2.8,
  draw(_p, pen, _c, ph) {
    const elbow: V = [68, 87.2]
    const a = 20 * Math.sin(2 * Math.PI * ph)
    const sh = add(elbow, mul([-Math.sin(a * RAD), -Math.cos(a * RAD)], BONE.upper))
    const d = dirDeg(-13.5)
    const ankle = sub(sh, mul(d, LEG + BONE.torso))
    const hip = add(ankle, mul(d, LEG))
    pen.rect('gear', ankle[0], 88, 6, 1.6)
    limb(pen, 'body', hip, ankle, BONE.thigh, 56)
    pen.line('body', hip, sh)
    pen.circle('body', add(sh, mul(d, HEAD_OFF)), BONE.head)
    pen.line('body', sh, elbow, add(elbow, [11, 0.4]))
  },
}

// Ab wheel: from kneeling, hips and arms open out together, then roll back.
M.rollout = {
  family: 'core',
  keys: () => rep({ th: 6, ln: 62, wx: 53 }, { th: 56, ln: 86, wx: 89 }, { at: 0.46 }),
  draw(p, pen) {
    const knee: V = [30, 87.5], ankle: V = [13.5, 87]
    const hip = add(knee, mul(leanV(p.th), BONE.thigh))
    const sh = add(hip, mul(leanV(p.ln), BONE.torso))
    const hub: V = [p.wx, 85.4]
    pen.circle('load', hub, 4.6); pen.circle('loadFill', hub, 1.2)
    pen.line('body', ankle, knee, hip, sh)
    pen.circle('body', add(sh, mul(leanV(p.ln), HEAD_OFF)), BONE.head)
    const [e, h] = ikPole(sh, hub, BONE.upper, BONE.fore, add(sh, [-4, 10]))
    pen.line('body', sh, e, h)
  },
}

// Crunch: lower back stays down, the upper back curls up toward the knees.
M.crunch = {
  family: 'core',
  keys: () => rep({ th: 3, bow: 0 }, { th: 31, bow: 3 }, { at: 0.44 }),
  draw(p, pen, c) {
    const hip: V = [54, 85.4]
    const sh = add(hip, mul([-Math.cos(p.th * RAD), -Math.sin(p.th * RAD)], BONE.torso))
    const o = side(pen, {
      hip, sh, bow: p.bow, tilt: 18,
      legs: [{ ankle: [70, AY] }],
      arms: b => [{ hand: add(b.sh, mul(unit(sub([64, 72], b.sh)), ARM - 3)), pole: add(b.sh, [6, -10]) }],
    })
    if (c.impl === 'dumbbell' || c.impl === 'kettlebell') dbEnd(pen, o.hands[0])
  },
}

// Tuck crunch (bolita): legs and torso fold together into a ball.
M.tuck = {
  family: 'core',
  keys: () => rep({ th: 2, bow: 0, ax: 86, ay: 83.6, hx: 7, hy: 84 }, { th: 38, bow: 3.5, ax: 61, ay: 70.5, hx: 59, hy: 67 }, { at: 0.44 }),
  draw(p, pen) {
    const hip: V = [52, 85.5]
    const sh = add(hip, mul([-Math.cos(p.th * RAD), -Math.sin(p.th * RAD)], BONE.torso))
    side(pen, { hip, sh, bow: p.bow, tilt: 14, legs: [{ ankle: [p.ax, p.ay], foot: -60 }], arms: b => [{ hand: [p.hx, p.hy], pole: add(b.sh, [4, -12]) }] })
  },
}

// Bicycle crunch: shoulders stay curled, legs pedal in long alternating reaches.
M.bicycle = {
  family: 'core',
  period: 2.2,
  draw(_p, pen, _c, ph) {
    const hip: V = [52, 85.5]
    const sh = add(hip, mul([-Math.cos(28 * RAD), -Math.sin(28 * RAD)], BONE.torso))
    const ext: V = [84, 77], tuck: V = [60, 69]
    const k = bump(ph)
    side(pen, {
      hip, sh, bow: 2.5, tilt: 16,
      legs: [{ ankle: lerpV(ext, tuck, k), foot: -60 }, { ankle: lerpV(tuck, ext, k), foot: -60, far: true }],
      arms: b => [{ hand: add(b.head, [3, 3]), pole: add(b.sh, [9, -6]) }],
    })
  },
}

// V-up: arms and straight legs rise to meet over the hips.
M.vup = {
  family: 'core',
  keys: () => rep({ th: 1, la: 1 }, { th: 50, la: 52 }, { at: 0.44 }),
  draw(p, pen) {
    const hip: V = [50, 85.5]
    const sh = add(hip, mul([-Math.cos(p.th * RAD), -Math.sin(p.th * RAD)], BONE.torso))
    const ankle = add(hip, mul(dirDeg(-p.la), LEG - 0.4))
    const reachDir = unit(sub(lerpV(add(sh, [-26, 2]), ankle, p.th / 50), sh))
    side(pen, { hip, sh, bow: p.th / 25, legs: [{ ankle, foot: -p.la - 70 }], arms: b => [{ hand: add(b.sh, mul(reachDir, ARM - 0.3)) }] })
  },
}

// Dragon flag: shoulders on the bench, the body lowers as one rigid lever.
M.dragonflag = {
  family: 'core',
  keys: () => [[0, { a: 72 }], [0.08, { a: 72 }], [0.7, { a: 10 }], [0.78, { a: 10 }], [0.97, { a: 72 }], [1, { a: 72 }]],
  draw(p, pen) {
    bench(pen, 8, 58, 70.5)
    const sh: V = [32, 67]
    const d = dirDeg(-p.a)
    const hip = add(sh, mul(d, BONE.torso)), ankle = add(sh, mul(d, BONE.torso + LEG))
    limb(pen, 'body', hip, ankle, BONE.thigh, -p.a - 90)
    pen.line('body', hip, sh)
    pen.circle('body', add(sh, [-HEAD_OFF, 0]), BONE.head)
    const [e, h] = ikPole(sh, [14, 70], BONE.upper, BONE.fore, add(sh, [-8, -11]))
    pen.line('body', sh, e, h)
  },
}

// Scissors / flutter kicks: low back down, straight legs alternate.
M.scissors = {
  family: 'core',
  period: 1.6,
  draw(_p, pen, _c, ph) {
    const sh: V = [30, 85.5], hip: V = [51, 85.5]
    const s = Math.sin(2 * Math.PI * ph)
    const leg = (a: number): V => add(hip, mul(dirDeg(-a), LEG - 0.4))
    side(pen, {
      hip, sh,
      legs: [{ ankle: leg(20 + 11 * s), foot: -110 }, { ankle: leg(20 - 11 * s), foot: -110, far: true }],
      arms: b => [{ hand: [b.sh[0] + 25.2, 87.4], pole: [b.sh[0] + 12, 82] }],
    })
  },
}

// Lying leg raise: straight legs from just off the floor to vertical.
M.legraise = {
  family: 'core',
  keys: () => rep({ a: 6 }, { a: 84 }, { at: 0.44 }),
  draw(p, pen) {
    const sh: V = [30, 85.5], hip: V = [51, 85.5]
    side(pen, { hip, sh, legs: [{ ankle: add(hip, mul(dirDeg(-p.a), LEG - 0.4)), foot: -p.a - 80 }], arms: b => [{ hand: [b.sh[0] + 25.2, 87.4], pole: [b.sh[0] + 12, 82] }] })
  },
}

// Hanging knee raise: hang still, knees drive up to hip height and lower slowly.
M.hangraise = {
  family: 'core',
  ground: false,
  keys: () => rep({ k: 0, ln: 0 }, { k: 1, ln: -6 }, { at: 0.42 }),
  draw(p, pen) {
    const hand: V = [48, 7.5]
    pen.line('gearSoft', [48, 7.5], [86, 7.5]); pen.circle('gear', hand, 2)
    const sh: V = [47.6, 33]
    const hip = sub(sh, mul(leanV(p.ln), BONE.torso))
    const ankle = lerpV(add(hip, [-1, LEG - 1.5]), add(hip, [19, 10]), p.k)
    side(pen, { hip, sh, legs: [{ ankle, foot: lerp(70, 40, p.k) }], arms: () => [{ hand, pole: add(sh, [6, -4]) }] })
  },
}

// Dead bug: back flat, opposite arm and leg lower toward the floor, alternating.
M.deadbug = {
  family: 'core',
  period: 3.6,
  draw(_p, pen, _c, ph) {
    const sh: V = [30, 85.4], hip: V = [51, 85.4]
    const kA = half(ph, false), kB = half(ph, true)
    const arm = (k: number): V => add(sh, mul([-Math.sin(k * 78 * RAD), -Math.cos(k * 78 * RAD)], ARM - 0.3))
    const leg = (k: number): V => lerpV([68, 68], [84.5, 80.5], k)
    side(pen, {
      hip, sh,
      legs: [{ ankle: leg(kB), foot: -80 }, { ankle: leg(kA), foot: -80, far: true }],
      arms: () => [{ hand: arm(kB), far: true }, { hand: arm(kA) }],
    })
  },
}

// Bird dog: from all fours, reach the arm forward and the opposite leg back.
M.birddog = {
  family: 'core',
  period: 3.6,
  draw(_p, pen, _c, ph) {
    const hip: V = [44, 70.1], sh: V = [63.6, 62.6]
    const kA = half(ph, false), kB = half(ph, true)
    const arm = (k: number): V => add(lerpV([64, 88], add(sh, [25, -1]), k), [0, -5 * Math.sin(Math.PI * k)])
    const leg = (k: number): V => add(lerpV([27.5, 87.2], add(hip, [-34, -1]), k), [0, -4 * Math.sin(Math.PI * k)])
    side(pen, {
      hip, sh,
      legs: [{ ankle: leg(kB), foot: 165 }, { ankle: leg(kA), foot: 165, far: true }],
      arms: () => [{ hand: arm(kB), pole: add(sh, [-6, 8]), far: true }, { hand: arm(kA), pole: add(sh, [-6, 8]) }],
    })
  },
}

// Thoracic open book from all fours: one arm sweeps up to the ceiling.
M.openbook = {
  family: 'core',
  keys: () => rep({ k: 0 }, { k: 1 }, { at: 0.46 }),
  draw(p, pen) {
    const hip: V = [44, 70.1], sh: V = [63.6, 62.6]
    const hand = add(lerpV(add(sh, [-7, 20]), add(sh, [-1, -25.2]), p.k), [-8 * Math.sin(Math.PI * p.k), 0])
    side(pen, {
      hip, sh, tilt: -40 * p.k,
      legs: [{ ankle: [27.5, 87.2], foot: 165 }],
      arms: () => [{ hand: [64, 88], pole: add(sh, [-6, 8]), far: true }, { hand, pole: add(sh, [-12, 0]) }],
    })
  },
}

// Hollow / boat hold: a V balanced on the hips, gently rocking.
M.boat = {
  family: 'core',
  period: 3,
  draw(_p, pen, c, ph) {
    const r = 3 * Math.sin(2 * Math.PI * ph)
    const hip: V = [50, 85]
    const sh = add(hip, mul([-Math.cos((40 + r) * RAD), -Math.sin((40 + r) * RAD)], BONE.torso))
    const ankle = add(hip, mul(dirDeg(-(36 - r)), LEG - 0.4))
    const o = side(pen, { hip, sh, bow: 1.5, legs: [{ ankle, foot: -110 }], arms: b => [{ hand: add(b.sh, [24.6, 3]), pole: add(b.sh, [12, -4]) }] })
    if (c.impl === 'dumbbell' || c.impl === 'kettlebell') dbEnd(pen, o.hands[0])
  },
}

// Russian twist, front view: seated V, hands sweep side to side with the ribs.
M.twist = {
  family: 'core',
  period: 2.4,
  ground: true,
  draw(_p, pen, c, ph) {
    const s = Math.sin(2 * Math.PI * ph)
    const chest: V = [50 + 2.5 * s, 60]
    const hipL: V = [45.5, 79], hipR: V = [54.5, 79]
    const kneeL: V = [42.5, 70.5], kneeR: V = [57.5, 70.5]
    pen.line('body', hipL, kneeL, [41, 82], [38, 82.6])
    pen.line('body', hipR, kneeR, [59, 82], [62, 82.6])
    const w = 8 * Math.cos(s * 0.6)
    const shL = add(chest, [-w, 0]), shR = add(chest, [w, 0])
    pen.line('body', hipL, shL, shR, hipR, hipL)
    pen.circle('body', add(chest, [2 * s, -HEAD_OFF - 0.6]), BONE.head)
    const hand: V = [50 + 15 * s, 71]
    for (const [S, k] of [[shL, -1], [shR, 1]] as const) {
      const [e, h] = ikPole(S, add(hand, [k * 1.8, 0]), BONE.upper, BONE.fore, add(S, [k * 12, 10]))
      pen.line('body', S, e, h)
    }
    if (c.impl === 'kettlebell') kettlebell(pen, hand)
    else if (c.impl !== 'bodyweight') pen.circle('load', hand, 3.6)
  },
}

// Halo: a plate circles the head, elbows bend around it.
M.halo = {
  family: 'general',
  period: 3.2,
  draw(_p, pen, _c, ph) {
    const chest: V = [50, 33], head: V = [50, 33 - HEAD_OFF - 0.6]
    const a = 2 * Math.PI * ph
    const hand: V = [50 + 11 * Math.sin(a), head[1] + 5 + 4.5 * Math.cos(a)]
    front(pen, {
      pelvis: [50, 54], chest,
      legs: [{ ankle: [45, AY] }, { ankle: [55, AY] }],
      arms: [{ hand: add(hand, [-1.8, 0]), pole: [30, 40] }, { hand: add(hand, [1.8, 0]), pole: [70, 40] }],
    })
    pen.circle('load', hand, 4.6); pen.circle('loadFill', hand, 1.2)
  },
}

// Ball slam: reach tall, then hinge and throw the ball into the floor.
M.slam = {
  family: 'general',
  period: 2.4,
  keys: () => {
    const A = { hx: 46.5, hy: 56.5, ln: -6, ar: 162 }, B = { hx: 38.5, hy: 69, ln: 58, ar: 30 }
    return [[0, A], [0.2, A], [0.34, B], [0.5, B], [0.86, A], [1, A]]
  },
  draw(p, pen) {
    const hip: V = [p.hx, p.hy]
    const o = side(pen, {
      hip, sh: add(hip, mul(leanV(p.ln), BONE.torso)),
      legs: [{ ankle: A0, up: true }],
      arms: b => [{ hand: add(b.sh, mul(swingV(p.ar), ARM - 0.3)) }],
    })
    pen.circle('load', add(o.hands[0], mul(swingV(p.ar), 4.6)), 4.6)
  },
}

// ---- MOBILITY --------------------------------------------------------------

// Half-kneeling ankle rock (knee over toes) or hip-flexor stretch (hips forward).
M.halfkneel = {
  family: 'general',
  period: 3.4,
  keys: c => c.flags.hipflex
    ? rep({ hx: 38, hy: 71, ln: 2, ar: 0 }, { hx: 43.5, hy: 72.6, ln: -8, ar: 1 })
    : rep({ hx: 39, hy: 70.5, ln: 8, ar: 0 }, { hx: 43, hy: 72.6, ln: 14, ar: 0 }),
  draw(p, pen, c) {
    const rk: V = [34, 87.6]
    const hip: V = [p.hx, p.hy]
    const fa: V = c.flags.hipflex ? [62, AY] : [52, AY]
    pen.line('far', hip, rk, [17.5, 87.2], [12.5, 89.3])
    side(pen, {
      hip, sh: add(hip, mul(leanV(p.ln), BONE.torso)),
      legs: [{ ankle: fa }],
      arms: b => c.flags.hipflex
        ? [{ hand: lerpV(add(b.hip, [3, -2]), add(b.sh, [3, -25.2]), p.ar), pole: add(b.sh, [-8, 4]) }]
        : [{ hand: add(b.hip, [16, -4]), pole: add(b.sh, [4, 14]) }],
    })
  },
}

// Thoracic extension over a foam roller: shoulders drop back over it, hips stay down.
M.roller = {
  family: 'general',
  keys: () => rep({ th: 14, bow: 0, t: 18 }, { th: 6, bow: -3, t: -22 }, { at: 0.46 }),
  draw(p, pen) {
    pen.circle('gear', [36, 84.4], 5.6)
    const hip: V = [55, 85.3]
    const sh = add(hip, mul([-Math.cos(p.th * RAD), -Math.sin(p.th * RAD)], BONE.torso))
    side(pen, { hip, sh, bow: p.bow, tilt: p.t, legs: [{ ankle: [70, AY] }], arms: b => [{ hand: add(b.head, [3.5, -1]), pole: add(b.sh, [6, -10]) }] })
  },
}

// Shoulder pass-through with a band or stick: straight arms from hips, over, behind.
M.dislocate = {
  family: 'general',
  period: 3.8,
  keys: () => [[0, { a: 12 }], [0.06, { a: 12 }], [0.3, { a: 180 }], [0.48, { a: 318 }], [0.56, { a: 318 }], [0.74, { a: 180 }], [0.96, { a: 12 }], [1, { a: 12 }]],
  draw(p, pen) {
    const hip: V = [47, 53.8]
    const o = side(pen, { hip, sh: add(hip, mul(leanV(0), BONE.torso)), legs: [{ ankle: A0, up: true }], arms: b => [{ hand: add(b.sh, mul(swingV(p.a), ARM - 0.3)) }] })
    pen.circle('loadFill', o.hands[0], 1.8)
  },
}

// Fallback: stands tall holding the load, breathing.
M.generic = {
  family: 'general',
  period: 3.4,
  draw(_p, pen, c, ph) {
    const hip: V = [47, 53.8]
    const sh = add(hip, [0, -BONE.torso - 0.5 * Math.sin(2 * Math.PI * ph)])
    const o = side(pen, { hip, sh, legs: [{ ankle: A0, up: true }], arms: b => hangArms({ ...c, impl: c.impl === 'barbell' ? 'dumbbell' : c.impl }, b) })
    if (c.impl !== 'bodyweight') hangLoad(pen, { ...c, impl: c.impl === 'barbell' ? 'dumbbell' : c.impl }, o)
  },
}

export const MOTIONS = M

// ---------------------------------------------------------------- name → motion

// Order matters: the first rule that matches wins, so specific names
// (mobility drills, single-arm rows, bench vs incline…) come before the
// catch-alls. Patterns run on deburred, lower-case names.
const RULES: Array<[RegExp, string]> = [
  // mobility first: their names contain "hombro", "cadera", "rotación"…
  [/tobillo/, 'halfkneel'],
  [/torac.*rol|rol.*torac|foam|rodillo/, 'roller'],
  [/rot\.? ?torac|rotacion torac|open ?book/, 'openbook'],
  [/movilidad (de )?hombro|mov\.? (de )?hombro|dislocac|baston/, 'dislocate'],
  [/flex(or(es)?)? (de )?cadera|mov\.? (de )?cadera|movilidad (de )?cadera/, 'hipflex'],
  [/rot\.? ?ext|rotacion ext|rotador/, 'extrot'],
  // core
  [/batir|olla|stir/, 'stirpot'],
  [/sierra|\bsaw\b/, 'saw'],
  [/rueda|ruedita|rollout|ab ?wheel/, 'rollout'],
  [/pall ?off|pallof/, 'pallof'],
  [/bicho muerto|dead ?bug/, 'deadbug'],
  [/bird ?dog/, 'birddog'],
  [/dragon/, 'dragonflag'],
  [/tijera|scissor|flutter/, 'scissors'],
  [/barquito|hollow|\bboat\b/, 'boat'],
  [/russian|oblicuo|rotacion|twist/, 'twist'],
  [/\bbici|bicycle/, 'bicycle'],
  [/bolita|agrupad|tuck/, 'tuck'],
  [/mano pie|v ?up|navaja|sit ?up/, 'vup'],
  [/inferiores|elevacion(es)? de piernas|leg raise|rodillas al pecho/, 'legraise'],
  [/encogimiento.*(hombro|trapecio)|shrug/, 'shrug'],
  [/abdominal|crunch|encogimiento|\babdo|\babs\b|volante/, 'crunch'],
  [/walk ?out|inchworm|gusano/, 'walkout'],
  [/(curl|bicep).*(spider|spaider)|(spider|spaider).*(curl|bicep)/, 'spidercurl'],
  [/rod(illa|\.)? ?cruzad|escalador|climber|spider|spaider/, 'climber'],
  [/plancha.*(alternad|extension|traslado|toque|tap)|extensiones en plancha|plank (tap|reach)/, 'plankreach'],
  [/plancha|plank|\bcore\b|isometri/, 'plank'],
  // legs
  [/patada.*(glut|cadera)|(glut|cadera).*patada/, 'bridge'],
  [/hip ?thrust.*suelo|puente|glute ?bridge|elevacion(es)? de cadera/, 'bridge'],
  [/hip ?thrust|empuje de cadera/, 'hipthrust'],
  [/nordic|ghd|glute ?ham/, 'nordic'],
  [/reverse ?hyper|hiper ?invers/, 'revhyper'],
  [/isquio|femoral|leg curl/, 'hamcurl'],
  [/cuadricep|sill?on/, 'legext'],
  [/prensa|leg press/, 'legpress'],
  [/swing/, 'swing'],
  [/sumo/, 'sumo'],
  [/(rdl|peso muerto|rumano).*(1 ?pie|1 ?pierna|una pierna|unilateral)|(1 ?pie|una pierna).*(rdl|peso muerto)/, 'sldl'],
  [/buenos dias|good ?morning/, 'goodmorning'],
  [/\brdl\b|rumano|romanian|stiff/, 'rdl'],
  [/peso muerto|deadlift|\bhex\b|bisagra/, 'deadlift'],
  [/incorporacion/, 'sitstand'],
  [/subida|step ?(up|down)|escalon/, 'stepup'],
  [/bulgar/, 'bulgarian'],
  [/(estocada|zancada|desplante|lunge).*(atras|revers|camin|walking)/, 'lungeback'],
  [/estocada|zancada|desplante|lunge|split|hadfi?el/, 'lunge'],
  [/cosaco|cossack/, 'cossack'],
  [/sentadilla abierta|deficit/, 'sumo'],
  [/sentadilla|squat|sissy|hack|zercher/, 'squat'],
  [/pasos|band ?walk|monster|lateral(es)? (con )?mini/, 'bandwalk'],
  [/marcha/, 'march'],
  [/granjero|farmer|caminata|carry|maleta|suitcase/, 'carry'],
  // pull
  [/dominada|pull ?up|chin ?up/, 'pullup'],
  [/jalon|pull ?down/, 'pulldown'],
  [/pull ?over/, 'pullover'],
  [/pull ?apart|retraccion|escapula|iso ?hold/, 'pullapart'],
  [/face ?pull|traccion|tracciones|traiciones|remo alto/, 'facepull'],
  [/remo (erguid|al menton)|menton|upright/, 'upright'],
  [/pajaro|reverse fly|vuelos? posterior/, 'reversefly'],
  [/remo.*(trx|invertid|australian)|invertid/, 'invrow'],
  [/gorila|gorilla/, 'gorilla'],
  [/helms|seal|pecho apoyado/, 'sealrow'],
  [/remo.*(polea|sentad|cable|\b1 ?b\b)|polea.*remo/, 'cablerow'],
  [/remo.*banda|banda.*remo/, 'bandrow'],
  [/remo.*(1 ?brazo|un brazo|unilateral|serrucho)|serrucho/, 'row1'],
  [/remo|\brow\b/, 'row'],
  // arms
  [/(curl|bicep).*inclinad|inclinad.*curl/, 'inclinecurl'],
  [/curl|bicep|martillo|zottman/, 'curl'],
  [/patada|kick ?back/, 'kickback'],
  [/tras ?nuca|tricep.*(trx|copa|sobre la cabeza|overhead)|overhead ext/, 'ohext'],
  [/frances|rompecraneo|skull/, 'skull'],
  [/fondo.*(tricep|banco)|tricep.*fondo/, 'benchdip'],
  [/fondo|\bdips?\b|paralela/, 'dip'],
  [/tricep|pushdown|polea alta|extension de codo/, 'pushdown'],
  // push
  [/flexion|push ?up|lagartija/, 'pushup'],
  [/push ?press|envion/, 'pushpress'],
  [/arnold/, 'arnold'],
  [/cuban|cubano/, 'cuban'],
  [/vuelo|lateral raise|elevacion(es)? lateral/, 'lateral'],
  [/apertura|\bfly\b|mariposa|pec ?deck|cruce/, 'fly'],
  [/hammer|maquina|empuje/, 'machinepress'],
  [/floor ?press|press (de |en el )?suelo/, 'floorpress'],
  [/press.*(1 ?brazo|\b1 ?b\b|unilateral|una mano)/, 'dbpress'],
  [/press (militar|de hombros?|hombros?|parado|kodama|z\b)|kodama|militar|overhead|hombro/, 'overhead'],
  [/inclinad|incline/, 'incline'],
  [/press|banca|bench|pecho/, 'bench'],
  [/halo/, 'halo'],
  [/lanzamiento|slam|wall ?ball|balon medicinal/, 'slam'],
]

// Rule keys that are a motion + flags rather than their own motion.
const ALIAS: Record<string, [string, Record<string, boolean>]> = {
  stirpot: ['ballplank', {}],
  hipflex: ['halfkneel', { hipflex: true }],
  march: ['carry', { march: true }],
  pushpress: ['overhead', { push: true }],
  floorpress: ['bench', { floor: true }],
  incline: ['bench', { incline: true }],
}

const PATTERN_FALLBACK: Record<MovementPattern, string> = {
  squat: 'squat', hinge: 'deadlift', push: 'bench', pull: 'row', core: 'plank', carry: 'carry', other: 'generic',
}

/** Rule key for a name (before aliasing). Kept as the stable public classifier. */
export function pickMove(name: string, pattern: MovementPattern): string {
  const s = deburr(name)
  for (const [re, key] of RULES) if (re.test(s)) return key
  return PATTERN_FALLBACK[pattern] ?? 'generic'
}

/** Implement as the LOAD MATH sees it (records add a bar for 'barbell'). Do not widen casually. */
export function detectImpl(name: string): Impl {
  const s = deburr(name)
  // coaches abbreviate and misspell dumbbells: "MC", "Manc", "Macuernas", "Manuernas"
  if (/mancuerna|macuerna|manuerna|\bmanc\b|\bmc\b|dumbbell|\bdb\b|martillo/.test(s)) return 'dumbbell'
  if (/\bkb\b|kettlebell|rusa|pesa rusa|goblet/.test(s)) return 'kettlebell'
  if (/polea|cable|soga|cruce/.test(s)) return 'cable'
  if (/banda|band\b|gomas?/.test(s)) return 'band'
  if (/dominada|pull ?up|chin ?up|flexion|fondo|plancha|abdominal|colgad|pc\b|peso corporal|libre|olla|batir|rueda/.test(s)) return 'bodyweight'
  return 'barbell'
}

/** Implement as the DRAWING sees it: same as detectImpl plus visual-only cues. */
function drawImpl(name: string, move: string): Impl {
  const s = deburr(name)
  const base = detectImpl(name)
  if (/kbs?\b|kb'?s|kettlebell/.test(s)) return 'kettlebell'
  if (base === 'barbell' && /copa|goblet/.test(s)) return 'kettlebell'
  if (base === 'barbell' && move === 'sumo' && !/barra|\bbar\b|peso muerto|deadlift/.test(s)) return 'kettlebell'
  if (base === 'barbell' && ['lateral', 'cuban', 'reversefly', 'fly', 'arnold', 'dbpress', 'kickback', 'row1', 'gorilla', 'spidercurl', 'inclinecurl', 'sldl', 'carry'].includes(move) && !/barra|\bbar\b/.test(s)) return 'dumbbell'
  if (base === 'barbell' && /\btrx\b|anilla|fitball|\bfb\b|pelota|carrito|desliz|slider|disco|sin kg|solas?\b/.test(s)) return /disco/.test(s) ? 'dumbbell' : 'bodyweight'
  // movements that are bodyweight unless a load is named
  const bwFirst = ['lunge', 'bulgarian', 'lungeback', 'pushup', 'dip', 'benchdip', 'pullup', 'invrow', 'plank', 'plankreach', 'climber', 'ballplank', 'saw', 'rollout', 'crunch', 'tuck', 'bicycle', 'vup', 'dragonflag', 'scissors', 'legraise', 'hangraise', 'deadbug', 'birddog', 'openbook', 'boat', 'walkout', 'nordic', 'revhyper', 'hamcurl', 'bridge', 'halfkneel', 'roller', 'cossack', 'bandwalk', 'stepup', 'sitstand', 'legext', 'legpress', 'machinepress']
  if (base === 'barbell' && bwFirst.includes(move) && !/barra|\bbar\b|ssb|hex|trap/.test(s)) return 'bodyweight'
  if (base === 'bodyweight' && /\bkg\b|\d+ ?kg/.test(s) && (move === 'boat' || move === 'crunch' || move === 'twist')) return 'dumbbell'
  return base
}

export interface Plan { move: string; motion: Motion; ctx: Ctx; keys: Key[] | null; period: number }

export function planFor(name: string, pattern: MovementPattern): Plan {
  const s = deburr(name)
  const key = pickMove(name, pattern)
  let [move, flags] = ALIAS[key] ?? [key, {}]
  flags = { ...flags }
  if (move === 'legraise' && /colgad|barra|dominada|paralela/.test(s)) move = 'hangraise'
  const impl0 = drawImpl(name, move)
  const uniArm = /\b1 ?(b|brazo|mano)\b|un brazo|una mano|unilateral/.test(s)
  const uniLeg = /\b1 ?(pie|pierna)\b|un pie|una pierna|unipodal/.test(s)
  const alt = /\balt\b|alternad|alternativ/.test(s)
  if (move === 'overhead' && (impl0 === 'dumbbell' || impl0 === 'kettlebell') && !/\bz\b|sentad/.test(s)) move = 'dbpress'
  if (move === 'overhead' && (uniArm || alt)) move = 'dbpress'
  if (move === 'saw' && /fitball|\bfb\b|pelota/.test(s)) { move = 'ballplank'; flags.saw = true }
  if (move === 'squat') {
    if (/banco|cajon|\bbox\b|silla/.test(s)) flags.box = true
    if (/frontal|front|zercher/.test(s)) flags.front = true
    if (/pared|fit-?ball|pelota/.test(s)) flags.wall = true
  }
  if (move === 'lunge' && /frontal|front/.test(s)) flags.front = true
  if (move === 'bench' && /larsen/.test(s)) flags.larsen = true
  if (move === 'sealrow' && /helms|inclinad/.test(s)) flags.incline = true
  if ((move === 'pushup' || move === 'pallof') && /rodilla|arrodillad/.test(s)) flags.kneel = true
  if (move === 'pallof' && /bisagra/.test(s)) flags.hinge = true
  if (move === 'overhead' && /\bz\b|sentad/.test(s)) flags.seated = true
  if (move === 'pullup') {
    if (/anilla|ring/.test(s)) flags.rings = true
    if (/cajon|banco|\bbox\b/.test(s)) flags.box = true
    if (/\biso\b|isometr/.test(s)) flags.iso = true
  }
  if (move === 'pullapart' && /\biso\b|hold/.test(s)) flags.iso = true
  if (move === 'swing' && /american/.test(s)) flags.americano = true
  if (move === 'hamcurl' && /fitball|\bfb\b|pelota/.test(s)) flags.fitball = true
  if (move === 'plank' && /palanca|larga|long/.test(s)) flags.long = true
  const motion = M[move] ?? M.generic
  const impl: Impl = impl0
  const ctx: Ctx = { impl, uniArm, uniLeg, alt, flags }
  const keys = motion.keys ? motion.keys(ctx) : null
  let period = motion.period ?? 2.8
  if (/excentric|lento|tempo|3-?2-?0/.test(s)) period *= 1.35
  return { move: M[move] ? move : 'generic', motion, ctx, keys, period }
}

/** Every primitive of one frame. `t` is the cycle position in [0, 1). */
export function frame(plan: Plan, t: number, festive = false): Prim[] {
  const pen = new Pen()
  if (plan.motion.ground !== false) floor(pen)
  const p = plan.keys ? sample(plan.keys, t) : {}
  plan.motion.draw(p, pen, plan.ctx, t)
  if (festive) dressUp(pen)
  return pen.out
}

// ---- Christmas dress-up -------------------------------------------------------
// Appended AFTER the figure, in a FIXED number of slots (3 for the hat, 3 per plate
// for two plates), so the animation loop can keep updating paths by index: an unused
// slot draws an empty path.
const EMPTY = 'M0,0'
const FESTIVE_PLATES = 2

function dressUp(pen: Pen) {
  const head = pen.heads[0]
  if (head) {
    // "up" for the hat = from the neck (the body point closest to one head-offset away) to the head
    let best: V | null = null, bd = Infinity
    for (const q of pen.bodyPts) {
      const dist = Math.hypot(head[0] - q[0], head[1] - q[1])
      const d = Math.abs(dist - HEAD_OFF)
      if (dist > 4 && dist < 11 && d < bd) { bd = d; best = q }
    }
    const u = best ? unit(sub(head, best)) : [0, -1] as V
    // the tip flops back, behind the head (figures face right)
    const b: V = [u[1], -u[0]]
    const r = BONE.head
    const at = (ku: number, kb: number): V => add(head, add(mul(u, r * ku), mul(b, r * kb)))
    const L = at(0.42, 1.05), R = at(0.42, -1.05)
    const tip = at(2.05, 1.55)
    pen.path('hat', `M${pt(L)}Q${pt(at(1.75, 1.05))} ${pt(tip)}Q${pt(at(1.75, -0.35))} ${pt(R)}Z`)
    pen.line('hatTrim', at(0.38, 1.2), at(0.38, -1.2))
    pen.circle('pom', tip, 1.55)
  } else {
    for (let i = 0; i < 3; i++) pen.path('hat', EMPTY)
  }
  for (let i = 0; i < FESTIVE_PLATES; i++) {
    const pl = pen.plates[i]
    if (!pl) { pen.path('bauble', EMPTY); pen.path('baubleHi', EMPTY); pen.path('cap', EMPTY); continue }
    const { c, r } = pl
    pen.circle('bauble', c, r - 0.9)
    pen.path('baubleHi', `M${pt([c[0] - r * 0.62, c[1] - r * 0.05])}Q${pt([c[0] - r * 0.6, c[1] - r * 0.62])} ${pt([c[0] - r * 0.05, c[1] - r * 0.66])}`)
    // cap + hanging loop on top of the plate
    const top = c[1] - r
    pen.path('cap', `M${pt([c[0] - 1.6, top - 0.2])}L${pt([c[0] - 1.6, top - 2])}L${pt([c[0] + 1.6, top - 2])}L${pt([c[0] + 1.6, top - 0.2])}`
      + `M${pt([c[0] - 0.9, top - 2])}Q${pt([c[0], top - 4.6])} ${pt([c[0] + 0.9, top - 2])}`)
  }
}

/** The cycle position that best shows the working position (for reduced motion). */
export function stillFrameT(plan: Plan): number {
  if (!plan.keys) return 0.25
  let best = 0, bt = 0.5
  plan.keys.forEach(([t], i) => { if (i > 0 && i < plan.keys!.length - 1 && t > best && t < 0.7) { best = t; bt = t } })
  return bt
}

const FAMILY: Record<string, Family> = Object.fromEntries(Object.entries(M).map(([k, m]) => [k, m.family]))
/** Coach-tip family for a classified move key (aliases resolved). */
export function tipFamily(key: string): Family {
  const move = ALIAS[key]?.[0] ?? key
  return FAMILY[move] ?? 'general'
}
