// The five FORCE share images, drawn on one 1080×1920 canvas renderer. The app
// shows the PNG this produces as the preview, so preview and shared image are
// the same pixels by construction.

import emblemUrl from '../../assets/logo/emblem_gold_t.png'
import wordmarkUrl from '../../assets/logo/wordmark_white_t.png'
import type { ShareData } from './types'
import { TIER_LABEL } from '../medals'
import { yearGrid, MONTHS } from '../yearRecap'
import {
  W, H, M, CW, C, a, font, plain, fitSize, ellipsize, spaced, wrapLines, rrect, hairline, foil,
  icon, stage, header, footer, kicker, statRow, signature, medal, plates, dateStamp, loadImg,
  fontsReady, ease, seg, FOOTER_TOP, photoStage, garland, type Ctx, type IconName,
} from './canvas'
import { fiestas } from '../fiestas'

const CONTENT_TOP = 430
const CONTENT_BOTTOM = FOOTER_TOP - 40
const es = (n: number) => n.toLocaleString('es-AR')
const first = (name: string) => name.trim().split(/\s+/)[0] ?? ''

type Logos = { emblem?: HTMLImageElement; wordmark?: HTMLImageElement }
async function logos(): Promise<Logos> {
  const [emblem, wordmark] = await Promise.all([loadImg(emblemUrl).catch(() => undefined), loadImg(wordmarkUrl).catch(() => undefined)])
  return { emblem, wordmark }
}

// ---- vertical flow ---------------------------------------------------------
// Blocks are measured before anything is drawn. Optional blocks drop out
// (highest `drop` first) until the stack fits the safe zone, then the slack is
// shared as even gaps — nothing overlaps, nothing runs into the footer.
interface Block { h: number; draw: (y: number) => void; drop?: number }
function flow(blocks: Block[], top = CONTENT_TOP, bottom = CONTENT_BOTTOM, minGap = 30, maxGap = 76) {
  const live = [...blocks]
  const avail = bottom - top
  const need = () => live.reduce((s, b) => s + b.h, 0) + minGap * Math.max(0, live.length - 1)
  while (need() > avail) {
    const cand = live.filter((b) => b.drop).sort((p, q) => (q.drop ?? 0) - (p.drop ?? 0))[0]
    if (!cand) break
    live.splice(live.indexOf(cand), 1)
  }
  const sum = live.reduce((s, b) => s + b.h, 0)
  const gap = live.length > 1 ? Math.min(maxGap, Math.max(minGap, (avail - sum) / (live.length - 1))) : 0
  const total = sum + gap * Math.max(0, live.length - 1)
  let y = top + Math.max(0, (avail - total) * 0.4)
  for (const b of live) { b.draw(y); y += b.h + gap }
}

function kickerBlock(x: Ctx, text: string, ic?: IconName, color?: string): Block {
  return { h: 40, draw: (y) => kicker(x, text, y + 20, ic, color) }
}

/** A big headline that fits one line, or wraps to two at a smaller size. */
function headline(x: Ctx, text: string, opts: { max: number; min: number; color: string | ((y: number, s: number) => string | CanvasGradient); align?: 'left' | 'center' }): Block {
  const s1 = fitSize(x, text, 900, opts.max, opts.min, CW)
  x.font = font(900, s1)
  const fits = x.measureText(text).width <= CW
  const size = fits ? s1 : Math.max(opts.min, Math.round(opts.max * 0.72))
  x.font = font(900, size)
  const lines = fits ? [text] : wrapLines(x, text, CW, 2)
  const lh = size * 1.02
  return {
    h: lh * lines.length,
    draw: (y) => {
      x.font = font(900, size); x.textBaseline = 'alphabetic'
      x.textAlign = opts.align === 'center' ? 'center' : 'left'
      lines.forEach((ln, i) => {
        const base = y + lh * i + size * 0.8
        x.fillStyle = typeof opts.color === 'string' ? opts.color : opts.color(base - size * 0.8, size)
        x.fillText(ln, opts.align === 'center' ? W / 2 : M, base)
      })
      x.textAlign = 'left'
    },
  }
}

