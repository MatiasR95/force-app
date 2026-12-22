// Canvas primitives for FORCE share images (1080×1920 Instagram story).
//
// One rule drives this file: the image a member approves in the preview is the
// image that gets shared. The preview IS this canvas (shown as a PNG), so every
// visual lives here — no emoji (they render as each phone's own colour glyphs),
// no HTML-only decoration, and every text is measured and fitted so a long lift
// name can't run off the card.

export const W = 1080
export const H = 1920
export const M = 96                 // side margin (grid)
export const CW = W - M * 2         // content width (888)

// Instagram story chrome: the profile row covers the top ~250 px and the reply
// bar / stickers tray the bottom ~280 px. Content lives between these.
export const SAFE_TOP = 250
export const SAFE_BOTTOM = H - 280

export const C = {
  ink: '#050504',
  stage: '#12100b',
  gold: '#C6AE78',
  pale: '#EADEB4',
  deep: '#8A6A38',
  bone: '#F4EFE4',
} as const

export const a = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

export type Ctx = CanvasRenderingContext2D
export type Weight = 400 | 500 | 600 | 700 | 800 | 900

export const font = (w: Weight, px: number, italic = false) =>
  `${italic ? 'italic ' : ''}${w} ${Math.round(px)}px Montserrat, system-ui, sans-serif`

/** Emoji/pictographs out: a canvas draws them as the phone's own colour glyphs,
 *  which is exactly the "the image looks different" bug. */
export const plain = (s: string) =>
  s.replace(/\p{Extended_Pictographic}|️|‍/gu, '').replace(/\s{2,}/g, ' ').trim()

export async function fontsReady(): Promise<void> {
  const f = (document as Document & { fonts?: FontFaceSet }).fonts
  if (!f) return
  try {
    await Promise.all([f.load(font(900, 80)), f.load(font(700, 30)), f.load(font(500, 30, true))])
    await f.ready
  } catch { /* fall back to whatever is there */ }
}

const imgCache = new Map<string, Promise<HTMLImageElement>>()
export function loadImg(src: string): Promise<HTMLImageElement> {
  let p = imgCache.get(src)
  if (!p) {
    p = new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src })
    imgCache.set(src, p)
    p.catch(() => imgCache.delete(src))
  }
  return p
}

// ---- text ----------------------------------------------------------------

/** Largest size (≤ max, ≥ min) at which `text` fits in `maxW`. */
export function fitSize(x: Ctx, text: string, w: Weight, max: number, min: number, maxW: number, italic = false): number {
  let s = max
  x.font = font(w, s, italic)
  const tw = x.measureText(text).width
  if (tw > maxW) s = Math.max(min, Math.floor(s * (maxW / tw)))
  x.font = font(w, s, italic)
  return s
}

/** Truncate with an ellipsis so `text` fits `maxW` at the current font. */
export function ellipsize(x: Ctx, text: string, maxW: number): string {
  if (x.measureText(text).width <= maxW) return text
  let t = text
  while (t.length > 1 && x.measureText(t + '…').width > maxW) t = t.slice(0, -1)
  return t.trimEnd() + '…'
}

/** Tracked (letter-spaced) text, drawn glyph by glyph — `ctx.letterSpacing` is
 *  missing on older iOS, and kickers live on their tracking. Returns width. */
export function spaced(x: Ctx, text: string, X: number, Y: number, track: number, align: 'left' | 'center' | 'right' = 'left'): number {
  const chars = [...text]
  const widths = chars.map((ch) => x.measureText(ch).width)
  const total = widths.reduce((s, v) => s + v, 0) + track * Math.max(0, chars.length - 1)
  let cx = align === 'left' ? X : align === 'center' ? X - total / 2 : X - total
  const prev = x.textAlign
  x.textAlign = 'left'
  chars.forEach((ch, i) => { x.fillText(ch, cx, Y); cx += widths[i] + track })
  x.textAlign = prev
  return total
}

export function spacedWidth(x: Ctx, text: string, track: number): number {
  const chars = [...text]
  return chars.reduce((s, ch) => s + x.measureText(ch).width, 0) + track * Math.max(0, chars.length - 1)
}

/** Word-wrap into at most `maxLines`; the last line is ellipsized. */
export function wrapLines(x: Ctx, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const t = line ? `${line} ${w}` : w
    if (x.measureText(t).width > maxW && line) { lines.push(line); line = w } else line = t
  }
  if (line) lines.push(line)
  if (lines.length > maxLines) {
    const keep = lines.slice(0, maxLines)
    keep[maxLines - 1] = ellipsize(x, `${keep[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`, maxW)
    return keep
  }
  return lines
}

