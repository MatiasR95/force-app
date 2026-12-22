import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, ChevronLeft, Share2, Download, Check, ImagePlus, Star } from 'lucide-react'
import type { ShareData } from '../lib/share/types'
import { renderPng } from '../lib/share/cards'
import { canShareFiles, fileName, saveFile, shareFile } from '../lib/share/export'
import { addStory, storiesThisMonth, storyToday, STORY_GOAL } from '../lib/stories'

export type { ShareData } from '../lib/share/types'

export const HANDLE = '@force.ok'

/**
 * Full-screen share sheet. The preview is the exported PNG itself — the same
 * pixels the member sends — sized to fit between a fixed top bar and a fixed
 * action bar, so nothing scrolls and no button can end up off-screen. Portaled
 * to <body>: a transformed screen wrapper would otherwise trap `position: fixed`.
 */
export function ShareCard({ data, onClose, closeLabel = 'Volver' }: { data: ShareData; onClose: () => void; closeLabel?: string }) {
  const key = useMemo(() => JSON.stringify(data), [data])
  const [file, setFile] = useState<File | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  // the member's own photo behind the numbers. It never leaves the phone.
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null)
  const [mode, setMode] = useState<'card' | 'photo'>('card')
  const picker = useRef<HTMLInputElement>(null)
  // after the share sheet closes: did it go up as a story?
  const [ask, setAsk] = useState(false)
  const [stamps, setStamps] = useState(() => storiesThisMonth())
  const canPhoto = data.kind !== 'year'

  useEffect(() => {
    let alive = true, made: string | null = null
    setFile(null); setUrl(null)
    renderPng(data, mode === 'photo' && photo ? photo : undefined).then((b) => {
      if (!alive || !b) return
      made = URL.createObjectURL(b)
      setFile(new File([b], fileName(data, 'png'), { type: 'image/png' }))
      setUrl(made)
    }).catch(() => setNote('No pudimos generar la imagen. Probá de nuevo.'))
    return () => { alive = false; if (made) URL.revokeObjectURL(made) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, mode, photo])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => { if (!note) return; const t = window.setTimeout(() => setNote(null), 2600); return () => window.clearTimeout(t) }, [note])

  const sharable = file ? canShareFiles(file) : true
  const share = () => {
    if (!file) return
    try { navigator.vibrate?.(8) } catch { /* no-op */ }
    // no await before share(): iOS only allows it inside the tap itself
    shareFile(file).then((r) => { if ((r === 'shared' || r === 'saved') && !storyToday()) setAsk(true); if (r === 'saved') setNote('Imagen guardada'); if (r === 'failed') setNote('No se pudo compartir') })
  }
  const save = () => { if (file) setNote(saveFile(file) === 'saved' ? 'Imagen guardada' : 'No se pudo guardar') }
  const pick = (f: File | undefined) => {
    if (!f) return
    const img = new Image()
    const src = URL.createObjectURL(f)
    img.onload = () => { setPhoto(img); setMode('photo') }
    img.onerror = () => { URL.revokeObjectURL(src); setNote('No pudimos abrir esa foto') }
    img.src = src
  }
  const posted = () => {
    setStamps(addStory()); setAsk(false)
    try { navigator.vibrate?.([10, 40, 16]) } catch { /* no-op */ }
  }
  const copyHandle = () => {
    navigator.clipboard?.writeText(HANDLE).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1800) }).catch(() => {})
  }

  return createPortal(
    // a share image is a brand artefact: always the dark stage, whatever the app theme
    <div data-theme="dark" role="dialog" aria-modal="true" aria-label="Compartir"
      className="share-sheet fixed left-0 right-0 top-0 z-[80] mx-auto flex max-w-[448px] flex-col bg-[#050504]/95 backdrop-blur-xl"
      style={{ height: 'var(--app-vh, 100dvh)' }}>
      <div className="flex shrink-0 items-center justify-between px-3 pb-1 pt-[calc(var(--safe-top)+0.5rem)]">
        <button onClick={onClose} className="press flex min-h-[44px] items-center gap-0.5 pl-1 pr-3 text-sm font-bold text-white/75">
          <ChevronLeft size={20} /> {closeLabel}
        </button>
        <span className="hidden whitespace-nowrap text-[0.62rem] font-bold uppercase tracking-[0.28em] text-white/40 min-[360px]:inline">Historia · 9:16</span>
        <button onClick={onClose} aria-label="Cerrar" className="press grid h-11 w-11 place-items-center text-white/80">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-white/10"><X size={18} /></span>
        </button>
      </div>

      {canPhoto && (
        <div className="shrink-0 px-5 pt-1">
          <div className="seg" role="tablist" aria-label="Tipo de imagen">
            <span aria-hidden className="seg-thumb" style={{ width: 'calc((100% - 8px) / 2)', translate: mode === 'photo' ? '100% 0' : '0 0' }} />
            <button role="tab" aria-selected={mode === 'card'} onClick={() => setMode('card')}
              className={`inline-flex items-center justify-center gap-1.5 text-xs font-black uppercase tracking-wide ${mode === 'card' ? 'text-gold' : 'text-white/60'}`}>
              Tarjeta
            </button>
            <button role="tab" aria-selected={mode === 'photo'} onClick={() => picker.current?.click()}
              className={`inline-flex items-center justify-center gap-1.5 text-xs font-black uppercase tracking-wide ${mode === 'photo' ? 'text-gold' : 'text-white/60'}`}>
              <ImagePlus size={15} /> {mode === 'photo' ? 'Cambiar foto' : 'Con tu foto'}
            </button>
          </div>
          <input ref={picker} type="file" accept="image/*" className="hidden" aria-label="Elegir una foto"
            onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-6 py-2">
        {url ? (
          <span className="share-frame">
            <img src={url} alt="Vista previa de la imagen para compartir" draggable={false}
              className="share-img block max-h-full max-w-full rounded-[1.1rem]" />
          </span>
        ) : (
          <span className="share-skeleton" aria-label="Generando imagen" />
        )}
      </div>

      <div className="shrink-0 border-t border-white/10 bg-black/40 px-5 pt-3 pb-[calc(max(env(safe-area-inset-bottom),0.5rem)+0.75rem)]">
        {ask ? (
          <div className="story-ask mb-3 rounded-2xl border border-gold/40 bg-gold/[0.1] p-3" role="status">
            <p className="text-[0.95rem] font-extrabold text-white">¿La subiste a Instagram?</p>
            <div className="mt-2.5 flex gap-2">
              <button onClick={posted} className="press min-h-[44px] flex-1 rounded-full bg-gold-fill text-sm font-black text-ink">Sí, la subí</button>
              <button onClick={() => setAsk(false)} className="press min-h-[44px] flex-1 rounded-full border border-white/20 text-sm font-bold text-white/80">Todavía no</button>
            </div>
          </div>
        ) : (
          <div className="mb-3 rounded-2xl border border-gold/25 bg-gold/[0.07] px-3 py-2">
            <button onClick={copyHandle} className="press flex min-h-[32px] w-full items-center gap-2 text-left">
              <span className="min-w-0 flex-1 truncate text-[0.82rem] text-white/80">
                Mencioná a <b className="text-white">{HANDLE}</b>
              </span>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-[0.62rem] font-black uppercase tracking-wide ${copied ? 'bg-gold text-ink' : 'bg-white/10 text-white/80'}`}>
                {copied ? <span className="inline-flex items-center gap-1"><Check size={12} /> Copiado</span> : 'Copiar'}
              </span>
            </button>
            <div className="mt-1 flex items-center gap-2 border-t border-white/10 pt-2" aria-label={`Posteos del mes: ${stamps} de ${STORY_GOAL}`}>
              <span className="flex gap-1" aria-hidden>
                {Array.from({ length: STORY_GOAL }, (_, i) => (
                  <span key={i} className="story-stamp" data-on={i < stamps ? '1' : '0'}><Star size={12} fill={i < stamps ? 'currentColor' : 'none'} strokeWidth={2.4} /></span>
                ))}
              </span>
              <span className="min-w-0 flex-1 text-[0.72rem] font-semibold leading-tight text-white/70">
                {stamps >= STORY_GOAL ? '¡Ganaste tu barrita de proteína! Mostrale esto a tu coach.' : stamps === 0 ? `Subí ${STORY_GOAL} en el mes y ganá una barrita de proteína` : `Vas ${stamps} de ${STORY_GOAL} para tu barrita de proteína`}
              </span>
            </div>
          </div>
        )}
        <div className="flex gap-2.5">
          <button disabled={!file} onClick={share}
            className="press btn-glow inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-gold-fill py-3.5 text-sm font-black uppercase tracking-wide text-ink disabled:opacity-60">
            <Share2 size={17} /> {file ? (sharable ? 'Compartir' : 'Guardar imagen') : 'Generando…'}
          </button>
          {sharable && (
            <button disabled={!file} onClick={save} aria-label="Guardar imagen"
              className="press inline-flex items-center justify-center rounded-full border border-white/15 bg-white/10 px-5 py-3.5 text-white/85 disabled:opacity-60">
              <Download size={19} />
            </button>
          )}
        </div>
        {!sharable && file && (
          <p className="mt-2 text-center text-[0.7rem] text-white/45">También podés mantener apretada la imagen para guardarla.</p>
        )}
      </div>
      {note && <div role="status" className="share-toast">{note}</div>}
    </div>,
    document.body,
  )
}