function lineBlock(x: Ctx, text: string, f: string, color: string, opts: { align?: 'left' | 'center'; maxLines?: number; lh?: number } = {}): Block {
  x.font = f
  const lines = wrapLines(x, text, CW, opts.maxLines ?? 1)
  const size = parseInt(f.replace(/^\D*\d{3}\s/, ''), 10) || 30
  const lh = opts.lh ?? size * 1.35
  return {
    h: lh * lines.length,
    draw: (y) => {
      x.font = f; x.fillStyle = color; x.textBaseline = 'alphabetic'
      x.textAlign = opts.align === 'center' ? 'center' : 'left'
      lines.forEach((ln, i) => x.fillText(ln, opts.align === 'center' ? W / 2 : M, y + lh * i + size * 0.95))
      x.textAlign = 'left'
    },
  }
}

// ---- kinds -----------------------------------------------------------------

function drawFinish(x: Ctx, d: ShareData) {
  const blocks: Block[] = []
  blocks.push(kickerBlock(x, `${d.dayLabel ?? 'Entreno'} · Semana ${d.week ?? '—'} · completado`, 'check'))
  const nm = first(d.name)
  const greet = `¡Bien ahí, ${nm}!`
  const gs = fitSize(x, greet, 900, 104, 60, CW)
  blocks.push({
    h: gs * 1.05,
    draw: (y) => {
      x.font = font(900, gs); x.textBaseline = 'alphabetic'
      const pre = '¡Bien ahí, '
      x.fillStyle = C.bone; x.fillText(pre, M, y + gs * 0.82)
      const pw = x.measureText(pre).width
      x.fillStyle = foil(x, y, y + gs); x.fillText(`${nm}!`, M + pw, y + gs * 0.82)
    },
  })
  if (d.totalKg && d.totalKg > 0) {
    const v = es(d.totalKg)
    const vs = fitSize(x, v, 900, 190, 110, CW - 170)
    blocks.push({
      h: vs * 0.86 + 52,
      draw: (y) => {
        x.font = font(900, vs); x.fillStyle = foil(x, y, y + vs * 0.8); x.textBaseline = 'alphabetic'
        x.fillText(v, M - vs * 0.04, y + vs * 0.76)
        const vw = x.measureText(v).width
        x.font = font(900, vs * 0.3); x.fillStyle = C.bone
        x.fillText('kg', M + vw + 14, y + vs * 0.76)
        x.font = font(700, 24); x.fillStyle = a(C.bone, 0.5)
        spaced(x, 'MOVIDOS HOY', M, y + vs * 0.86 + 40, 6)
      },
    })
  }
  const cells: Array<[string, string]> = [[String(d.series ?? '—'), 'series']]
  cells.push([String(d.streak ?? 0), d.streak === 1 ? 'semana seguida' : 'semanas seguidas'])
  if (d.durationMin && d.durationMin > 0) cells.push([`${d.durationMin}′`, 'en sala'])
  blocks.push({ h: 150, draw: (y) => statRow(x, y, cells) })
  if (d.signature && d.signature.length > 1) {
    const sig = d.signature
    blocks.push({
      h: 168, drop: 2,
      draw: (y) => {
        x.font = font(700, 22); x.fillStyle = a(C.bone, 0.5); x.textBaseline = 'alphabetic'
        spaced(x, 'LA FIRMA DE TU SESIÓN', M, y + 22, 6)
        signature(x, sig, M, y + 44, CW, 124)
      },
    })
  }
  const rows = (d.bigOnes ?? []).slice(0, 3)
  if (rows.length) {
    blocks.push({
      h: rows.length * 74, drop: 1,
      draw: (y) => rows.forEach((b, i) => {
        const ry = y + i * 74
        hairline(x, M, ry, W - M, a(C.bone, 0.1))
        x.textBaseline = 'middle'
        const mid = ry + 37
        x.font = font(800, 34)
        const det = plain(b.detail)
        const dw = x.measureText(det).width
        let nx = M
        if (b.record) { icon(x, 'trophy', M + 16, mid, 32, C.gold, 2.2); nx += 46 }
        x.fillStyle = C.bone; x.font = font(700, 34)
        x.fillText(ellipsize(x, plain(b.name), W - M - nx - dw - 28), nx, mid)
        x.font = font(800, 34); x.fillStyle = b.record ? C.pale : C.gold; x.textAlign = 'right'
        x.fillText(det, W - M, mid)
        x.textAlign = 'left'; x.textBaseline = 'alphabetic'
      }),
    })
  }
  if (d.quote) blocks.push({ ...lineBlock(x, `“${plain(d.quote)}”`, font(500, 34, true), a(C.bone, 0.72), { maxLines: 3, lh: 48 }), drop: 3 })
  flow(blocks, CONTENT_TOP, CONTENT_BOTTOM, 26, 70)
}

