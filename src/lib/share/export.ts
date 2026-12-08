// Getting a share image (or video) out of the app.
//
// iOS only lets navigator.share() run inside the tap that asked for it. Building
// the PNG first (an await) used to spend that permission, so the share silently
// fell back to a download — on an installed iPhone app that opens a dead-end
// viewer. Files are therefore built BEFORE the tap and handed over synchronously.

import type { ShareData } from './types'
import { makeCanvas, paint, prepare } from './cards'

export type ShareOutcome = 'shared' | 'cancelled' | 'saved' | 'failed'

const nav = () => navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean }

export function canShareFiles(f: File): boolean {
  try { return !!nav().canShare?.({ files: [f] }) } catch { return false }
}

export function fileName(d: ShareData, ext: 'png' | 'mp4' | 'webm'): string {
  const tag = d.kind === 'year' ? `anio-${d.year?.year ?? ''}` : d.kind === 'recap' ? `mes-${d.monthLabel ?? ''}` : d.kind
  return `force-${tag}.${ext}`.replace(/[^\w.-]+/g, '-')
}

/** Call straight from the click handler with a pre-built file. */
export async function shareFile(f: File): Promise<ShareOutcome> {
  if (canShareFiles(f)) {
    try {
      // files only: Instagram's share target drops the image when text rides along
      await navigator.share({ files: [f] } as unknown as globalThis.ShareData)
      return 'shared'
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return 'cancelled'
    }
  }
  return saveFile(f)
}

export function saveFile(f: File): ShareOutcome {
  try {
    const url = URL.createObjectURL(f)
    const el = document.createElement('a')
    el.href = url; el.download = f.name; el.rel = 'noopener'
    document.body.appendChild(el); el.click(); el.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 4000)
    return 'saved'
  } catch { return 'failed' }
}

// ---- video (the animated year poster) ----------------------------------------

/** MP4 only: Instagram won't take a WebM from the share sheet, so a phone that
 *  can't record MP4 is offered the image alone. */
export function videoMime(): string | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') return null
  for (const m of ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4']) {
    try { if (MediaRecorder.isTypeSupported(m)) return m } catch { /* keep looking */ }
  }
  return null
}

/**
 * Records the poster's animation in real time (the canvas must stay on screen —
 * a hidden tab throttles the frames). `onFrame` lets the caller show progress.
 */
export async function recordVideo(d: ShareData, canvas: HTMLCanvasElement, seconds = 8, onFrame?: (p: number) => void): Promise<File | null> {
  const mime = videoMime(); if (!mime) return null
  const p = await prepare()
  const x = canvas.getContext('2d'); if (!x) return null
  paint(x, d, p, 0)
  const stream = canvas.captureStream(30)
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 })
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
  const done = new Promise<void>((res) => { rec.onstop = () => res() })
  const ANIM = 0.78 // animation runs over this share of the clip, then it holds
  rec.start(250)
  const t0 = performance.now()
  await new Promise<void>((res) => {
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / (seconds * 1000))
      paint(x, d, p, Math.min(1, k / ANIM))
      onFrame?.(k)
      if (k < 1) requestAnimationFrame(tick); else res()
    }
    requestAnimationFrame(tick)
  })
  rec.stop()
  await done
  stream.getTracks().forEach((tr) => tr.stop())
  if (!chunks.length) return null
  const blob = new Blob(chunks, { type: 'video/mp4' })
  return new File([blob], fileName(d, 'mp4'), { type: 'video/mp4' })
}

/** A fresh canvas painted at full size (the year poster's last frame, etc.). */
export async function paintTo(canvas: HTMLCanvasElement, d: ShareData, t = 1) {
  const p = await prepare()
  const x = canvas.getContext('2d'); if (x) paint(x, d, p, t)
}

export { makeCanvas }
