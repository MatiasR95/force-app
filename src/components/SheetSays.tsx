import type { ExerciseRow } from '../lib/types'
import { unshown } from '../lib/coverage'
import { Quote } from 'lucide-react'

/** The safety net under the parser: when the coach's cell says something the screen
 *  above doesn't, their own words show, as written. Silent the rest of the time. */
export function SheetSays({ ex, week, className = '' }: { ex: ExerciseRow; week: number; className?: string }) {
  const miss = unshown(ex, week)
  if (!miss) return null
  return (
    <div className={`sheet-says ${className}`}>
      <Quote size={12} className="text-gold/70 shrink-0 mt-[0.15rem]" aria-hidden />
      <span className="min-w-0 break-words"><span className="text-white/45">En la planilla: </span>{miss.raw}</span>
    </div>
  )
}
