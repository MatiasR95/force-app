import type { CSSProperties } from 'react'

// Odometer numerals. Every digit is a little drum (0–9 twice) that spins once and
// settles on its value, left to right, like the readouts on a watch or the iOS
// numeric content transition. Non-digits ($ . ° h) fade up with the last drum.
// Later value changes (a countdown ticking a minute) roll the drum the short way.
//
// Pure CSS (see .odo-* in home.css): transform + opacity only, no JS per frame,
// collapses to a static number under prefers-reduced-motion. It keeps the text's
// own baseline (clip-path instead of overflow), so it sits in any line of type.

const DRUM = Array.from({ length: 20 }, (_, i) => i % 10)
const isDigit = (c: string) => c >= '0' && c <= '9'

export function RollNumber({ value, delay = 0, step = 70, className = '', label }: {
  value: number | string
  /** ms before the first drum starts */
  delay?: number
  /** ms between drums */
  step?: number
  className?: string
  /** what a screen reader hears; defaults to the value */
  label?: string
}) {
  const s = typeof value === 'number' ? value.toLocaleString('es-AR') : value
  const chars = [...s]
  const nDigits = chars.filter(isDigit).length
  let k = 0
  return (
    <span className={`odo ${className}`}>
      <span className="sr-only">{label ?? s}</span>
      {chars.map((ch, i) => {
        // key from the right, so 9 → 10 keeps the units drum and adds a tens drum
        const key = chars.length - i
        if (isDigit(ch)) {
          const d = delay + k++ * step
          return (
            <span key={key} className="odo-col" aria-hidden>
              <span className="odo-ghost">{ch}</span>
              <span className="odo-strip" style={{ ['--n' as string]: Number(ch) + 10, ['--od' as string]: `${d}ms` } as CSSProperties}>
                {DRUM.map((n, j) => <span key={j}>{n}</span>)}
              </span>
            </span>
          )
        }
        return (
          <span key={key} className="odo-ch" aria-hidden style={{ ['--od' as string]: `${delay + Math.max(0, nDigits - 1) * step + 250}ms` } as CSSProperties}>
            {ch === ' ' ? ' ' : ch}
          </span>
        )
      })}
    </span>
  )
}

/** Text that arrives word by word out of a soft blur (lines, tips, titles). */
export function BlurWords({ text, delay = 0, step = 38, className = '' }: { text: string; delay?: number; step?: number; className?: string }) {
  const words = text.split(/\s+/).filter(Boolean)
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      {words.map((w, i) => (
        <span key={i} aria-hidden>
          <span className="blur-word" style={{ ['--bd' as string]: `${delay + i * step}ms` } as CSSProperties}>{w}</span>
          {i < words.length - 1 ? ' ' : ''}
        </span>
      ))}
    </span>
  )
}