function splitLoad(t: string): { num: string; rest: string } | null {
  const m = /^\s*([\d.,]+)\s*kg\b\s*(.*)$/i.exec(t)
  return m ? { num: m[1], rest: m[2].trim() } : null
}

function drawRecord(x: Ctx, d: ShareData) {
  plates(x, W + 60, 980, 560)
  const blocks: Block[] = []
  blocks.push(kickerBlock(x, 'Récord personal', 'trophy'))
  blocks.push(headline(x, (d.lift ?? '').toUpperCase(), { max: 112, min: 64, color: C.bone }))
  const load = splitLoad(plain(d.thresholdText ?? ''))
  if (load) {
    const ns = fitSize(x, load.num, 900, 340, 160, CW - 220)
    blocks.push({
      h: ns * 0.74 + (load.rest ? 78 : 0),
      draw: (y) => {
        x.font = font(900, ns); x.fillStyle = foil(x, y, y + ns * 0.74); x.textBaseline = 'alphabetic'
        x.fillText(load.num, M - ns * 0.04, y + ns * 0.72)
        const nw = x.measureText(load.num).width
        x.font = font(900, ns * 0.3); x.fillStyle = C.bone; x.fillText('kg', M + nw + 12, y + ns * 0.72)
        if (load.rest) {
          x.font = font(700, 56); x.fillStyle = a(C.bone, 0.85)
          x.fillText(load.rest.replace(/^x\s*/i, '× '), M, y + ns * 0.74 + 70)
        }
      },
    })
  } else {
    blocks.push(headline(x, plain(d.thresholdText ?? ''), { max: 150, min: 72, color: (y, s) => foil(x, y, y + s) }))
  }
  if (d.prevText) {
    blocks.push({
      h: 64, drop: 2,
      draw: (y) => {
        hairline(x, M, y, M + 120, a(C.gold, 0.5))
        x.font = font(600, 34); x.fillStyle = a(C.bone, 0.6); x.textBaseline = 'alphabetic'
        x.fillText(ellipsize(x, plain(d.prevText!), CW), M, y + 52)
      },
    })
  }
  blocks.push(personBlock(x, d, 1))
  flow(blocks)
}

/** "Mati · Categoría 71–83" */
function personBlock(x: Ctx, d: ShareData, drop?: number, align: 'left' | 'center' = 'left'): Block {
  return {
    h: 56, drop,
    draw: (y) => {
      const nm = first(d.name)
      const cat = d.category ? `Categoría ${d.category.replace(/^Categoría\s*/i, '')}` : ''
      x.textBaseline = 'alphabetic'
      x.font = font(800, 46)
      const nw = x.measureText(nm).width
      x.font = font(600, 30)
      const cw = cat ? x.measureText(`  ·  ${cat}`).width : 0
      let X = align === 'center' ? W / 2 - (nw + cw) / 2 : M
      x.font = font(800, 46); x.fillStyle = C.bone; x.fillText(nm, X, y + 44)
      X += nw
      if (cat) { x.font = font(600, 30); x.fillStyle = a(C.gold, 0.85); x.fillText(`  ·  ${cat}`, X, y + 44) }
    },
  }
}

