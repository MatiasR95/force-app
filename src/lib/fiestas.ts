// FIESTAS · the Christmas season, Argentine style. The tree goes up on December 8
// (Inmaculada Concepción) and comes down on January 6 (Reyes), so that is the
// window the app dresses up for. Decided ON THE DEVICE from the local date, like
// eventTheme: no redeploy, no flag to flip, it lights up and goes away on its own.
//
// Phases inside the window drive what each surface shows:
//   adviento   Dec 8–23  advent calendar on Inicio, snow, lights, hats
//   nochebuena Dec 24    the last door, "Feliz Nochebuena" in the evening
//   navidad    Dec 25    the greeting card replaces the calendar
//   fin        Dec 26–Jan 1  fireworks (existing fin-de-año theme), lights stay up
//   reyes      Jan 2–6   lights only, until the tree comes down

export type FiestasPhase = 'adviento' | 'nochebuena' | 'navidad' | 'fin' | 'reyes'

export interface Fiestas {
  phase: FiestasPhase
  /** day of December (1–31) or 0 in January */
  day: number
  /** whole days until December 24 (0 on the day itself, negative after) */
  toNochebuena: number
  /** the advent door that opens today (1–24), or null outside the calendar */
  door: number | null
  /** the season's Christmas year (Dec 2026 and Jan 2027 both → 2026) */
  year: number
}

/**
 * "Today" for seasonal decoration only — never for training dates. A `?fecha=YYYY-MM-DD`
 * on the URL previews another day (kept for the tab's session), so the season can
 * be checked before it starts. Training, sessions and records keep using the real
 * clock through store.localDate().
 */
export function seasonNow(): Date {
  try {
    const q = new URLSearchParams(location.search).get('fecha')
    if (q) sessionStorage.setItem('force.fecha', q)
    const v = q ?? sessionStorage.getItem('force.fecha')
    const m = v?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (m) {
      const now = new Date()
      return new Date(+m[1], +m[2] - 1, +m[3], now.getHours(), now.getMinutes())
    }
  } catch { /* no storage / no location (tests) */ }
  return new Date()
}

export function fiestas(date: Date = seasonNow()): Fiestas | null {
  const m = date.getMonth() + 1, d = date.getDate()
  const dec = m === 12, jan = m === 1
  if (!(dec && d >= 8) && !(jan && d <= 6)) return null
  const year = dec ? date.getFullYear() : date.getFullYear() - 1
  const nb = new Date(year, 11, 24)
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const toNochebuena = Math.round((nb.getTime() - today.getTime()) / 86_400_000)
  const phase: FiestasPhase = jan
    ? (d === 1 ? 'fin' : 'reyes')
    : d <= 23 ? 'adviento' : d === 24 ? 'nochebuena' : d === 25 ? 'navidad' : 'fin'
  return { phase, day: dec ? d : 0, toNochebuena, door: dec && d <= 24 ? d : null, year }
}

/** Snow falls while it is still "before Christmas" (fireworks take over after). */
export const snowing = (f: Fiestas | null) => !!f && (f.phase === 'adviento' || f.phase === 'nochebuena' || f.phase === 'navidad')

// ---- the advent calendar --------------------------------------------------------
// One small gift per door, Dec 1–24. Doors before today are already open (the app
// dresses up on the 8th, nobody should feel they missed a week); today's is the one
// to open. Plain, warm, useful — the way FORCE talks, no slogans.

export const REGALOS: string[] = [
  /* 1 */ 'Diciembre arrancó. Para cerrar bien el año alcanza con no soltarlo.',
  /* 2 */ 'Tomá más agua de la que creés necesitar. El calor de diciembre se lleva más de lo que parece.',
  /* 3 */ 'Dormir bien también es entrenar. Esta semana probá acostarte media hora antes.',
  /* 4 */ 'Una caminata corta después de comer ayuda a la digestión y despeja la cabeza.',
  /* 5 */ 'Las fiestas cambian la rutina, no el objetivo. Si un día no llegás a venir, moverte 20 minutos en casa ya suma.',
  /* 6 */ 'Dale las gracias a quien entrena al lado tuyo. Nadie llega solo a ningún lado.',
  /* 7 */ 'Mirá tus récords del año en el Panel. Avanzaste más de lo que te acordás.',
  /* 8 */ 'Hoy se arma el arbolito. Que cada esfera sea algo que lograste este año.',
  /* 9 */ 'Antes de una serie pesada, tomá aire, apretá el abdomen y recién ahí bajá. Así la espalda queda firme.',
  /* 10 */ 'Sumá proteína en cada comida. Te ayuda a recuperarte aunque la semana venga cargada.',
  /* 11 */ 'Si el calor aprieta, entrená temprano o al caer el sol. El cuerpo lo agradece.',
  /* 12 */ 'Una buena entrada en calor vale más que una serie extra. No la saltees.',
  /* 13 */ 'Escribile a alguien de FORCE que hace mucho no ves. La familia también se cuida afuera.',
  /* 14 */ 'Lo que entrenaste este año no se pierde en dos semanas de fiestas. Disfrutá tranquilo.',
  /* 15 */ 'Cinco minutos de estiramiento al final de la sesión. Tu espalda te lo va a agradecer en la mesa larga.',
  /* 16 */ 'Si brindás, tomá un vaso de agua entre copa y copa. Al otro día se nota.',
  /* 17 */ 'Pensá un objetivo para el año que viene. Uno solo, concreto, y contáselo a tu coach.',
  /* 18 */ 'Diez minutos de movilidad en casa también cuentan. No todo pasa en la sala.',
  /* 19 */ 'En la mesa, comé despacio. Disfrutá sin culpa y sin apuro.',
  /* 20 */ 'Si te vas de viaje, una banda elástica entra en cualquier valija y alcanza para mantenerte activo.',
  /* 21 */ 'Hoy es el día más largo del año. Aprovechá la luz y salí a caminar un rato.',
  /* 22 */ 'Escuchá al cuerpo: si pide descanso, descansar también es parte del plan.',
  /* 23 */ 'Mañana es Nochebuena. Si entrenás hoy, llegás a la mesa más liviano.',
  /* 24 */ 'Gracias por entrenar con nosotros este año. Que la pases lindo con los tuyos. Feliz Nochebuena.',
]

const KEY = (y: number) => `force.adviento.${y}`

export function openedDoors(year: number): Set<number> {
  try { return new Set(JSON.parse(localStorage.getItem(KEY(year)) || '[]') as number[]) } catch { return new Set() }
}
export function openDoor(year: number, n: number): void {
  try {
    const s = openedDoors(year); s.add(n)
    localStorage.setItem(KEY(year), JSON.stringify([...s].sort((a, b) => a - b)))
  } catch { /* private mode */ }
}
