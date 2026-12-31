// `?sala`: the page plays by itself on a screen at the gym, with the QR always in view.
// It scrolls to each chapter, waits long enough to read it, and starts again at the end.
export function sala(accion: { guardar: () => void; trato: () => void }) {
  document.documentElement.classList.add('sala')
  const qr = document.querySelector<HTMLImageElement>('[data-qr]')!
  qr.src = `${import.meta.env.BASE_URL}reglamento/qr.svg`
  qr.closest('aside')!.hidden = false
  const wl = (navigator as { wakeLock?: { request(t: 'screen'): Promise<unknown> } }).wakeLock
  const despierta = () => { if (!document.hidden) wl?.request('screen').catch(() => { /* not allowed: the screen's own settings rule */ }) }
  despierta(); document.addEventListener('visibilitychange', despierta)

  const secs = [...document.querySelectorAll<HTMLElement>('main > section')]
  const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const ir = (y: number, ms: number) => new Promise<void>((fin) => {
    const y0 = scrollY, t0 = performance.now()
    const f = (t: number) => {
      const k = Math.min(1, (t - t0) / ms), e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2
      scrollTo({ top: y0 + (y - y0) * e, behavior: 'instant' as ScrollBehavior }); if (k < 1) requestAnimationFrame(f); else fin()
    }
    requestAnimationFrame(f)
  })
  ;(async () => {
    for (;;) {
      for (const s of secs) {
        qr.closest('aside')!.classList.toggle('izq', s.classList.contains('der')) // never over the text
        const arriba = s.offsetTop, sobra = Math.max(0, s.offsetHeight - innerHeight)
        await ir(arriba + sobra * 0.35, 2600)
        if (s.id === 'orden') for (let i = 0; i < 4; i++) { await espera(900); accion.guardar() }
        if (s.id === 'final') { await espera(1600); accion.trato() }
        await espera(6500)
        if (sobra > innerHeight * 0.25) { await ir(arriba + sobra, 2600); await espera(6000) }
      }
      await espera(4000)
      location.reload() // clean loop: discs on the floor again, no memory growth over days
      return
    }
  })()
}