function medalIcon(d: ShareData): IconName {
  if (d.lift === 'Racha') return 'flame'
  if (d.lift === 'Entrenamientos') return 'calendar'
  return 'dumbbell'
}
const TIER_TEXT: Record<string, string> = { bronce: '#e0a06a', plata: '#dfe2e7', oro: C.gold, platino: '#cfe0ea' }

function drawMedal(x: Ctx, d: ShareData) {
  const blocks: Block[] = []
  blocks.push(kickerBlock(x, 'Nueva medalla', 'sparkle'))
  blocks.push({ h: 500, draw: (y) => medal(x, W / 2, y + 250, 220, d.tier, medalIcon(d)) })
  if (d.tier) {
    blocks.push({
      h: 38,
      draw: (y) => { x.font = font(900, 34); x.fillStyle = TIER_TEXT[d.tier!] ?? C.gold; x.textBaseline = 'alphabetic'; spaced(x, TIER_LABEL[d.tier!].toUpperCase(), W / 2, y + 34, 14, 'center') },
    })
  }
  blocks.push(headline(x, (d.lift ?? '').toUpperCase(), { max: 100, min: 60, color: C.bone, align: 'center' }))
  blocks.push(headline(x, plain(d.thresholdText ?? ''), { max: 76, min: 44, color: (y, s) => foil(x, y, y + s), align: 'center' }))
  if (d.category) blocks.push(personBlock(x, d, 2, 'center'))
  if (d.nextText) blocks.push({ ...lineBlock(x, `Próxima: ${plain(d.nextText)}`, font(600, 30), a(C.bone, 0.55), { align: 'center' }), drop: 3 })
  flow(blocks, CONTENT_TOP, CONTENT_BOTTOM, 26, 56)
}

function drawRecap(x: Ctx, d: ShareData) {
  const blocks: Block[] = []
  blocks.push(kickerBlock(x, 'Mi mes en FORCE', 'calendar'))
  const month = (d.monthLabel ?? '').replace(/^\p{L}/u, (ch) => ch.toUpperCase())
  blocks.push(headline(x, month, { max: 230, min: 110, color: (y, s) => foil(x, y, y + s) }))
  blocks.push(lineBlock(x, first(d.name), font(800, 44), C.bone))
  const cells: Array<[string, string]> = [[String(d.sessions ?? 0), d.sessions === 1 ? 'entrenamiento' : 'entrenamientos']]
  if (d.totalKg) cells.push([es(d.totalKg), 'kg movidos'])
  if (d.streak) cells.push([String(d.streak), d.streak === 1 ? 'semana seguida' : 'semanas seguidas'])
  blocks.push({ h: 150, draw: (y) => statRow(x, y, cells) })
  if (d.comparison) {
    const cmp = plain(d.comparison)
    blocks.push({
      h: 50, drop: 2,
      draw: (y) => {
        x.textBaseline = 'alphabetic'; x.font = font(500, 36); x.fillStyle = a(C.bone, 0.65)
        const pre = 'Más que '
        x.fillText(pre, M, y + 40)
        const pw = x.measureText(pre).width
        x.font = font(800, 36); x.fillStyle = C.bone
        x.fillText(ellipsize(x, cmp, CW - pw), M + pw, y + 40)
      },
    })
  }
  if (d.lift) {
    blocks.push({
      h: 232, drop: 1,
      draw: (y) => {
        rrect(x, M, y, CW, 232, 28)
        x.fillStyle = a(C.gold, 0.07); x.fill()
        x.strokeStyle = a(C.gold, 0.35); x.lineWidth = 2; x.stroke()
        icon(x, 'trophy', M + 66, y + 58, 34, C.gold, 2.2)
        x.font = font(800, 26); x.fillStyle = C.gold; x.textBaseline = 'middle'
        spaced(x, 'RÉCORD DEL MES', M + 98, y + 59, 8)
        x.textBaseline = 'alphabetic'
        const ls = fitSize(x, d.lift!.toUpperCase(), 900, 64, 40, CW - 96)
        x.font = font(900, ls)
        x.fillText(d.lift!.toUpperCase(), M + 48, y + 140)
        x.font = font(900, 52); x.fillStyle = foil(x, y + 160, y + 210)
        x.fillText(plain(d.thresholdText ?? ''), M + 48, y + 202)
      },
    })
  }
  flow(blocks)
}