// ---- shapes --------------------------------------------------------------

export function rrect(x: Ctx, X: number, Y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2)
  x.beginPath()
  x.moveTo(X + rr, Y); x.arcTo(X + w, Y, X + w, Y + h, rr); x.arcTo(X + w, Y + h, X, Y + h, rr)
  x.arcTo(X, Y + h, X, Y, rr); x.arcTo(X, Y, X + w, Y, rr); x.closePath()
}

export function hairline(x: Ctx, x1: number, y: number, x2: number, color = a(C.gold, 0.28), lw = 2) {
  x.strokeStyle = color; x.lineWidth = lw
  x.beginPath(); x.moveTo(x1, y); x.lineTo(x2, y); x.stroke()
}

/** Gold foil fill for hero numerals: pale top, gold body, deep foot. */
export function foil(x: Ctx, top: number, bottom: number): CanvasGradient {
  const g = x.createLinearGradient(0, top, 0, bottom)
  g.addColorStop(0, C.pale); g.addColorStop(0.45, C.gold); g.addColorStop(1, C.deep)
  return g
}

// Lucide icon geometry (24-unit viewBox, ISC licence) so the image carries the
// same line icons as the app — never an emoji.
const ICONS: Record<string, string[]> = {
  trophy: ['M6 9H4.5a2.5 2.5 0 0 1 0-5H6', 'M18 9h1.5a2.5 2.5 0 0 0 0-5H18', 'M4 22h16', 'M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22', 'M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22', 'M18 2H6v7a6 6 0 0 0 12 0V2Z'],
  flame: ['M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z'],
  dumbbell: ['M14.4 14.4 9.6 9.6', 'M18.657 21.485a2 2 0 1 1-2.829-2.828l-1.767 1.768a2 2 0 1 1-2.829-2.829l6.364-6.364a2 2 0 1 1 2.829 2.829l-1.768 1.767a2 2 0 1 1 2.828 2.829z', 'm21.5 21.5-1.4-1.4', 'M3.9 3.9 2.5 2.5', 'M6.404 12.768a2 2 0 1 1-2.829-2.829l1.768-1.767a2 2 0 1 1-2.828-2.829l2.828-2.828a2 2 0 1 1 2.829 2.828l1.767-1.768a2 2 0 1 1 2.829 2.829z'],
  calendar: ['M8 2v4', 'M16 2v4', 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M3 10h18', 'm9 16 2 2 4-4'],
  check: ['M20 6 9 17l-5-5'],
  sparkle: ['M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z'],
  clock: ['M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20', 'M12 6v6l4 2'],
  mountain: ['m8 3 4 8 5-5 5 15H2L8 3z'],
  infinity: ['M12 12c-2-2.67-4-4-6-4a4 4 0 1 0 0 8c2 0 4-1.33 6-4Zm0 0c2 2.67 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.33-6 4Z'],
  rotate: ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'],
  zap: ['M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z'],
  sprout: ['M7 20h10', 'M10 20c5.5-2.5.8-6.4 3-10', 'M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z', 'M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z'],
  trending: ['M22 7 13.5 15.5 8.5 10.5 2 17', 'M16 7h6v6'],
}
export type IconName = keyof typeof ICONS

export function icon(x: Ctx, name: IconName, cx: number, cy: number, size: number, color: string, stroke = 2) {
  const s = size / 24
  x.save()
  x.translate(cx - size / 2, cy - size / 2); x.scale(s, s)
  x.strokeStyle = color; x.lineWidth = stroke; x.lineCap = 'round'; x.lineJoin = 'round'
  for (const d of ICONS[name]) x.stroke(new Path2D(d))
  x.restore()
}

// ---- the stage -----------------------------------------------------------

/** Deterministic grain tile (print texture, not noise for its own sake). */
let grain: HTMLCanvasElement | null = null
function grainTile(): HTMLCanvasElement {
  if (grain) return grain
  const g = document.createElement('canvas'); g.width = g.height = 180
  const gx = g.getContext('2d')!
  const img = gx.createImageData(180, 180)
  let s = 7
  for (let i = 0; i < img.data.length; i += 4) {
    s = (s * 16807) % 2147483647
    const v = s % 255
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v
    img.data[i + 3] = 10
  }
  gx.putImageData(img, 0, 0)
  return (grain = g)
}

/** Background, glow, grain and the kg-ruler along the left edge. */
export function stage(x: Ctx, accentY = 520) {
  x.fillStyle = C.ink; x.fillRect(0, 0, W, H)
  const g1 = x.createRadialGradient(W * 0.78, accentY, 40, W * 0.78, accentY, 1100)
  g1.addColorStop(0, a(C.gold, 0.16)); g1.addColorStop(0.45, a(C.gold, 0.04)); g1.addColorStop(1, a(C.gold, 0))
  x.fillStyle = g1; x.fillRect(0, 0, W, H)
  const g2 = x.createRadialGradient(W * 0.1, H * 0.92, 20, W * 0.1, H * 0.92, 900)
  g2.addColorStop(0, a(C.gold, 0.07)); g2.addColorStop(1, a(C.gold, 0))
  x.fillStyle = g2; x.fillRect(0, 0, W, H)
  const pat = x.createPattern(grainTile(), 'repeat')
  if (pat) { x.fillStyle = pat; x.fillRect(0, 0, W, H) }
  // the ruler: a plate-loading scale, every 5th tick long — measurement, quietly
  for (let i = 0, y = SAFE_TOP; y <= SAFE_BOTTOM; i++, y += 22) {
    const long = i % 5 === 0
    x.strokeStyle = a(C.gold, long ? 0.34 : 0.16); x.lineWidth = 2
    x.beginPath(); x.moveTo(38, y); x.lineTo(long ? 62 : 50, y); x.stroke()
  }
}

/** Knurling: the cross-hatched grip of a barbell, as a band. */
export function knurl(x: Ctx, X: number, Y: number, w: number, h: number, alpha = 0.22) {
  x.save()
  rrect(x, X, Y, w, h, h / 2); x.clip()
  x.strokeStyle = a(C.gold, alpha); x.lineWidth = 1.6
  for (let i = -h; i < w + h; i += 9) {
    x.beginPath(); x.moveTo(X + i, Y); x.lineTo(X + i + h, Y + h); x.stroke()
    x.beginPath(); x.moveTo(X + i + h, Y); x.lineTo(X + i, Y + h); x.stroke()
  }
  x.restore()
}

export function dateStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`
}

/** Header: gold wings + wordmark (a horizontal lockup), a tracked stamp right,
 *  a hairline with a gold notch. Logos are preloaded by the caller. */
export function header(x: Ctx, logos: { emblem?: HTMLImageElement; wordmark?: HTMLImageElement }, stamp: string, y = 300) {
  const { emblem, wordmark } = logos
  if (emblem && wordmark) {
    const eh = 46, ew = eh * (emblem.width / emblem.height)
    x.drawImage(emblem, M, y - eh / 2 - 2, ew, eh)
    const wh = 34, ww = wh * (wordmark.width / wordmark.height)
    x.drawImage(wordmark, M + ew + 20, y - wh / 2, ww, wh)
  } else {
    x.fillStyle = C.bone; x.font = font(900, 48); x.textBaseline = 'middle'; x.fillText('FORCE', M, y); x.textBaseline = 'alphabetic'
  }
  x.fillStyle = a(C.gold, 0.85); x.font = font(700, 26); x.textBaseline = 'middle'
  spaced(x, stamp, W - M, y, 7, 'right')
  x.textBaseline = 'alphabetic'
  hairline(x, M, y + 74, W - M, a(C.gold, 0.22))
  x.fillStyle = C.gold; x.fillRect(M, y + 72, 64, 4)
}

/** Footer: knurl band, then handle + hashtag — inside the safe zone. */
export const FOOTER_TOP = SAFE_BOTTOM - 90
export function footer(x: Ctx) {
  const y = SAFE_BOTTOM - 20
  knurl(x, M, y - 70, CW, 16)
  x.textBaseline = 'alphabetic'
  x.fillStyle = a(C.bone, 0.72); x.font = font(800, 32)
  x.fillText('@force.ok', M, y)
  x.fillStyle = a(C.gold, 0.85); x.font = font(700, 26)
  spaced(x, '#TRUSTTHEPROCESS', W - M, y, 5, 'right')
}

/** Kicker: tracked caps with a leading line icon. */
export function kicker(x: Ctx, text: string, y: number, ic?: IconName, color: string = C.gold) {
  x.font = font(800, 28); x.fillStyle = color; x.textBaseline = 'middle'
  let X = M
  if (ic) { icon(x, ic, M + 18, y, 36, color, 2.2); X += 54 }
  spaced(x, text.toUpperCase(), X, y + 1, 8)
  x.textBaseline = 'alphabetic'
}

/** A row of stats split by hairlines — numbers over tracked labels. */
export function statRow(x: Ctx, y: number, cells: Array<[string, string]>, h = 150) {
  const n = cells.length
  const cw = CW / n
  hairline(x, M, y, W - M, a(C.bone, 0.12))
  hairline(x, M, y + h, W - M, a(C.bone, 0.12))
  cells.forEach(([v, l], i) => {
    const X = M + i * cw
    if (i > 0) { x.strokeStyle = a(C.bone, 0.12); x.lineWidth = 2; x.beginPath(); x.moveTo(X, y + 26); x.lineTo(X, y + h - 26); x.stroke() }
    const pad = i === 0 ? 0 : 32
    const size = fitSize(x, v, 900, 76, 40, cw - pad - 16)
    x.fillStyle = foil(x, y + 30, y + 30 + size)
    x.textBaseline = 'alphabetic'
    x.fillText(v, X + pad, y + 40 + size * 0.78)
    // labels are tracked: shrink until the TRACKED width fits the column
    const label = l.toUpperCase()
    let ls = 21
    x.font = font(700, ls)
    while (ls > 15 && spacedWidth(x, label, 4) > cw - pad - 20) { ls -= 1; x.font = font(700, ls) }
    x.fillStyle = a(C.bone, 0.5)
    spaced(x, label, X + pad, y + h - 26, ls >= 18 ? 4 : 2)
  })
}

/** The session waveform ("la firma"): mirrored bars around a hairline. */
export function signature(x: Ctx, peaks: number[], X: number, Y: number, w: number, h: number, progress = 1) {
  const max = Math.max(...peaks, 1)
  const pitch = w / peaks.length
  const bw = Math.max(4, Math.min(16, pitch * 0.56))
  const mid = Y + h / 2
  hairline(x, X, mid, X + w, a(C.bone, 0.12))
  peaks.forEach((v, i) => {
    const show = Math.min(1, Math.max(0, progress * peaks.length - i))
    if (show <= 0) return
    const bh = Math.max(0.16, v / max) * h * show
    const bx = X + i * pitch + (pitch - bw) / 2
    x.globalAlpha = i === peaks.length - 1 ? 1 : 0.7
    x.fillStyle = foil(x, mid - bh / 2, mid + bh / 2)
    rrect(x, bx, mid - bh / 2, bw, bh, bw / 2); x.fill()
  })
  x.globalAlpha = 1
}

export const TIER_RING: Record<string, [string, string, string]> = {
  bronce: ['#f0c39a', '#c77b3e', '#6e3d18'],
  plata: ['#f4f6f8', '#c9ccd2', '#6f747c'],
  oro: [C.pale, C.gold, C.deep],
  platino: ['#f2fbff', '#bcd2de', '#5f7b8a'],
}

/** A struck medal: metal rim with dial ticks, dark field, line icon. */
export function medal(x: Ctx, cx: number, cy: number, r: number, tier: string | undefined, ic: IconName) {
  const [hi, mid, lo] = TIER_RING[tier ?? 'oro'] ?? TIER_RING.oro
  // halo
  const halo = x.createRadialGradient(cx, cy, r * 0.6, cx, cy, r * 1.7)
  halo.addColorStop(0, a(mid.startsWith('#') ? mid : C.gold, 0.22)); halo.addColorStop(1, 'rgba(0,0,0,0)')
  x.fillStyle = halo; x.beginPath(); x.arc(cx, cy, r * 1.7, 0, Math.PI * 2); x.fill()
  // rim
  const rim = x.createLinearGradient(cx - r, cy - r, cx + r, cy + r)
  rim.addColorStop(0, hi); rim.addColorStop(0.35, mid); rim.addColorStop(0.55, lo); rim.addColorStop(0.75, mid); rim.addColorStop(1, hi)
  x.fillStyle = rim; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill()
  // field
  const field = x.createRadialGradient(cx - r * 0.25, cy - r * 0.35, r * 0.1, cx, cy, r * 0.84)
  field.addColorStop(0, '#24211a'); field.addColorStop(1, '#0b0a07')
  x.fillStyle = field; x.beginPath(); x.arc(cx, cy, r * 0.84, 0, Math.PI * 2); x.fill()
  // dial ticks inside the field
  for (let i = 0; i < 60; i++) {
    const ang = (i / 60) * Math.PI * 2
    const long = i % 5 === 0
    const r1 = r * 0.78, r2 = r * (long ? 0.7 : 0.74)
    x.strokeStyle = a(C.bone, long ? 0.3 : 0.12); x.lineWidth = long ? 3 : 2
    x.beginPath(); x.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1); x.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2); x.stroke()
  }
  x.strokeStyle = mid; x.lineWidth = 2.5; x.globalAlpha = 0.6
  x.beginPath(); x.arc(cx, cy, r * 0.62, 0, Math.PI * 2); x.stroke(); x.globalAlpha = 1
  icon(x, ic, cx, cy, r * 0.72, hi, 1.5)
}

/** Concentric bumper-plate rings bleeding off an edge — the record backdrop. */
export function plates(x: Ctx, cx: number, cy: number, R: number) {
  x.save()
  const radii = [R, R * 0.78, R * 0.5, R * 0.16]
  radii.forEach((r, i) => {
    x.strokeStyle = a(C.gold, i === 0 ? 0.16 : 0.1); x.lineWidth = i === 0 ? 3 : 2
    x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke()
  })
  for (let i = 0; i < 72; i++) {
    const ang = (i / 72) * Math.PI * 2
    const long = i % 6 === 0
    x.strokeStyle = a(C.gold, long ? 0.22 : 0.1); x.lineWidth = 2
    x.beginPath(); x.moveTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R)
    x.lineTo(cx + Math.cos(ang) * (R - (long ? 34 : 18)), cy + Math.sin(ang) * (R - (long ? 34 : 18))); x.stroke()
  }
  x.restore()
}

export const ease = {
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  expo: (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
}
/** Normalised progress of `t` inside [from, to]. */
export const seg = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)))

/** A photo filling the whole story, shaded only where the type sits. */
export function photoStage(x: Ctx, img: HTMLImageElement) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height
  const k = Math.max(W / iw, H / ih)
  x.fillStyle = '#000'; x.fillRect(0, 0, W, H)
  x.drawImage(img, (W - iw * k) / 2, (H - ih * k) / 2, iw * k, ih * k)
  const top = x.createLinearGradient(0, 0, 0, 520)
  top.addColorStop(0, 'rgba(5,5,4,0.72)'); top.addColorStop(0.62, 'rgba(5,5,4,0.42)'); top.addColorStop(1, 'rgba(5,5,4,0)')
  x.fillStyle = top; x.fillRect(0, 0, W, 520)
  const bot = x.createLinearGradient(0, 820, 0, H)
  bot.addColorStop(0, 'rgba(5,5,4,0)'); bot.addColorStop(0.42, 'rgba(5,5,4,0.78)'); bot.addColorStop(1, 'rgba(5,5,4,0.94)')
  x.fillStyle = bot; x.fillRect(0, 820, W, H - 820)
}

/** Fiestas: a string of warm lights hung across the top, above Instagram's safe zone
 *  — if the app's own header covers part of it, nothing that matters is lost. */
export function garland(x: Ctx) {
  const COLORS = ['#FFE6B3', '#D04A42', '#FFE6B3', '#46B07A']
  const swags = 3, n = 6, w = W / swags, top = 96, sag = 74
  x.save()
  for (let s = 0; s < swags; s++) {
    x.beginPath(); x.moveTo(s * w, top); x.quadraticCurveTo(s * w + w / 2, top + sag * 2, (s + 1) * w, top)
    x.strokeStyle = a(C.gold, 0.6); x.lineWidth = 3; x.stroke()
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n
      const X = s * w + w * t, Y = top + 4 * sag * t * (1 - t)
      const c = COLORS[(s * n + i) % COLORS.length]
      const g = x.createRadialGradient(X, Y + 24, 0, X, Y + 24, 46)
      g.addColorStop(0, a(c, 0.55)); g.addColorStop(1, a(c, 0))
      x.fillStyle = g; x.fillRect(X - 46, Y - 22, 92, 92)
      x.fillStyle = a(C.gold, 0.9); x.fillRect(X - 5, Y, 10, 10)
      x.fillStyle = c; x.beginPath(); x.ellipse(X, Y + 24, 9, 15, 0, 0, Math.PI * 2); x.fill()
    }
  }
  x.restore()
}
