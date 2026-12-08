import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, ChevronLeft, Share2, Download, AtSign, Check } from 'lucide-react'
import type { ShareData } from '../lib/share/types'
import { renderPng } from '../lib/share/cards'
import { canShareFiles, fileName, saveFile, shareFile } from '../lib/share/export'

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

  useEffect(() => {
    let alive = true, made: string | null = null
    setFile(null); setUrl(null)
    renderPng(data).then((b) => {
      if (!alive || !b) return
      made = URL.createObjectURL(b)
      setFile(new File([b], fileName(data, 'png'), { type: 'image/png' }))
      setUrl(made)
    }).catch(() => setNote('No pudimos generar la imagen. Probá de nuevo.'))
    return () => { alive = false; if (made) URL.revokeObjectURL(made) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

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
    shareFile(file).then((r) => { if (r === 'saved') setNote('Imagen guardada'); if (r === 'failed') setNote('No se pudo compartir') })
  }
  const save = () => { if (file) setNote(saveFile(file) === 'saved' ? 'Imagen guardada' : 'No se pudo guardar') }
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
        <button onClick={copyHandle}
          className="press mb-3 flex w-full items-center gap-2.5 rounded-2xl border border-gold/25 bg-gold/[0.07] px-3 py-2 text-left">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gold/15 text-gold"><AtSign size={16} /></span>
          {/* one line, always: at Texto grande a wrapping tip ate the preview */}
          <span className="min-w-0 flex-1 truncate text-[0.78rem] text-white/75" title="Mencioná a @force.ok en tu historia y la compartimos">
            Mencioná a <b className="text-white">{HANDLE}</b> en tu historia
          </span>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[0.62rem] font-black uppercase tracking-wide ${copied ? 'bg-gold text-ink' : 'bg-white/10 text-white/80'}`}>
            {copied ? <span className="inline-flex items-center gap-1"><Check size={12} /> Copiado</span> : 'Copiar'}
          </span>
        </button>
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