// ---- the year poster (animated: t ∈ [0, 1]) --------------------------------

export function drawYear(x: Ctx, d: ShareData, t = 1) {
  const y = d.year
  if (!y) return
  const reveal = (from: number, to: number) => ease.out(seg(t, from, to))

  // kicker + name
  let k = reveal(0.02, 0.14)
  x.globalAlpha = k
  kicker(x, 'Mi año en FORCE', 470 + (1 - k) * 16, 'sparkle')
  x.font = font(800, 28); x.fillStyle = a(C.bone, 0.7); x.textBaseline = 'middle'
  spaced(x, first(d.name).toUpperCase(), W - M, 471 + (1 - k) * 16, 8, 'right')
  x.globalAlpha = 1

  // the year, set huge, digits rising out of a mask one after another
  const yr = String(y.year)
  const ys = fitSize(x, yr, 900, 330, 200, CW + 20)
  const base = 530 + ys * 0.74
  x.font = font(900, ys); x.textBaseline = 'alphabetic'
  let cx = M - ys * 0.05
  x.save()
  x.beginPath(); x.rect(0, 520, W, ys * 0.78); x.clip()
  ;[...yr].forEach((ch, i) => {
    const p = reveal(0.06 + i * 0.03, 0.22 + i * 0.03)
    x.fillStyle = foil(x, 530, base)
    x.globalAlpha = p
    x.fillText(ch, cx, base + (1 - p) * ys * 0.6)
    cx += x.measureText(ch).width
  })
  x.restore(); x.globalAlpha = 1

  // the year in dots — every day a point, the days trained lit in gold
  const grid = yearGrid(y.year)
  const cols = Math.max(...grid.map((g) => g.col)) + 1
  const pitch = CW / cols
  const r = pitch * 0.3
  const gy = 850
  const trained = new Set(y.days)
  const recs = new Set(y.recordDays)
  const today = new Date()
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const sweep = seg(t, 0.2, 0.58) * grid.length
  grid.forEach((g, i) => {
    const cxp = M + g.col * pitch + pitch / 2
    const cyp = gy + g.row * pitch + pitch / 2
    const on = trained.has(g.date)
    const lit = i < sweep
    if (on && lit) {
      const fresh = Math.max(0, 1 - (sweep - i) / 24) // just-lit dots glow
      if (fresh > 0) { x.fillStyle = a(C.pale, 0.35 * fresh); x.beginPath(); x.arc(cxp, cyp, r * 2.4, 0, Math.PI * 2); x.fill() }
      x.fillStyle = recs.has(g.date) ? C.pale : C.gold
      x.beginPath(); x.arc(cxp, cyp, r * (recs.has(g.date) ? 1.15 : 1), 0, Math.PI * 2); x.fill()
      if (recs.has(g.date)) { x.strokeStyle = a(C.pale, 0.6); x.lineWidth = 2; x.beginPath(); x.arc(cxp, cyp, r * 1.9, 0, Math.PI * 2); x.stroke() }
    } else {
      x.fillStyle = a(C.bone, g.date > todayKey ? 0.035 : 0.09)
      x.beginPath(); x.arc(cxp, cyp, r * 0.8, 0, Math.PI * 2); x.fill()
    }
  })
  // month initials under the grid
  x.font = font(700, 20); x.fillStyle = a(C.bone, 0.38 * reveal(0.18, 0.3)); x.textBaseline = 'alphabetic'
  for (let m = 0; m < 12; m++) {
    const g1 = grid.find((g) => g.month === m)!
    x.fillText(MONTHS[m][0].toUpperCase(), M + g1.col * pitch + 2, gy + 7 * pitch + 34)
  }
  k = reveal(0.5, 0.62)
  x.globalAlpha = k
  x.font = font(500, 28, true); x.fillStyle = a(C.bone, 0.62)
  x.fillText(`${y.days.length} puntos dorados: los días que elegiste venir.`, M, gy + 7 * pitch + 88)
  x.globalAlpha = 1

  // four numbers that tell the year, counting up
  const cells = yearCells(d)
  const rowY = [1110, 1268]
  const cw = CW / 2
  hairline(x, M, rowY[0] - 4, W - M, a(C.bone, 0.12 * reveal(0.48, 0.6)))
  cells.slice(0, 4).forEach((c, i) => {
    const p = reveal(0.5 + i * 0.04, 0.74 + i * 0.03)
    const X = M + (i % 2) * cw + (i % 2 ? 36 : 0)
    const Y = rowY[Math.floor(i / 2)]
    const val = c.fmt(c.v * ease.expo(p))
    x.globalAlpha = Math.min(1, p * 2)
    const s = fitSize(x, val, 900, 92, 48, cw - 56)
    x.fillStyle = foil(x, Y + 10, Y + 10 + s * 0.8); x.textBaseline = 'alphabetic'
    x.fillText(val, X, Y + 14 + s * 0.76)
    x.font = font(700, 21); x.fillStyle = a(C.bone, 0.5)
    spaced(x, c.label.toUpperCase(), X, Y + 128, 4)
    x.globalAlpha = 1
  })
  x.strokeStyle = a(C.bone, 0.12 * reveal(0.48, 0.6)); x.lineWidth = 2
  x.beginPath(); x.moveTo(M + cw, rowY[0] + 18); x.lineTo(M + cw, rowY[1] + 120); x.stroke()
  hairline(x, M, rowY[1] - 6, W - M, a(C.bone, 0.08 * reveal(0.48, 0.6)))

  // the profile, revealed last
  const ap = reveal(0.74, 0.9)
  const ay = 1428 + (1 - ap) * 20
  x.globalAlpha = ap
  x.fillStyle = a(C.gold, 0.1); x.beginPath(); x.arc(M + 44, ay + 34, 44, 0, Math.PI * 2); x.fill()
  x.strokeStyle = a(C.gold, 0.5); x.lineWidth = 2; x.stroke()
  icon(x, y.archetype.icon, M + 44, ay + 34, 44, C.pale, 2)
  x.font = font(800, 22); x.fillStyle = C.gold; x.textBaseline = 'alphabetic'
  spaced(x, 'TU PERFIL', M + 116, ay + 12, 6)
  const ts = fitSize(x, y.archetype.title, 900, 56, 36, CW - 116)
  x.font = font(900, ts); x.fillStyle = C.bone
  x.fillText(y.archetype.title, M + 114, ay + 14 + ts * 0.86)
  x.globalAlpha = 1
}

/** A count-up value: `fmt` receives the in-between float and rounds it. */
export interface YCell { v: number; label: string; fmt: (n: number) => string }
const int = (n: number) => es(Math.round(n))
export function yearCells(d: ShareData): YCell[] {
  const y = d.year!
  const out: YCell[] = [{ v: y.days.length, label: y.days.length === 1 ? 'día entrenado' : 'días entrenados', fmt: int }]
  if (y.hours != null) out.push({ v: y.hours, label: 'horas en sala', fmt: int })
  if (y.kg > 0) {
    const tons = y.kg / 1000
    out.push({ v: tons, label: 'toneladas', fmt: tons >= 10 ? int : (n) => n.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
  }
  if (y.records.count > 0) out.push({ v: y.records.count, label: y.records.count === 1 ? 'récord' : 'récords', fmt: int })
  if (y.streak) out.push({ v: y.streak.weeks, label: y.streak.weeks === 1 ? 'semana seguida' : 'semanas seguidas', fmt: int })
  out.push({ v: y.sessions, label: 'entrenamientos', fmt: int })
  return out.slice(0, 4)
}

// ---- public API ------------------------------------------------------------

export interface Prepared { logos: Logos; photo?: HTMLImageElement }

/** The member's own photo with the session over it: one number, one line, the handle. */
function drawOverPhoto(x: Ctx, d: ShareData) {
  const blocks: Block[] = []
  const big = (text: string, max = 170) => blocks.push(headline(x, text, { max, min: 70, color: (y, s) => foil(x, y, y + s) }))
  const line = (parts: Array<string | false | undefined>) => {
    const t = parts.filter(Boolean).join('  ·  ')
    if (t) blocks.push(lineBlock(x, t, font(700, 38), C.bone))
  }
  if (d.kind === 'record') {
    blocks.push(kickerBlock(x, 'Récord personal', 'trophy'))
    big(plain(d.thresholdText ?? ''))
    line([d.lift, d.category && `Categoría ${d.category}`])
  } else if (d.kind === 'medal') {
    blocks.push(kickerBlock(x, d.tier ? `Medalla de ${TIER_LABEL[d.tier]}` : 'Nueva medalla', 'sparkle'))
    big(plain(d.thresholdText ?? ''), 130)
    line([d.lift])
  } else if (d.kind === 'recap') {
    blocks.push(kickerBlock(x, `Mi ${d.monthLabel ?? 'mes'} en FORCE`, 'calendar'))
    big(`${d.sessions ?? 0} ${d.sessions === 1 ? 'entrenamiento' : 'entrenamientos'}`)
    line([!!d.totalKg && `${es(d.totalKg)} kg movidos`])
  } else {
    blocks.push(kickerBlock(x, `${d.dayLabel ?? 'Entreno'} completado`, 'check'))
    big(d.totalKg ? `${es(d.totalKg)} kg` : `${d.series ?? 0} series`, 190)
    const rec = d.bigOnes?.find((b) => b.record) ?? d.bigOnes?.[0]
    line([rec && `${plain(rec.name)} ${plain(rec.detail)}`])
    line([!!d.durationMin && `${d.durationMin} min`, !!d.streak && `${d.streak} ${d.streak === 1 ? 'semana seguida' : 'semanas seguidas'}`])
  }
  flow(blocks, 1040, FOOTER_TOP - 30, 20, 26)
}
export async function prepare(): Promise<Prepared> {
  await fontsReady()
  return { logos: await logos() }
}

/** Draw a card frame. `t` animates the year poster (static kinds ignore it). */
export function paint(x: Ctx, d: ShareData, p: Prepared, t = 1) {
  x.save()
  if (p.photo && d.kind !== 'year') {
    photoStage(x, p.photo)
    header(x, p.logos, dateStamp())
    footer(x)
    drawOverPhoto(x, d)
    if (fiestas()) garland(x)
    x.restore()
    return
  }
  stage(x, d.kind === 'record' ? 980 : d.kind === 'medal' ? 760 : 560)
  const stamp = d.kind === 'year' ? `RESUMEN ${d.year?.year ?? ''}` : dateStamp()
  if (d.kind === 'year') x.globalAlpha = ease.out(seg(t, 0, 0.08))
  header(x, p.logos, stamp)
  footer(x)
  x.globalAlpha = 1
  if (d.kind === 'record') drawRecord(x, d)
  else if (d.kind === 'medal') drawMedal(x, d)
  else if (d.kind === 'recap') drawRecap(x, d)
  else if (d.kind === 'year') drawYear(x, d, t)
  else drawFinish(x, d)
  if (d.kind !== 'year' && fiestas()) garland(x)
  x.restore()
}

export function makeCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = W; c.height = H
  return c
}

export async function renderPng(d: ShareData, photo?: HTMLImageElement): Promise<Blob | null> {
  const p: Prepared = { ...(await prepare()), photo }
  const c = makeCanvas()
  const x = c.getContext('2d'); if (!x) return null
  paint(x, d, p, 1)
  return await new Promise<Blob | null>((res) => c.toBlob((b) => res(b), 'image/png'))
}
