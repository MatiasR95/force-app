import { doneNotesByRow } from './done'
import type {
  Routine, RoutineDay, RoutineMeta, ExerciseRow, Load, Technique, SectionTag, WeekCell, Block,
} from './types'
import { slugify, classifyPattern, deburr } from './normalize'
import { latestStart } from './planStart'

// ---- cell helpers -------------------------------------------------------

// Cells can hold hard line breaks (coaches type "Sentadilla ⏎ 4x4 20kg x lado" in a
// single week cell). Flatten them to spaces so one cell = one parseable string.
// A cell holding an in-cell image (the FORCE logo on every tab) comes through as an
// object ({ valueType: 'IMAGE' }) — never text. Stringified it read "[object Object]"
// and opened a phantom section with that title.
const norm = (v: unknown): string =>
  (v == null || typeof v === 'object' ? '' : String(v)).replace(/[\r\n]+/g, ' ').replace(/[ \t]+/g, ' ').trim()

// Google Sheets turns a rep scheme typed as "10-10" or "15-12-10" into a DATE, and the
// backend hands it over as an ISO datetime ("2026-10-10T03:00:00.000Z" = 10-10). Real
// cases in REPETICIONES: Carina "10-10", Julieta/Valentina "15-12-10" (→ 15/12/2010).
// Rebuild what the coach typed: day-month, plus the year's last two digits when it was
// typed too (a year far from today can only come from a third number).
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/
function repsCell(v: unknown): string {
  const s = norm(v)
  const m = s.match(ISO_DATE)
  if (!m) return s
  const [y, mo, d] = [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)]
  if (y < 1950) return s // a time of day (1899-12-30T…), not a typed scheme
  const typedYear = Math.abs(y - new Date().getFullYear()) > 1
  return typedYear ? `${d}-${mo}-${String(y % 100).padStart(2, '0')}` : `${d}-${mo}`
}

const SECTION_TITLES: Record<SectionTag, string> = {
  warmup: 'Entrada en calor',
  ramp: 'Series de aproximación',
  big: 'The Big One',
  accessory: 'Accesorios',
  finisher: 'Finishers',
  core: 'Zona media',
  hiit: 'HIIT',
  other: 'Trabajo',
}

// Sections performed as a circuit (all exercises together, N rounds) by default.
const CIRCUIT_TAGS = new Set<SectionTag>(['accessory', 'finisher', 'core', 'hiit', 'other'])

// Map a column-A label to a canonical section { tag, title }.
function tagInfo(a: string): { tag: SectionTag; title: string } | null {
  const s = deburr(a)
  if (!s) return null
  if (!/[a-z]/.test(s)) return null // not a real label (e.g. "??!!") → let it warn
  if (/^(?:dia|day)\s*\d+/.test(s)) return null
  if (s.includes('warm') || s.includes('entrada en calor')) return { tag: 'warmup', title: SECTION_TITLES.warmup }
  if (s.includes('big one')) return { tag: 'big', title: SECTION_TITLES.big }
  if (s.startsWith('acc')) return { tag: 'accessory', title: SECTION_TITLES.accessory }
  if (s.startsWith('fini')) return { tag: 'finisher', title: SECTION_TITLES.finisher } // FINISHERS / FINIISHERS
  // "HIIT", "HIT", "HIIIT", "HIIT A" — coaches spell it every way
  if (/\bhi+t\b/.test(s) || s.includes('metabol')) {
    // keep the letter a coach uses to tell circuits apart: "HIIT A" / "HIIT B"
    const v = a.trim().match(/^hi+t\s+(\(?(?:opci[oó]n\s+)?[a-z0-9]\)?)$/i)
    return { tag: 'hiit', title: v ? `${SECTION_TITLES.hiit} ${v[1].toUpperCase()}` : SECTION_TITLES.hiit }
  }
  if (s.includes('core') || s.includes('zona media') || s.includes('abdomin')) return { tag: 'core', title: SECTION_TITLES.core }
  // unknown label → its own circuit-capable section, titled as written
  return { tag: 'other', title: titleCase(a) }
}

const titleCase = (s: string): string =>
  s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).trim()

// A block code in column B ("1.a", "2.b", "3)c") — the coded-superset layout.
const BLOCK_CODE = /^\d+(?:\s*[.)]\s*[a-z])+\s*$/i // "1.a", "3)c", nested "3.b.a"
const codeKey = (code: string): string => code.toLowerCase().replace(/[\s.)]+/g, '.')

// A numbered day marker in column A: "DÍA 1", "DIA 1", or English "DAY 1".
const isDayMarker = (a: string): RegExpMatchArray | null => deburr(a).match(/^(?:dia|day)\s*(\d+)/)

// A weekday-name day marker — some coaches label a day "SÁBADOS"/"LUNES" instead
// of "DÍA N" (e.g. a Saturday session). These get a sequential day number.
const isWeekdayMarker = (a: string): boolean =>
  /^(lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)\b/.test(deburr(a))

// Canonical "DÍA N" label, preserving any trailing descriptor ("DÍA 1 - Tren sup").
const dayLabel = (a: string): string => a.toUpperCase().replace(/^(?:DAY|DIA)(?=\s*\d)/, 'DÍA')

// Scan a row (from col F onward) for "Semana N" per-week column headers. These
// can sit on the "DÍA N" marker row OR on the "EJERCICIO ..." header row,
// depending on how the coach laid out the sheet — so we look on both.
function scanWeekCols(cells: string[]): Array<{ week: number; col: number }> {
  const out: Array<{ week: number; col: number }> = []
  for (let i = 5; i < cells.length; i++) {
    const cell = norm(cells[i])
    // accept "Semana 9" and the reversed "9 semana" / "9na semana" coaches also write
    const wm = cell.match(/semana\s*(\d+)/i) || cell.match(/(\d+)\s*(?:ª|°|na|da|er|ra)?\s*semana/i)
    if (wm) out.push({ week: parseInt(wm[1], 10), col: i })
  }
  return out
}

// "per side" loads — coaches write it many ways (es/en): "x lado", "/lado",
// "por lado", "x side", "per side", "e/side" (each side), "p/side".
// …and "XL", the shorthand several coaches use ("13,75kg (XL)", "6 XL").
const PER_SIDE = /x\s*lado|\/\s*lado|por\s*lado|p\/\s*lado|x\s*side|per\s*side|e\/?\s*side|p\/\s*side|\bxl\b/i

// ---- value parsers ------------------------------------------------------

const toNum = (s: string): number | null => {
  const m = s.replace(',', '.').match(/-?\d+(?:\.\d+)?/)
  return m ? parseFloat(m[0]) : null
}

// A set/rep scheme ("5X4", "6 x 4") — never a weight, even though it leads with a
// number. Coaches write whole prescriptions into OBSERVACIONES and into week cells.
const SCHEME = /\d+\s*[xX]\s*\d+/g

// Resistance-band colours as coaches actually write them — any gender, singular or
// plural ("Naranjas", "Violetas", "GRISES"): the load IS the band.
const BAND = /\b(banda[s]?\s+(?!(?:en|de|del|la|el|los|las|con|y|a|al|para)\b)\w+|gris(?:es)?|verdes?|roj[ao]s?|negr[ao]s?|azul(?:es)?|amarill[ao]s?|violetas?|naranjas?|rosas?|celestes?|marron(?:es)?)\b/i
// the colour alone — preferred over "banda <word>" when both appear: "Swing c/banda KB
// Roja" is a red band, not a band called "KB"
// ("Banda Azul" keeps its word)
// ("Rosa/Celeste" is one kettlebell of each: both stay)
const COLOR = '(?:gris(?:es)?|verdes?|roj[ao]s?|negr[ao]s?|azul(?:es)?|amarill[ao]s?|violetas?|naranjas?|rosas?|celestes?|marron(?:es)?)'
const BAND_COLOR = new RegExp(String.raw`\b((?:bandas?\s+)?${COLOR}(?:\s*(?:/{1,2}|[-–+]|\by\b)\s*${COLOR})?(?:\s+(?:agua|pastel))?)\b`, 'i')

/** "5kg + semana 1", "2kg - Semana 1": a weight told as a difference against another week. */
export const RELATIVE_LOAD = /(\d+(?:[.,]\d+)?)\s*(?:kgs?|kilos?)\s*([+\-–])[^\d]*?\bsemana\s*(\d+)/i

export function parseLoad(obs: string): Load {
  const raw = obs.trim()
  const perSide = PER_SIDE.test(raw)
  const bandMatch = raw.match(BAND_COLOR) ?? raw.match(BAND)
  // The weight is the number tagged "kg" — NOT simply the first number in the cell.
  // Real case (Matias, Agosto 2026): OBSERVACIONES = "5X4 43,75kg x lado" is a full
  // prescription; reading the first number showed the member a 5 kg squat instead of
  // 43,75. Only when no "kg" tag exists do we fall back to a bare number, and then
  // only after dropping any set×rep scheme ("25 X4 20 x lado" → 20). A bracketed
  // coach comment is never the prescription either ("60 x lado (la próxima subí
  // 2,5kg)" is 60), so brackets are ignored while hunting for the weight.
  // (an UNCLOSED bracket is a comment too — coaches forget the closing one)
  const outside = raw.replace(/\([^)]*\)/g, ' ').replace(/\([^)]*$/, ' ')
  // …unless the brackets are the ONLY place a weight appears: "3X5 (40kg)", "6X4
  // (62,5kg)", "RIR: 2 (35kg por lado)" (Dec 2026 audit — Gonzalo Melo, Julián
  // Bruzzone, Joaqui Hernandez). Nothing outside competes, so the bracket IS the load.
  // A band outside still wins ("Rojas (hice fuerza alternada 6kg)" is a red band).
  const outsideNums = outside.replace(SCHEME, ' ').replace(/\d+\s*\+\s*\d+/g, ' ')
    .replace(/\brir\s*:?\s*\d+(?:\s*-\s*\d+)?/gi, ' ').replace(/\d+\s*%/g, ' ')
  const outsideHasLoad = /\d/.test(outsideNums) || BAND.test(outside) || BAND_COLOR.test(outside)
  // (only next to a prescription: a cell that is ALL bracket is a comment — "(pasé a
  // barra con 7,5kg x lado e hice 8 repeticiones"), unless the bracket opens on the
  // weight itself: a week cell's "3X5 (40kg)" reaches here as just "(40kg)")
  const bracketIsLoad = !!outside.trim() || /^\(\s*\d+(?:[.,]\d+)?(?:\s*[-–/]\s*\d+(?:[.,]\d+)?)*\s*kg/i.test(raw)
  const scan = (!outsideHasLoad && bracketIsLoad && /\d\s*kg/i.test(raw) ? raw.replace(/[()]/g, ' ') : outside)
    // "RIR:1 - 32 1/2kg" is 32,5 (it read 1), "Mismos kg semana 1/ 30 kg" is 30
    .replace(/\brir\s*:?\s*\d(?:\s*-\s*\d(?![\d.,]))?(?!\d)\s*[-–/]?/gi, ' ')
    .replace(/\bsemana\s*\d+\s*\/?/gi, ' ')
    .replace(/(\d)\s+1\/2(?=\s*kg)/gi, '$1.5')
  // (a leading "-" is a sign only when no number sits right before it: "22,5-20kg"
  // is a descending dumbbell range that starts at 22,5, not a -20 kg load)
  // A slash range reads the same way: "MC 22,5/25kg", "8/10kg x lado" start at the
  // first (lighter) weight — prefilling the heavier one is the riskier mistake.
  const range = scan.match(/(\d+(?:[.,]\d+)?)\s*[-–/]\s*\d+(?:[.,]\d+)?\s*kg/i)
  const single = scan.match(/([+↑↓]?)\s*(-?\d+(?:[.,]\d+)?)\s*kg/i)
  const kg = range ? ['', '', range[1]] : single
  let value: number | null = null
  let delta = false
  if (kg) {
    value = toNum(kg[2])
    // "+5kg" / "↑2,5kg" is an INCREMENT on last week's weight, not the weight itself
    // (…but "9+8kg" is a drop set and "Verde+10kg" a band plus ten: nothing to add there)
    const before = scan.replace(SCHEME, (m) => ' '.repeat(m.length)).slice(0, range ? 0 : single?.index ?? 0)
    delta = (kg[1] === '+' && !new RegExp(`(?:\\d(?:\\s*kg)?|${COLOR})\\s*$`, 'i').test(before)) || kg[1] === '↑' || kg[1] === '↓'
    if (kg[1] === '↓' && value != null) value = -value
  } else {
    // (a two-part rep count "8+8" isn't a weight either)
    // …and a percentage is an intensity, not kilos: "80% (32,5kg x lado)" is 32,5 per
    // side (real case, Macarena Martínez — it showed an 80 kg-per-side squat)
    const bare = scan.replace(SCHEME, ' ').replace(/\d+\s*\+\s*\d+/g, ' ')
      .replace(/\d+(?:[.,]\d+)?\s*%/g, ' ')
      // "MC: 17,5" / "MC 20/KB Violeta" — the dumbbell's weight (Alma Barrios, Rodrigo V.)
      .replace(/^\s*(?:mc|mancuernas?)\s*:?\s*(?=\d)/i, '')
      // "3 75 x lado" is 3,75 with the comma lost; "12 1/2" is 12,5
      .replace(/^(\s*\d{1,3})\s+(25|5|50|75)(?=\s*(?:x\s*lado|por\s*lado|\/\s*lado|$))/i, '$1.$2')
      .replace(/^(\s*\d+)\s+1\/2\b/, '$1.5')
      .trim()
    // A bare number is a weight only when nothing says it counts something else:
    // "10/15 segundos entre mini series" (rest), "30¨ X3" (time), "4 ladrillos" /
    // "5/6 placas" (machine stack), "2 KB Amarillas" (two bells), "2-0-2" (tempo),
    // "14 con violetas, 14 sin" (reps). Showing those as kilos was wrong on the card
    // and in the plate calculator (Dec 2026 audit).
    const counts = /^\d+(?:[.,]\d+)?(?:\s*\/\s*\d+(?:[.,]\d+)?)?\s*(?:["¨'’´″”]|seg|s\b|ladrillos?|placas?|kbs?\b|kettlebells?|con\b|sin\b|reps?\b)/i
    const tempo = /^\d+\s*-\s*\d+\s*-\s*\d+/
    if (/^-?\d/.test(bare) && !counts.test(bare) && !tempo.test(bare)) value = toNum(bare)
    else if (/\d\s*%/.test(scan)) {
      const inner = raw.match(/(\d+(?:[.,]\d+)?)\s*kg/i)
      if (inner) value = toNum(inner[1])
    }
  }
  const load: Load = { value, perSide, unit: 'kg', raw }
  // "5kg + semana 1": five more than what the member lifted in week 1. The app showed a
  // 5 kg deadlift. It can't do that sum, so it says what the coach said.
  const rel = raw.match(RELATIVE_LOAD)
  if (rel) {
    load.value = null
    load.label = `${rel[1].replace('.', ',')} kg ${rel[2] === '+' ? '+' : '–'} semana ${rel[3]}`
    return load
  }
  // "8/9kg", "12,5 - 10 kg", "10kg+9kg": every number is the coach's, not just the first
  const many = value != null && !delta
    ? scan.replace(SCHEME, ' ').match(/\d+(?:[.,]\d+)?(?:\s*(?:kg)?\s*(?:[-–/+]|\b[aoy]\b)\s*\d+(?:[.,]\d+)?)+(?=\s*(?:kg|g\b)|\s*(?:x|por)\s*lado|\s*$)/i) : null
  if (many) {
    const nums = many[0].match(/\d+(?:[.,]\d+)?/g)!.map((n) => String(toNum(n)).replace('.', ','))
    const drop = /\+/.test(many[0]) || /\by\b/i.test(many[0])
    const first = toNum(nums[0])
    if (new Set(nums).size > 1 && nums.length <= 4 && nums.some((n) => toNum(n) === value)) {
      load.shown = nums.join(drop ? ' + ' : '/')
      load.value = first // a drop set opens on it, and a range is safer from its start
    }
  }
  if (delta) load.delta = true
  if (bandMatch && value == null) load.band = bandMatch[0]
  // "8x4 sin carga" takes the weight off; read as "no weight written" it kept last week's
  if (value == null && !load.band && /^\(?\s*sin\s+(?:carga|peso|kg|lastre)\s*\)?$/i.test(raw)) load.none = true
  // "10X3 5 ladrillos": the stack moved up a brick. ("1 ladrillo más" is an increment, not the load.)
  const bricks = !load.none && value == null && !load.band ? raw.match(/\d+(?:\s*[/a]\s*\d+)?\s*(?:ladrillos?|placas?)\b(?!\s*(?:m[aá]s\b|\+))/i) : null
  if (bricks) load.label = bricks[0]
  return load
}

// A pause/hold mark: "+1\"", "+ 2¨", "+5\" finales". It rides on a lift or a rep count —
// never a separate exercise, and never a HIIT work-time.
const PAUSE_MARK = /\+\s*\d+\s*(?:["¨'’´″”]|seg\b|s\b)/gi

const SEC = String.raw`["¨'’´″”]{1,2}`
const TEMPO_FULL = /(?:tempo\s*:?\s*)?\b(\d)\s*:\s*(\d)\s*:\s*(\d)\b|tempo\s*:?\s*(\d)\s*[-.]\s*(\d)\s*[-.]\s*(\d)\b/i
const TEMPO_ONE = new RegExp(String.raw`tempo\s*:?\s*(\d{1,2})(?!\s*[:\d])|(\d{1,2})\s*${SEC}\s*(?:de\s*)?tempo`, 'i')
const PAUSE_SPEC = new RegExp(String.raw`pausas?\s*(?:de\s*)?(\d+)\s*(?:${SEC}|seg)|(\d+)\s*${SEC}\s*(?:de\s*)?pausa|\bc\/\s*(\d+)\s*${SEC}`, 'i')
const ONE_HALF = /\b1\s*(?:[.,]\s*5|½|1\/2)\s*reps?\b/i

/**
 * HOW to do the lift, as opposed to how much: "Sentadillas Tempo 3¨", "Pausa 2¨",
 * "5X4 c/1¨", "1,5 reps". Coaches write it inside the "Semana N" cell, and until Dec
 * 2026 only the base row was read for it — on Matías' variation week the app said
 * "Sentadillas" for a tempo squat. A HIIT cell's "15" de Pausa" is rest, not a spec.
 */
export function parseSpecs(text: string): Technique[] {
  if (/trabajo|entre\s+series/i.test(text)) return []
  const out: Technique[] = []
  const full = text.match(TEMPO_FULL)
  const one = full ? null : text.match(TEMPO_ONE)
  if (full) out.push({ type: 'tempo', value: [full[1] ?? full[4], full[2] ?? full[5], full[3] ?? full[6]].join(':') })
  else if (one) out.push({ type: 'tempo', value: `${one[1] ?? one[2]}″` })
  const pause = text.match(PAUSE_SPEC)
  if (pause) out.push({ type: 'pause', seconds: parseInt(pause[1] ?? pause[2] ?? pause[3], 10) })
  if (ONE_HALF.test(text)) out.push({ type: 'oneHalf' })
  return out
}

export function parseTechniques(name: string, reps: string, obs: string): Technique[] {
  const hay = `${name} ${reps} ${obs}`
  const t: Technique[] = []
  const tempo = hay.match(/(\d:\d:\d)/)
  if (tempo) t.push({ type: 'tempo', value: tempo[1] })
  // "+1\"" on the lift or the reps, or bracketed on the reps: "10 (2\")"
  const pause = hay.match(/\+\s*(\d+)\s*["¨'’´″”]/) ?? reps.match(/\(\s*\+?\s*(\d+)\s*["¨'’´″”][^)]*\)/)
  if (pause) t.push({ type: 'pause', seconds: parseInt(pause[1], 10) })
  for (const s of parseSpecs(hay)) if (!t.some((x) => x.type === s.type)) t.push(s)
  if (/myo\s*reps?/i.test(hay)) t.push({ type: 'myoreps' })
  const cluster = hay.match(/cluster\s*(\d+)?\s*["¨'']?/i)
  if (cluster) t.push({ type: 'cluster', restSeconds: cluster[1] ? parseInt(cluster[1], 10) : null })
  const band = obs.match(BAND)
  if (band) t.push({ type: 'band', color: band[1] })
  if (PER_SIDE.test(hay)) t.push({ type: 'perSide' })
  if (/amrap|al\s*fallo|max/i.test(hay)) t.push({ type: 'amrap' })
  return t
}

function extractNote(obs: string, load: Load): string {
  if (load.value == null) return load.band ? '' : obs.trim()
  return obs.replace(/-?\d+(?:[.,]\d+)?\s*kg/i, '').replace(PER_SIDE, '').replace(/\s+/g, ' ').trim()
}

// Non-linear per-series rep plans some athletes use instead of a flat reps×sets
// (controlled wave/volume loading). Two notations:
//   "4X1+3X3"    → one set of 4 + three sets of 3  → [4,3,3,3]
//   "10-10-8-8"  → reps per set, listed            → [10,10,8,8]
// Returns the expanded per-series reps + any trailing text (a weight/band).
export function parseSeriesPlan(raw: string): { plan: number[]; rest: string } | null {
  const s = raw.trim()
  // plus/X form (≥2 segments joined by "+"). A segment may also be a dash list of
  // single series: "4X2+3-2-2" → [4,4,3,2,2] (real case, Matias bench S7).
  const SEG = String.raw`(?:\d+\s*[xX]\s*\d+|\d+(?:\s*-\s*\d+)+)`
  const plus = s.match(new RegExp(String.raw`^(${SEG}(?:\s*\+\s*${SEG})+)(.*)$`))
  if (plus && /[xX]/.test(plus[1])) {
    const plan: number[] = []
    for (const seg of plus[1].split('+')) {
      const m = seg.match(/(\d+)\s*[xX]\s*(\d+)/)
      if (m) {
        const reps = parseInt(m[1], 10), sets = parseInt(m[2], 10)
        for (let k = 0; k < sets; k++) plan.push(reps)
      } else {
        plan.push(...seg.split('-').map((n) => parseInt(n.trim(), 10)))
      }
    }
    return plan.length && plan.every((n) => !Number.isNaN(n)) ? { plan, rest: plus[2].trim() } : null
  }
  // dash form — require ≥3 numbers so a 2-number rep range ("8-12") isn't mistaken
  // for a 2-set plan.
  const dash = s.match(/^(\d+(?:\s*-\s*\d+){2,})(.*)$/)
  if (dash) {
    const plan = dash[1].split('-').map((n) => parseInt(n.trim(), 10)).filter((n) => !Number.isNaN(n))
    if (plan.length >= 3) return { plan, rest: dash[2].trim() }
  }
  return null
}

/** Series at different loads in one cell: "3X3 50kg + 5X1 45kg x lado" is three triples
 *  at 50 and a back-off set of five at 45. The app used to keep the first weight and
 *  the PREVIOUS week's series count, so the back-off work never showed. */
export function parseLoadedPlan(raw: string): { plan: number[]; kg: number[] } | null {
  const segs = raw.split('+').map((s) => s.trim())
  if (segs.length < 2) return null
  const plan: number[] = [], kg: number[] = []
  for (const s of segs) {
    const m = s.match(/^(\d+)\s*[xX]\s*(\d{1,2})\s+(?:a\s+)?(\d+(?:[.,]\d+)?)\s*kg\s*(?:(?:x|\/|por)\s*lado)?$/i)
    if (!m) return null
    for (let k = 0; k < parseInt(m[2], 10); k++) { plan.push(parseInt(m[1], 10)); kg.push(parseFloat(m[3].replace(',', '.'))) }
  }
  return plan.length <= 20 ? { plan, kg } : null
}

// ---- per-week exercise substitutions ------------------------------------
// On a variation/deload week many coaches replace the LIFT inside the "Semana N"
// cell instead of adding a row: "Semana 4: 8X5 Polea Pronado 27,5kg x lado" for a
// base row of Dominadas. Until now the member trained that week seeing the base
// lift's name, animation and cues. Detection has to be conservative: most cells
// with letters are NOT swaps — they're band colours ("Naranjas"), technique notes
// ("NORMAL", "mas peso", "Tempo 2:2:0") or the member's own comments in brackets.
// So we strip everything that is known noise and only call it a swap when what's
// left actually NAMES an exercise (vocabulary vetted by the S&C coach).

// Head nouns that make a leftover phrase an exercise name.
const EXERCISE_NOUN = new RegExp([
  'sentadilla', 'squat', 'bulgara', 'zancada', 'estocada', 'desplante', 'lunge', 'split',
  'step ?up', 'subida', 'incorporacion', 'pistol', 'prensa', 'hack', 'sissy', 'hatfield',
  'peso muerto', 'deadlift', 'rdl', 'hip thrust', 'buenos dias', 'good ?morning', 'ghd',
  'puente', 'gluteo', 'bisagra', 'hyper', 'nordic', 'isquio', 'swing', 'back extension',
  'remo', 'dominada', 'jalon', 'polea', 'pull ?over', 'face ?pull', 'pull ?apart', 'band ?pull', 'traccion', 'menton',
  'encogimiento', 'shrug', 'pajaro', 'biceps', 'curl',
  'press', 'flexion', 'flex\\b', 'fondos?', 'empuje', 'push ?up', 'militar', 'frances', 'tricep', // "Flex. Brazo"
  'apertura', 'vuelo', 'elevacion', 'patada', 'gemelos', 'calf',
  'caminata', 'carry', 'farmer', 'valijero', 'paseo', 'traslado',
  'abdominal', 'plancha', 'pallof', 'hollow', 'bird ?dog', 'dead ?bug', 'oblicuo',
  'rueda', 'ruedita', 'sierra', 'pasos', // "Pasos Banda" (lateral band walks)
  'cuadriceps', 'sillon', 'camilla', 'abduc', 'aduc', // machine/isolation work
  'complex', // "COMPLEX KB: Sentadilla Frontal 8+12X3 Peso Muerto Rumano" — a chain of lifts
].join('|'), 'i')

// Words that must NEVER, on their own, be read as an exercise: band colours (in
// every gender/plural, incl. ALL CAPS), technique/effort notes, filler.
const NOISE_WORD = new RegExp('^(?:' + [
  'naranjas?', 'verdes?', 'violetas?', 'rosas?', 'amarill[ao]s?', 'gris(?:es)?', 'roj[ao]s?',
  'negr[ao]s?', 'celestes?', 'azul(?:es)?', 'blanc[ao]s?', 'marr(?:o|ó)n(?:es)?',
  'orange', 'green', 'purple', 'yellow', 'gr[ae]y', 'red', 'black', 'blue', 'white', 'brown',
  'banda', 'bandas', 'goma', 'gomas',
  // NB: "peso" alone is NOT noise — it heads "Peso Muerto". The "mas peso" /
  // "menos peso" phrasings are stripped as phrases before tokenizing.
  'normal', 'mas', 'm(?:a|á)s', 'menos', 'tempo', 'pausa', 'pausado', 'sin', 'con',
  'explosivo', 'lento', 'myo', 'reps?', 'rep', 'cluster', 'dropset', 'serie', 'series',
  'x', 'lado', 'lad', 'side', 'per',
  'kg', 'kgs', 'idem', 'igual',
  '\\d+\\s*reps?', '\\d+\\s*seg(?:s|undos)?', // "6reps", "20seg"
].join('|') + ')$', 'i')

// Tokens that neither name an exercise nor end a phrase: bare numbers, connectors
// and stray signs. They must not SPLIT a name ("Tracciones a la frente",
// "Remo Landmine 1 brazo") but never start or end one either.
const SOFT_WORD = /^(?:a|al|de|del|la|el|los|las|y|o|e|con|sin|en|para|the)$/i
const isSoftToken = (t: string): boolean =>
  /^[+\-–]?\d+(?:[.,]\d+)?[+\-–]?$/.test(t) || /^[+\-–]+$/.test(t) || SOFT_WORD.test(deburr(t))

/**
 * The exercise a "Semana N" cell prescribes INSTEAD of the base one, or null when
 * the cell only tweaks the base lift. `base` is the base row's name, so a coach
 * simply restating it ("Sentadilla 4x4 20kg x lado") isn't read as a swap.
 */
export function detectSwap(raw: string, base: string): string | null {
  const s = raw
    .replace(/\([^)]*\)/g, ' ')          // member/coach comments: "(hice con amarillas)"
    .replace(PAUSE_MARK, ' ')            // "Gemelos KB+2¨" — the pause isn't part of the name
    .replace(/\b\d+\s*pasos\b/gi, ' ')   // "16 pasos X3" — a step COUNT, not the exercise
    .replace(/\b(?:m[aá]s|menos|mismo|igual)\s+(?:peso|carga)\b/gi, ' ') // "mas peso"
    .replace(/(?<![xX]\s*)\b\d+\s*\+\s*\d+\s*[xX]\s*\d+/g, ' ') // two-part reps × sets ("8+12X3"), not "5X1 + 4X3"
    .replace(/\d+\s*[xX]\s*\d+/g, ' ')   // set×rep schemes
    .replace(/\d+\s*\+\s*\d+/g, ' ')      // two-part reps ("10+10 Gemelos …")
    .replace(/\d+(?:[.,]\d+)?\s*kg\b/gi, ' ')
    .replace(/\bc\/\s*\w+/gi, ' ')       // "c/bandas", "c/barra"
    .replace(/\d+\s*:\s*\d+\s*:\s*\d+/g, ' ') // tempo
    .replace(/x\s*lad\s*o|x\s*lado|\/\s*lado|por\s*lado|x\s*side|per\s*side|e\/?\s*side/gi, ' ')
    .replace(/[."¨'´`;:!¿?/|]+/g, ' ')
  const tokens = s.split(/[\s,]+/).filter(Boolean)
  // longest run of consecutive real words
  let best: string[] = []
  let run: string[] = []
  const flush = () => {
    while (run.length && isSoftToken(run[run.length - 1])) run.pop()
    if (run.length > best.length) best = run
    run = []
  }
  for (const t of tokens) {
    if (isSoftToken(t)) { if (run.length) run = [...run, t]; continue }
    // ("Banda Verde+10kg Buenos Días": the colour keeps its "+" and still isn't the name)
    if (NOISE_WORD.test(deburr(t).replace(/\++$/, ''))) { flush(); continue }
    run = [...run, t]
  }
  flush()
  if (!best.length) return null
  const name = best.join(' ').trim()
  // the exercise has to be what the phrase is ABOUT: the head noun sits in the first
  // couple of words. Otherwise coach prose that merely mentions a lift ("trabajar el
  // remo mas lento") would be read as a substitution — and a wrongly detected swap
  // week drops out of the progression chain, silently under-loading later weeks.
  if (!EXERCISE_NOUN.test(deburr(best.slice(0, 2).join(' ')))) return null
  // A restatement of the base lift adds nothing — not a swap. Compared as sets of
  // singular word stems, so "Sentadillas Búlgaras" restates "Sentadilla Búlgara",
  // while a phrase that brings a NEW word is a real swap ("Sentadillas" →
  // "Sentadillas al banco" = box squat).
  const stems = (v: string) => new Set(deburr(v).split(/[^a-z0-9]+/)
    .filter((t) => t && !SOFT_WORD.test(t)).map((t) => t.replace(/(?:es|s)$/, '')))
  const baseStems = stems(base)
  const novel = [...stems(name)].filter((t) => !baseStems.has(t))
  if (!novel.length) return null
  // hand back the coach's own spelling: "Flexiones de brazo s/KB", "Abdominales 1/2
  // bisagra" (the tokenizer above turned the slashes into spaces)
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const asWritten = raw.match(new RegExp(best.map(esc).join(String.raw`[\s/.,"¨'´;:!¿?|]*`), 'i'))
  return asWritten ? asWritten[0].trim() : name
}

// Implement/range modifiers that turn the SAME lift into a variation for one week:
// "8X4 32,5kg x lado Mancuernas" is a dumbbell bench, "5X4 31,25kg x lado Pines" a pin
// press, "6X4 70kg c/bandas" a banded deadlift, "5X4 40kg x lado al banco" a box squat.
// None of them names a new exercise, so `detectSwap` rightly leaves them alone — but
// the member still trained a different thing: other implement (animation, plate calc),
// other range or resistance (not a mark for the records board). Deliberately NOT here:
// pauses and tempo (records keep them, see records.ts) and bare band colours (on a band
// exercise the colour IS the load, not a variation).
const VARIANT = new RegExp('\\b(?:' + [
  'mancuernas?', 'dumbbells?', 'db', 'kb', 'kettlebells?', 'pesa rusa', // implement
  'pines', 'pin press', 'al banco', 'box', 'cajon', 'deficit',           // range
  'c/ ?bandas?', 'con bandas?', 'c/ ?cadenas?', 'cadenas',                // resistance
  'landmine', 'smith', 'multipower', 'ssb', 'barra suiza', 'hex', 'trap ?bar', // bar / machine
  'sumo', 'agarre cerrado', 'inclinad[oa]', 'declinad[oa]',              // stance / angle
].join('|') + ')\\b', 'g')

/**
 * The modifier a "Semana N" cell adds to the base lift ("Mancuernas", "c/bandas",
 * "al banco"), or null. Only counts when the base name doesn't already carry it —
 * "Sentadilla al banco" restating itself is not a variation week.
 */
export function detectVariant(raw: string, base: string): string | null {
  const text = raw.replace(/\([^)]*\)/g, ' ').replace(/\([^)]*$/, ' ')
  const s = deburr(text)
  const b = deburr(base)
  // EVERY modifier counts: "Hex. c/déficit" is a deficit hex pull, and the record
  // matcher needs to see "déficit" to keep it off the hex board
  const mods = [...s.matchAll(VARIANT)]
    .filter((m) => !b.includes(m[0].replace(/^c\/\s*/, '').replace(/s$/, '')))
    // hand back the coach's own spelling (accents, capitals) for the display name
    // (deburr keeps the length of precomposed text, so the offsets line up)
    .map((m) => {
      // "2X3 sin cajón" is the lift WITHOUT the box — reading it as "… cajón" said
      // the opposite (Renata Tiberi)
      const without = text.slice(0, m.index!).match(/(?:\bsin|\bs\/)\s*$/i)
      const from = without ? m.index! - without[0].length : m.index!
      return text.slice(from, m.index! + m[0].length)
    })
  return mods.length ? mods.join(' ') : null
}

/**
 * Drop a leading restatement of the base lift so the prescription behind it parses:
 * "Sentadilla +1\" 5x4 21,25kg x lado" → "5x4 21,25kg x lado". Only strips text BEFORE
 * the first set×rep scheme, and only when every word in it belongs to the base name
 * (technique/pause marks aside) — so a real swap name is never silently discarded.
 */
function stripLeadingName(s: string, base: string): string {
  if (!base) return s
  const at = s.search(/\d+\s*[xX]\s*\d+/)
  if (at <= 0) return s
  const prefix = s.slice(0, at)
  if (/\d+(?:[.,]\d+)?\s*kg/i.test(prefix)) return s // a weight can't be part of a name
  const stem = (t: string) => deburr(t).replace(/(?:es|s)$/, '')
  const baseStems = new Set(deburr(base).split(/[^a-z0-9]+/).filter(Boolean).map(stem))
  const words = prefix.split(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+/).filter(Boolean)
  // only NUMBERS in front means the scheme itself starts earlier — "17+10X3",
  // "8-8-6-6X4", "7 a 1 X3" — never a name to drop (it used to chop them to
  // "10X3", "6X4", "1X3" and show the member the wrong reps)
  if (!words.some((w) => /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(w) && !SOFT_WORD.test(deburr(w)))) return s
  const known = words.every((w) => /^\d+$/.test(w) || SOFT_WORD.test(deburr(w)) || baseStems.has(stem(w)))
  return known ? s.slice(at) : s
}

/**
 * The warm-up line as its separate movements. Coaches chain them with "+" ("Remo Banda
 * 20 x 2 + Band Pull apart 8 x 2 + …"), but a "+" also marks a PAUSE ("Flexiones de
 * brazo + 1\" 8 x 2") or joins rep counts ("Pasos banda (6+6) x2", "12+10\"X2") — those
 * belong to the movement they sit on. So only a "+" followed by a WORD, outside
 * brackets, starts a new movement.
 */
export function splitWarmup(text: string): string[] {
  const out: string[] = []
  let cur = '', depth = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    if (ch === '+' && depth === 0 && /^\s*[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(text.slice(i + 1))) {
      out.push(cur)
      cur = ''
      continue
    }
    cur += ch
  }
  out.push(cur)
  return out.map((p) => p.trim()).filter(Boolean)
}

// A "Semana N" cell, e.g. "10X3", "2X4 28,75kg x lado", "3X1+2X3" (complex),
// "Mismo semana ant." (inherit previous week).
export function parseWeekCell(raw: string, week: number, col = -1, base = ''): WeekCell | null {
  // "10+1\"×3" — the multiplication sign is the coach's X (Cami VonWernich)
  const s = raw.trim().replace(/×/g, 'X')
  // a lone dash is the coach's "nothing new" — same as a blank cell
  if (!s || /^[-–—]+$/.test(s)) return null
  // "Mismo semana ant.", "mismo que semana pasada", "Mismo semana 4" (and the typo
  // "mismonque semana 4")
  if (/mism\w*\s+(?:que\s+)?(?:la\s+)?sem|sem(ana)?\s*(?:ant|pasada)|^=$|^idem$|^igual/i.test(deburr(s))) {
    // "Mismo semana 4" points at a SPECIFIC week, not simply the previous one — real
    // case (Rodri Leuzzi): S5 "Mismo semana 4", S8 "Mismo semana 7".
    const from = deburr(s).match(/sem(?:ana)?\s*(\d+)/)
    const cell: WeekCell = { week, reps: null, sets: null, load: null, raw: s, complex: false, inherit: true, col }
    if (from) {
      const n = parseInt(from[1], 10)
      if (n >= 1 && n < week) cell.inheritFrom = n
    }
    return cell
  }
  const swap = base ? detectSwap(s, base) : null
  // "Gemelos KB+2¨": the pause rides on the substitute's NAME, so it is how the lift is
  // done ("Gemelos KB · Pausa 2″"), not part of the reps ("15 + 2″")
  const at = swap ? s.indexOf(swap) : -1
  const mark = at >= 0 ? s.slice(at + swap!.length).match(new RegExp(String.raw`^\s*\+\s*\d+\s*${SEC}`)) : null
  const specs = parseSpecs(s)
  if (mark && !specs.some((x) => x.type === 'pause')) specs.push({ type: 'pause', seconds: parseInt(mark[0].replace(/\D+/g, ''), 10) })
  // same lift, other implement/range/resistance ("… Mancuernas", "c/bandas", "al banco")
  const variant = !swap && base ? detectVariant(s, base) : null
  const withSwap = (cell: WeekCell): WeekCell => {
    const c = specs.length ? { ...cell, specs } : cell
    return swap ? { ...c, name: swap }
      : variant ? { ...c, name: `${base.trim()} ${variant}`, variant: true } : c
  }
  // With the lift's NAME lifted out, what's left is an ordinary prescription — so
  // "Sentadillas al banco 6X4 40kg x lado" reads as 6×4 @ 40 kg per side instead of
  // falling into the unparseable "complex" bucket. Same when the coach merely RESTATES
  // the base lift ("Sentadilla +1\" 5x4 21,25kg x lado" — real case, Marisol).
  const body = (swap ? s.replace(swap + (mark?.[0] ?? ''), ' ') : stripLeadingName(s, base))
    // "10 c/1¨X4" is 10 reps with a 1″ pause, four times (it read as one second × 4)
    .replace(new RegExp(String.raw`\bc\/\s*\d+\s*${SEC}(?:\s*(?:de\s*)?pausa)?`, 'gi'), ' ')
    .replace(/\b(\d+)\s*pasos(?:\s*totales)?\s*(?=[xX]\s*\d)/i, '$1') // "16 pasos X3" = 16 × 3
    .replace(/\s+/g, ' ').trim()
    // load written BEFORE the scheme ("32,5kg x lado 2X5") → the usual "2X5 32,5kg x lado"
    .replace(/^(\d+(?:[.,]\d+)?\s*kg(?:\s*(?:x|\/|por)\s*lado)?)\s+(\d+\s*[xX]\s*\d+)\s*$/i, '$2 $1')
  // the sets number must not be the start of a weight: "10X 25kg" is 10 reps at 25 kg
  // (real case, Agu Rivera / Mili Franco S8), not 10 × 25 series
  const m = body.match(/^(\d+)\s*[xX]\s*(\d+)(?![.,]?\d|\s*kg)\s*(.*)$/i)
  // a missing space glued the series to the weight: "5X427kg x lado" = 5×4 @ 27 kg
  // (real case, Agustín Spinedi S4 — read as 427 kg it would prefill an absurd weight)
  const glued = !m && body.match(/^(\d+)\s*[xX]\s*(\d)(\d{2}(?:[.,]\d+)?\s*kg.*)$/i)
  if (glued) {
    return withSwap({ week, reps: parseInt(glued[1], 10), sets: parseInt(glued[2], 10), load: parseLoad(glued[3]), raw: s, complex: false, inherit: false, col })
  }
  const repsAtLoad = !m && body.match(/^(\d+)\s*[xX]\s+(\d+(?:[.,]\d+)?\s*kg.*)$/i)
  if (repsAtLoad) {
    return withSwap({ week, reps: parseInt(repsAtLoad[1], 10), sets: null, load: parseLoad(repsAtLoad[2]), raw: s, complex: false, inherit: false, col })
  }
  // three or more parts per set: "6+6+6X3", "5 + 5 + 5 X3" (a drop/mechanical set, or
  // one set of each side + both) — one target, done N times
  const multi = body.match(/^(\d+(?:\s*\+\s*\d+){2,})\s*[xX]\s*(\d+)\s*(.*)$/)
  if (multi) {
    const rest = multi[3].trim()
    return withSwap({ week, reps: null, sets: parseInt(multi[2], 10), load: rest ? parseLoad(rest) : null, raw: s, complex: false, inherit: false, col, repsRaw: multi[1].replace(/\s+/g, '') })
  }
  // what follows the scheme may be a weight, a band, a note or a pause ("10X4 + 5"
  // Finales", "25X3 + banda") — only ANOTHER scheme behind it ("5X1+4X3", "4X2+3-2-2")
  // makes it a per-series plan instead
  const moreScheme = (rest: string) => /\d\s*[xX]\s*\d|\+\s*\d+\s*(?:[xX]|-\s*\d)/.test(rest)
  if (m && !moreScheme(m[3])) {
    const rest = m[3].trim()
    const reps = parseInt(m[1], 10)
    // a pause/hold riding on the reps ("10X4 + 5\" Finales") is part of the target
    const hold = rest.match(/\+\s*(\d+)\s*["¨'’´″”]/)
    return withSwap({
      week,
      reps,
      sets: parseInt(m[2], 10),
      load: rest ? parseLoad(rest) : null,
      raw: s,
      complex: false,
      inherit: false,
      col,
      ...(hold ? { repsRaw: `${reps} + ${hold[1]}″` } : {}),
    })
  }
  // Bilateral / two-part reps × sets: "4+4x4", "10+8x3", "6+6x3 Gris" — "4+4" is ONE
  // set (4 per side, or 4+4 of two movements), done N times. Without this the set
  // count silently stayed on the previous week's (real case: Marisol's Skater squats
  // showed 3 series for the whole cycle while the coach wrote 4). A hold can ride on
  // the second part: "6 + 2\"X4", "10+2\"c/uX4" = 6 reps with a 2″ pause.
  // …twice, with different targets: "7+7X3+ 6+6X1" is three sets of 7+7 and one of 6+6
  // (asymmetric pull-ups). Read as one pair, the last set disappeared.
  const twoPairs = body.match(/^\d+\s*\+\s*\d+\s*[xX]\s*(\d{1,2})\s*\+\s*\d+\s*\+\s*\d+\s*[xX]\s*(\d{1,2})(?![\d.,]|\s*kg)\s*(.*)$/)
  if (twoPairs) {
    return withSwap({ week, reps: null, sets: parseInt(twoPairs[1], 10) + parseInt(twoPairs[2], 10), load: twoPairs[3].trim() ? parseLoad(twoPairs[3]) : null, raw: s, complex: true, inherit: false, col })
  }
  const pair = body.match(/^(\d+)\s*\+\s*(\d+)\s*(["¨'’´″”]\s*(?:c\/u)?)?\s*[xX]\s*(\d+)\s*(.*)$/)
  if (pair) {
    const rest = pair[5].trim()
    return withSwap({
      week,
      reps: null,
      sets: parseInt(pair[4], 10),
      load: rest ? parseLoad(rest) : null,
      raw: s,
      complex: false,
      inherit: false,
      col,
      repsRaw: pair[3] ? `${pair[1]} + ${pair[2]}″` : `${pair[1]}+${pair[2]}`,
    })
  }
  // reps per side × series: "8 x lado x3", "10x lado X4", "6 ladoX3" — and the "XL"
  // shorthand several coaches use (Dec 2026 audit: Rodrigo Valdovinos, Mariano
  // Améndola, Pilar Olmos, Pau Verderosa…): "6XL x4", "12 XL x3", "14 XLx3", "5xl x 4",
  // "8XL x3 15kg", plus "5xlado4", "6 x lado 4", "4xlado (8)x3" (the bracket is the
  // total) and a bare "10xlado" (series unchanged). The series number must not be
  // the start of a weight ("8 x lado 15kg" keeps its series).
  const side = body.match(/^(\d+)\s*(?:x\s*lado|lado|xl(?![a-wyz]))\s*(?:\(\s*\d+\s*\))?\s*(?:[xX]?\s*(\d{1,2})(?![\d.,]|\s*kg))?\s*(.*)$/i)
  // (not when another part follows: "7x lado + 12X3" is a two-part target, below)
  if (side && !/^\+/.test(side[3].trim())) {
    const rest = side[3].trim()
    return withSwap({ week, reps: parseInt(side[1], 10), sets: side[2] ? parseInt(side[2], 10) : null, load: rest ? parseLoad(rest) : null, raw: s, complex: false, inherit: false, col, repsRaw: `${side[1]} x lado` })
  }
  // reps counted as a total, in steps or as laps: "16totalesx4", "12 totales 10kg",
  // "12 pasos x lado", "8ida y vueltaX3" (Marisol, Rodrigo V., Mariela, Beatriz)
  const counted = body.match(/^(\d+)\s*(totales|pasos(?:\s*(?:totales|x\s*lado|por\s*lado))?|ida\s*y\s*vuelta)\s*(?:[xX]\s*(\d{1,2})(?![\d.,]|\s*kg))?\s*(.*)$/i)
  if (counted) {
    const rest = counted[4].trim()
    return withSwap({ week, reps: parseInt(counted[1], 10), sets: counted[3] ? parseInt(counted[3], 10) : null, load: rest ? parseLoad(rest) : null, raw: s, complex: false, inherit: false, col, repsRaw: `${counted[1]} ${counted[2].toLowerCase().replace(/\s+/g, ' ')}` })
  }
  // a hold written in brackets on the reps: "4 (4\") X4" = 4 reps holding 4″, 4 series
  const heldReps = body.match(/^(\d+)\s*\(\s*(\d+)\s*["¨'’´″”]\s*\)\s*[xX]\s*(\d+)\s*(.*)$/)
  if (heldReps) {
    const rest = heldReps[4].trim()
    return withSwap({ week, reps: parseInt(heldReps[1], 10), sets: parseInt(heldReps[3], 10), load: rest ? parseLoad(rest) : null, raw: s, complex: false, inherit: false, col, repsRaw: `${heldReps[1]} (${heldReps[2]}″)` })
  }
  // "12 con 15kg X3" — reps, then the weight, then the series (Cande Mazzey)
  const repsWith = body.match(/^(\d+)\s*con\s+(\d+(?:[.,]\d+)?\s*kg.*?)\s*[xX]\s*(\d{1,2})\s*$/i)
  if (repsWith) {
    return withSwap({ week, reps: parseInt(repsWith[1], 10), sets: parseInt(repsWith[3], 10), load: parseLoad(repsWith[2]), raw: s, complex: false, inherit: false, col })
  }
  // A cell that only moves the weight: "10kg x lado", "52,5kg x lado", "con 25 kg"
  // (Loli Maffia, Santi Maffia, Candela DeLuca). Reps and series stay as they were —
  // it used to land in the "complex" bucket and hide the reps behind the raw text.
  // (A lone "1" or "0" is not a weight: it needs a kg, a side or a "con".)
  const loadOnly = body.match(/^(con\s+)?(\d+(?:[.,]\d+)?)\s*(kg)?\s*(x\s*lado|por\s*lado|\/\s*lado)?$/i)
  if (loadOnly && (loadOnly[1] || loadOnly[3] || loadOnly[4])) {
    return withSwap({ week, reps: null, sets: null, load: parseLoad(body.replace(/^con\s+/i, '')), raw: s, complex: false, inherit: false, col })
  }
  // Rep counts in parts that the cases above don't cover: a hold or a side on ANY
  // part, or no series at all — "10+10 + 12\"X2", "15\" + 15\"X3", "14\"+14\"+14\"x3",
  // "8 + 6x lado X3", "7x lado + 12X3", "6+6" (series unchanged), "6 + 3 + 3 + 3"
  // (myo-reps: one set). The coach's target stays the label; the series count is real.
  const PART = String.raw`\d+(?![.,]\d)\s*(?:["¨'’´″”]|x\s*lado)?`
  const parts = body.match(new RegExp(String.raw`^(${PART}(?:\s*\+\s*${PART})+)\s*(?:c\/u\s*)?(?:[xX]\s*(\d{1,2})(?![\d.,]|\s*kg))?\s*(.*)$`, 'i'))
  if (parts) {
    const rest = parts[3].trim()
    const label = parts[1].replace(/["¨'’´”]/g, '″').replace(/\s*x\s*lado/gi, ' x lado').replace(/\s*\+\s*/g, ' + ').trim()
    return withSwap({ week, reps: null, sets: parts[2] ? parseInt(parts[2], 10) : null, load: rest ? parseLoad(rest) : null, raw: s, complex: false, inherit: false, col, repsRaw: label })
  }
  // a descending ladder per series: "7 a 1 X3" = 7, 6, … 1 reps, three times (it used
  // to be cut to "1X3", and on a swap week the 7 was read as 7 kg)
  const ladder = body.match(/^(\d+)\s*a\s*(\d+)\s*[xX]\s*(\d+)\s*(.*)$/i)
  if (ladder) {
    const rest = ladder[4].trim()
    const load = rest ? parseLoad(rest) : null
    return withSwap({ week, reps: null, sets: parseInt(ladder[3], 10), load, raw: s, complex: false, inherit: false, col, repsRaw: `${ladder[1]} a ${ladder[2]}` })
  }
  // a non-linear per-series plan ("4X1+3X3", "10-10-8-8") → expand to per-set reps
  const lp = parseLoadedPlan(body)
  if (lp) {
    const top = Math.max(...lp.kg)
    return withSwap({ week, reps: null, sets: lp.plan.length, load: { value: top, perSide: PER_SIDE.test(body), unit: 'kg', raw: s }, raw: s, complex: true, inherit: false, col, plan: lp.plan, planKg: lp.kg })
  }
  const sp = parseSeriesPlan(body)
  if (sp) {
    const load = /kg|banda|gris|verde|roja|negra|azul|amarill|violet|naranj/i.test(sp.rest) ? parseLoad(sp.rest) : null
    return withSwap({ week, reps: null, sets: sp.plan.length, load, raw: s, complex: true, inherit: false, col, plan: sp.plan })
  }
  // a timed HIIT/isometric override — "25¨X4", "30\"x3", "20 s" → work-time in
  // seconds (+ an optional trailing "×N" round count). Without this these fall to
  // the "complex" bucket and the per-week work-time is lost (the base 20″ shows on
  // every week even when Semana 6 says 25″).
  // …but a PAUSE mark ('+1"') is not work time, and neither is a stray second count in
  // a cell that already carries a reps×sets scheme.
  const secs = /\+\s*\d+\s*["¨'']/.test(body) || /\d+\s*[xX]\s*\d+/.test(body)
    ? null : parseTimeSec(body)
  if (secs != null) {
    // a band behind the time is still the load ("12¨X4 Azul" on an iso hip bridge),
    // and the round count then sits before it instead of at the end
    const band = body.match(BAND)
    const rounds = body.match(band ? /[x×]\s*(\d+)/i : /[x×]\s*(\d+)\s*$/i)
      ?? body.match(new RegExp(String.raw`^\d+\s*${SEC}\s*(\d)\s*$`)) // "30"3": the X fell off
    // "25" de Trabajo 10" de Pausa 20" Entre Series": THIS week's times, not last week's
    const times = body.match(new RegExp(String.raw`\d+\s*${SEC}`, 'g'))
    const timesRaw = times && times.length > 1 ? times.join(' ') : null
    // …and so is a weight: "15\" 17,5kg x lado" (a loaded hold, Emanuel Fernandez)
    const load = band ? parseLoad(band[0]) : /\d\s*kg/i.test(body) ? parseLoad(body) : null
    return withSwap({ week, reps: null, sets: rounds ? parseInt(rounds[1], 10) : null, load, raw: s, complex: false, inherit: false, col, timeSec: secs, ...(timesRaw ? { repsRaw: timesRaw } : {}) })
  }
  // A target in words or symbols, then the series: "4 - 6 - FX3 VERDE" (4, 6, then to
  // failure), "80%Fx3", "RIR:0X2", "ida, vuelta, idax3", "3 Rosas + 3X2". The label is
  // the coach's own and stays as written; the series count is real, so logging and
  // the circuit rounds follow it instead of the previous week's. Only when nothing
  // but a weight or a band follows, and the label holds no other scheme.
  const lab = body.match(/^(.{1,24}?)\s*[xX]\s*(\d{1,2})(?![\d.,]|\s*kg)\s*(.*)$/)
  if (lab && !/\d\s*[xX]|kg/i.test(lab[1]) && /\d|ida|vuelta|amrap|fallo|max|rir/i.test(lab[1])) {
    const rest = lab[3].trim()
    const restLoad = rest ? parseLoad(rest) : null
    if (!rest || ((restLoad!.value != null || restLoad!.band) && !/\d\s*[xX]\s*\d|\+/.test(rest))) {
      return withSwap({ week, reps: null, sets: parseInt(lab[2], 10), load: restLoad, raw: s, complex: false, inherit: false, col, repsRaw: lab[1].replace(/\s+/g, ' ').trim() })
    }
  }
  // couldn't cleanly split → keep raw, surface any weight. With the substituted lift's
  // name removed, a bare number left behind IS its weight ("remo pronado 12.5 6reps").
  // ("10+10" left behind by "10+10 Gemelos Open and closed" is a rep count, not kg)
  const load = /kg/i.test(body) || (swap && /^\d+(?:[.,]\d+)?(?!\s*\+|[.,]?\d)/.test(body)) ? parseLoad(body) : null
  return withSwap({ week, reps: null, sets: null, load, raw: s, complex: true, inherit: false, col })
}

// Work time in seconds from a reps cell: "30''", "30s", "40 seg", "30\"", "AMRAP 45¨",
// "10\"-10\"-10\"". A cell that ALSO counts reps is not timed work: "6+1\"" is 6 reps
// with a 1″ pause, "15+10¨" 15 reps then a 10″ hold, "12+2¨ excéntrica" a 2″ negative.
// Reading those as a 1–10 s work-time turned a bench press into "1 s" and the whole
// block into a HIIT circuit.
export function parseTimeSec(reps: string): number | null {
  const TIME = /(\d+)\s*(?:''|"|seg|segs|segundos|s\b|´´|¨|″|”)/i
  const m = reps.match(TIME)
  if (!m) return null
  const parts = reps.split('+').map((p) => p.trim()).filter(Boolean)
  if (parts.length > 1 && parts.some((p) => /\d/.test(p) && !TIME.test(p))) return null
  // "10 (2\")" — ten reps, the time in brackets is the pause on each
  if (/^\s*\d+\s*\(/.test(reps) && !TIME.test(reps.replace(/\([^)]*\)/g, ''))) return null
  return parseInt(m[1], 10)
}

// The per-client "Seguimiento" LOG sheet (timestamp | tipo | dia | ejercicio |
// kg_real | reps_real | rpe | nota) can be accidentally served as the routine if
// the backend picks the most-recently-modified sheet in the folder. Its header is
// an unmistakable signature — never render a log as a plan (would show rows like
// "set · d1-1 reps"). Defends the client even if the backend serves the wrong file.
function looksLikeLogSheet(rows: string[][]): boolean {
  // 1) the exact Seguimiento header signature
  for (let r = 0; r < Math.min(rows.length, 6); r++) {
    const cells = (Array.isArray(rows[r]) ? rows[r] : []).map((c) => deburr(norm(c)))
    if (cells.includes('timestamp') && (cells.includes('kg_real') || cells.includes('reps_real') || cells.includes('tipo')))
      return true
  }
  // 2) generic fallback: a log/export has an ISO datetime in column A on most rows
  //    (catches it even if the header row is renamed, missing, or a marker is prepended)
  const ISO = /^\d{4}-\d{2}-\d{2}t\d{2}:\d{2}/
  const dataRows = (Array.isArray(rows) ? rows : []).filter((row) => norm(row?.[0]))
  if (dataRows.length >= 5) {
    const iso = dataRows.filter((row) => ISO.test(deburr(norm(row[0])))).length
    if (iso / dataRows.length > 0.6) return true
  }
  return false
}

// ---- main ---------------------------------------------------------------

/**
 * Parse a routine sheet (2D cell array) into a structured Routine.
 * Tolerant: anything it can't classify is preserved in `raw` and surfaced in
 * `parsedWarnings`, never dropped or thrown.
 */
export function parseRoutine(rows: string[][], title = 'Rutina', notes?: Array<[number, number, string]>): Routine {
  // the app's own "lo que hizo" notes (name cell, or any cell of the row), by row
  const doneByRow = notes?.length ? doneNotesByRow(notes) : null
  const meta: RoutineMeta = { sessionsPerWeek: '', startDate: '', weeks: '', goal: '' }
  const starts: string[] = [] // every tab repeats the header, with its own start date
  const days: RoutineDay[] = []
  const warnings: string[] = []

  // a misrouted log/non-routine sheet must not be rendered as a plan
  if (looksLikeLogSheet(Array.isArray(rows) ? rows : [])) {
    return {
      title, meta, days: [], weeksAvailable: [], totalWeeks: 1, style: 'daily',
      parsedWarnings: ['La planilla recibida no parece una rutina (se ignoró).'],
    }
  }

  let day: RoutineDay | null = null
  let section: SectionTag = 'ramp'
  let seenBig = false
  let exIdx = 0
  let lastRow: ExerciseRow | null = null
  let labelBlock: Block | null = null // the HIIT/other section a label just opened
  let weekCols: Array<{ week: number; col: number }> = []
  let lastDayIndex = 0 // for weekday-named days, which carry no number
  const explicitDayIdx = new Set<number>() // numbers claimed by real "DÍA N" markers
  // Column offset of the reps/series/obs block. 0 = the standard sheet (B name, C reps,
  // D series, E obs). 1 = a coach who inserted a block-code column ("1.a", "2.b" in B,
  // name in C, reps in D…) — real case, Macarena Martínez, Oct 2026: every lift was
  // named "1.a" and the reps column was read as series. Set from the EJERCICIO header.
  let co = 0
  // block codes of the current day ("3.b.a" → "Sentadilla Frontal"), and the week cells
  // that name another code — resolved when the next day starts or the sheet ends
  let dayCodes = new Map<string, { name: string; load: Load }>()
  let codedCells: Array<{ cell: WeekCell; code: string }> = []
  const settleCodes = () => {
    for (const { cell, code } of codedCells) {
      const other = dayCodes.get(code)
      if (!other) continue
      cell.name = other.name
      delete cell.variant
      // no weight in the cell → that lift's own (a hip bridge must not inherit the
      // front squat's kilos)
      if (!cell.load || (cell.load.value == null && !cell.load.band)) cell.load = other.load
    }
    dayCodes = new Map()
    codedCells = []
  }
  // the lift's name: in the code layout it sits in C (B holds the code, or is blank on
  // a row with no code); the ramp rows above the blocks still name it in B
  const nameOf = (cells: string[]): string => {
    const b = norm(cells[1])
    if (!co) return b
    return !b || BLOCK_CODE.test(b) ? norm(cells[2]) : b
  }

  const pushExercise = (cells: string[], rowIdx: number) => {
    if (!day) return
    const b = nameOf(cells)
    if (!b) return
    const c = repsCell(cells[2 + co])
    const d = repsCell(cells[3 + co])
    const e = norm(cells[4 + co])
    const load = parseLoad(e)
    const setOrdinalMatch = d.match(/(\d+)\s*°/)
    const isRamp = !!setOrdinalMatch || (!seenBig && section === 'ramp')
    // a non-linear per-series scheme ("3X2+2X2") sometimes IS the base prescription
    // (no separate "Semana N" columns for it) — advanced coaches (Rodri Leuzzi, Alva
    // Cornaggia, Sergio Sosa…) write it straight into REPETICIONES or SERIES. Check
    // both since either column may carry it.
    // A third notation pairs the two columns: REPS "2 / 3", SERIES "3 / 2" = 2 reps × 3
    // series, then 3 × 2 (Vicky Ricetti's bench, Nov 2026); "5 / 4" × "1 / 3" is a top
    // single set of 5 and three back-off sets of 4. Read alone, it showed "2 × 3".
    const slashPair = (): number[] | null => {
      const SLASH = /^\d+(?:\s*\/\s*\d+)+$/
      if (!SLASH.test(c) || !SLASH.test(d)) return null
      const rs = c.split('/').map((n) => parseInt(n, 10)), ss = d.split('/').map((n) => parseInt(n, 10))
      if (rs.length !== ss.length) return null
      return rs.flatMap((r, i) => Array.from({ length: ss[i] }, () => r))
    }
    const basePlan = setOrdinalMatch ? null : (parseSeriesPlan(d)?.plan ?? parseSeriesPlan(c)?.plan ?? slashPair())
    const weeks: Record<number, WeekCell> = {}
    const ownCode = co && BLOCK_CODE.test(norm(cells[1])) ? codeKey(norm(cells[1])) : ''
    if (ownCode) dayCodes.set(ownCode, { name: b, load })
    for (const wc of weekCols) {
      // In the block-code layout a week cell can open with a code: "3.b.b 10X4" on the
      // 3.b.a row means "this week, the 3.b.b lift" — the two alternate week by week
      // (Macarena Martínez). The code is resolved to that row's name once the day is read.
      const text = repsCell(cells[wc.col])
      const lead = co ? text.match(/^(\d+(?:\s*[.)]\s*[a-z])+)\s+(?=\S)/i) : null
      const cell = parseWeekCell(lead ? text.slice(lead[0].length) : text, wc.week, wc.col, b)
      if (!cell) continue
      if (lead) {
        cell.raw = text
        if (codeKey(lead[1]) !== ownCode) codedCells.push({ cell, code: codeKey(lead[1]) })
      }
      weeks[wc.week] = cell
    }
    const row: ExerciseRow = {
      id: `${day.id}-x${exIdx++}`,
      row: rowIdx,
      name: b,
      slug: slugify(b),
      pattern: classifyPattern(b),
      section: isRamp ? 'ramp' : section,
      isWarmupRamp: isRamp,
      reps: basePlan ? null : toNum(c),
      repsRaw: c,
      timeSec: parseTimeSec(c),
      sets: setOrdinalMatch ? null : (basePlan ? basePlan.length : toNum(d)),
      setsRaw: d,
      setOrdinal: setOrdinalMatch ? parseInt(setOrdinalMatch[1], 10) : null,
      plan: basePlan,
      load,
      techniques: parseTechniques(b, c, e),
      ...(parseSpecs(`${b} ${e}`).length ? { how: parseSpecs(`${b} ${e}`) } : {}),
      notes: extractNote(e, load),
      weeks,
      raw: { exercise: b, reps: c, series: d, obs: e },
      ...(co ? { baseCol: 2 + co } : {}),
      ...(co && (!norm(cells[1]) || BLOCK_CODE.test(norm(cells[1]))) ? { nameCol: 2 } : {}),
      ...(weekCols.length ? { weekCols: Object.fromEntries(weekCols.map((wc) => [wc.week, wc.col])) } : {}),
      ...(doneByRow?.get(rowIdx) ? { done: doneByRow.get(rowIdx) } : {}),
    }
    // "1° · 2° · 2°" is a slip while typing the ramp (it's in FORCE's own template): the
    // third approach set is the third, and two rows called "2ª" look like the same one.
    // `setOrdinal` stays what the coach typed; `rampPos` is what the app calls it.
    if (row.setOrdinal != null) {
      const up = lastRow?.slug === row.slug ? lastRow.rampPos : undefined
      row.rampPos = up != null && row.setOrdinal > 1 && row.setOrdinal <= up ? up + 1 : row.setOrdinal
    }
    lastRow = row
    const tag = row.section
    let block = labelBlock && labelBlock.tag === tag ? labelBlock : day.blocks.find((bl) => bl.tag === tag)
    if (!block) {
      block = { tag, title: SECTION_TITLES[tag], circuit: false, rounds: null, timed: false, exercises: [] }
      day.blocks.push(block)
    }
    block.exercises.push(row)
  }

  const safeRows: string[][] = Array.isArray(rows) ? rows : []
  for (let r = 0; r < safeRows.length; r++) {
   try {
    const cells = Array.isArray(safeRows[r]) ? safeRows[r] : []
    const a = norm(cells[0])
    const c = norm(cells[2])
    const dCol = norm(cells[3])

    // meta header rows: label in col C, value in col D — or one column further right
    // when the coach inserted a code column (label in D, value in E)
    const shifted = !a && !norm(cells[1]) && !c && !!dCol
    if (!a && (c || shifted)) {
      const key = deburr(shifted ? dCol : c)
      const val = shifted ? norm(cells[4]) : dCol
      if (key.includes('sesiones')) meta.sessionsPerWeek ||= val
      else if (key.includes('inicio')) { if (val) starts.push(val) }
      else if (key.includes('semanas')) meta.weeks ||= val
      else if (key.includes('objetivo')) meta.goal ||= val
    }

    // new day — numbered ("DÍA 3"/"DAY 3") or weekday-named ("SÁBADOS"/"LUNES").
    // The marker is usually in col A, but some coaches indent it into col B/C, so
    // scan the first three columns. Also scan this row for "Semana N" week columns.
    const markerCell = [a, norm(cells[1]), norm(cells[2])].find((v) => v && (isDayMarker(v) || isWeekdayMarker(v)))
    if (markerCell) {
      const dm = isDayMarker(markerCell)
      let idx = dm ? parseInt(dm[1], 10) : lastDayIndex + 1
      // Coaches copy a day's tab and forget to update the in-cell marker (the tab
      // name says "Día 3" but the cell still says "DÍA 1" — real case: Beatriz,
      // Jun 2026). A duplicate number would collide in the by-index dedup below
      // and silently DROP a whole day, so a number already claimed by an EXPLICIT
      // marker on a day with content opens the next free day instead. (Implicit
      // pre-marker days don't claim the number — the dedup merges those as before.)
      const hasContent = (d: RoutineDay) => !!d.warmup || d.blocks.some((b) => b.exercises.length > 0)
      if (explicitDayIdx.has(idx) && days.some((d) => d.index === idx && hasContent(d))) {
        idx = Math.max(...days.map((d) => d.index)) + 1
      }
      explicitDayIdx.add(idx)
      lastDayIndex = idx
      const label = dm ? dayLabel(markerCell).replace(/\d+/, String(idx)) : markerCell.toUpperCase()
      settleCodes()
      day = { id: `d${days.length + 1}-${idx}`, label, index: idx, warmup: '', weeks: [1], blocks: [] }
      days.push(day)
      section = 'ramp'
      seenBig = false
      exIdx = 0
      lastRow = null
      labelBlock = null
      co = 0
      weekCols = scanWeekCols(cells)
      continue
    }

    // "Semana N" headers on a row of their own (Macarena's sheets carry them on a
    // second header row, next to a stray copied "DÍA 2" in column D)
    if (day && !a && !norm(cells[1])) {
      const extra = scanWeekCols(cells)
      if (extra.length >= 2) {
        for (const wc of extra) if (!weekCols.some((w) => w.col === wc.col)) weekCols.push(wc)
        continue
      }
    }

    const info = tagInfo(a)

    // No "DÍA N" marker has appeared yet. A sheet (or a tab whose day lives in
    // its name, not a cell) can still carry real work — open an implicit Día 1
    // so it renders instead of being dropped (which would leave days empty and
    // crash the screens). Section headers seen here keep the running section.
    if (!day) {
      if (info && info.tag !== 'warmup') {
        section = info.tag
        if (info.tag === 'big') seenBig = true
      }
      const exCell = norm(cells[1])
      if (deburr(exCell) === 'ejercicio') {
        // header row before any day → remember its week columns for the implicit day
        for (const wc of scanWeekCols(cells)) if (!weekCols.some((w) => w.col === wc.col)) weekCols.push(wc)
        continue
      }
      if (!exCell) continue
      day = { id: `d${days.length + 1}-1`, label: 'DÍA 1', index: 1, warmup: '', weeks: [1], blocks: [] }
      days.push(day)
      // keep the current `section`/`seenBig`/`weekCols`; no real day boundary
    }

    // A "WARM-UP" label on a row that prescribes series ("2° T c/ envión | 5 | 1°") is
    // a warm-up RAMP set, not the free-text warm-up line — keep it as an exercise.
    let warmLine = false
    const isHeader = (row: string[] | undefined) => deburr(norm(row?.[1])) === 'ejercicio'
    const seriesCell = norm(cells[3 + co])
    if (info && info.tag === 'warmup' && !(day.warmup && /\d/.test(seriesCell))) {
      day.warmup = nameOf(cells) || c || dCol
      continue
    }
    // The warm-up line is the row right above the EJERCICIO header. Some coaches label
    // it with something else ("POTENCIA" — Lean Noya's plans) or leave column A blank,
    // and the whole chained warm-up became an exercise named "Buenos Días 10 x 2 + …".
    const filled = cells.slice(1, 7).map(norm).filter(Boolean)
    if (!day.warmup && !day.blocks.some((bl) => bl.exercises.length) && isHeader(safeRows[r + 1]) && filled.length === 1) {
      const line = filled[0]
      if (/\+/.test(line)) {
        day.warmup = line
        warmLine = true // its label ("POTENCIA") still opens the section below
      }
    }
    if (isHeader(cells)) {
      // a blank column between EJERCICIO and REPETICIONES = the block-code layout
      co = !norm(cells[2]) && /^repetic/.test(deburr(norm(cells[3]))) ? 1 : 0
      // column-header row may carry the "Semana N" headers — merge them in
      for (const wc of scanWeekCols(cells)) if (!weekCols.some((w) => w.col === wc.col)) weekCols.push(wc)
      continue
    }

    if (info) {
      section = info.tag
      if (info.tag === 'big') seenBig = true
      // remember custom titles for "other"/unknown sections
      // Each labelled HIIT/other section is its OWN circuit: "HIIT A" and "HIIT B"
      // (real case, Luis Quintas) are two different rounds of three — merged, they
      // read as one six-exercise circuit.
      labelBlock = null
      if (info.tag === 'other' || info.tag === 'hiit') {
        const exists = day.blocks.find((bl) => bl.tag === info.tag && bl.title === info.title && !bl.exercises.length)
        labelBlock = exists ?? { tag: info.tag, title: info.title, circuit: false, rounds: null, timed: false, exercises: [] }
        if (!exists) day.blocks.push(labelBlock)
      }
    }

    if (warmLine) continue
    if (nameOf(cells)) pushExercise(cells, r)
    else if (a && !info) warnings.push(`Fila sin estructura clara: "${a}"`)
   } catch {
    // a single malformed row must never abort the whole parse
    warnings.push(`No se pudo leer la fila ${r + 1}.`)
   }
  }

  settleCodes()

  // finalize blocks: circuits (done in rounds), the alternating Big One pair, HIIT timing
  for (const dd of days) {
    // a section label with no exercise under it (a stray note in column A, an image
    // cell) leaves an empty shell behind — drop it
    dd.blocks = dd.blocks.filter((b) => b.exercises.length > 0)
    // derive the day's available weeks from the week cells actually parsed, so it's
    // correct no matter which row the "Semana N" headers sat on (or none → just [1]).
    const wset = new Set<number>([1])
    for (const bl of dd.blocks) for (const ex of bl.exercises) for (const k of Object.keys(ex.weeks)) wset.add(Number(k))
    dd.weeks = [...wset].sort((a, b) => a - b)
    for (const bl of dd.blocks) {
      // a multi-exercise THE BIG ONE is a superset done set-by-set (alternated)
      const groupable = CIRCUIT_TAGS.has(bl.tag) || bl.tag === 'big'
      // Coaches MERGE the SERIES cell down a circuit (one "3" for the whole block), and a
      // merged cell reaches us only in its top row — the rows below arrived with no
      // series at all (Dec 2026 audit: Rodrigo Valdovinos, Luis Quintas and others;
      // Entrenar fell back to 1 series and the volume counted one). A blank SERIES
      // under a row that has one shares it.
      if (groupable && bl.exercises.length > 1) {
        let shared: number | null = null
        for (const ex of bl.exercises) {
          if (ex.sets != null) shared = ex.sets
          else if (shared != null && !ex.setsRaw && ex.setOrdinal == null && !ex.plan) ex.sets = shared
        }
      }
      if (groupable && bl.exercises.length > 1) {
        bl.circuit = true
        const setCounts = bl.exercises.map((x) => x.sets).filter((n): n is number => n != null)
        bl.rounds = setCounts.length ? Math.max(...setCounts) : null
      }
      // HIIT/timed circuit: the coach usually writes the "30″ × 4" scheme once on
      // the first row and leaves the rest blank (they share it). Carry the work
      // time + round count forward so every row shows it instead of a "—".
      // Only onto rows with NO reps of their own: a finisher that closes with one
      // timed movement ("Sentadilla bombero AMRAP 20″" before "Sierras FB 15") must
      // not turn the reps row after it into 20 seconds.
      if (bl.exercises.some((x) => x.timeSec != null) && bl.exercises.length > 1) {
        let lastTime: number | null = null, lastSets: number | null = null, lastTimeRaw = ''
        let lastWeeks: Record<number, WeekCell> = {}
        for (const ex of bl.exercises) {
          if (ex.timeSec != null) { lastTime = ex.timeSec; lastTimeRaw = ex.repsRaw; lastWeeks = ex.weeks }
          else if (lastTime != null && !ex.repsRaw) {
            ex.timeSec = lastTime
            ex.repsRaw = lastTimeRaw
            // the coach writes the per-week work-time ("25¨X4") once, on the first
            // circuit row — the blanks below share it. Carry the week overrides too
            // so every row resolves the same seconds/rounds per week (not just wk1).
            if (Object.keys(ex.weeks).length === 0) ex.weeks = lastWeeks
          }
          if (ex.sets != null) lastSets = ex.sets
          else if (lastSets != null) ex.sets = lastSets
        }
      }
      // A block is a HIIT circuit when the coach says so, or when EVERY movement in it
      // is by time. One timed exercise among rep work (a plank, a battle rope or a
      // carry to close the finishers) is just another exercise of that series — it
      // keeps the rounds and the series logging instead of becoming a "Circuito HIIT".
      bl.timed = bl.tag === 'hiit' ||
        (bl.tag !== 'ramp' && bl.tag !== 'big' && bl.exercises.length > 0 && bl.exercises.every((x) => x.timeSec != null))
      // Inside a timed circuit a bare "25X5" is 25 SECONDS × 5 — the coach dropped the
      // ¨ they wrote on every other week. Read as reps it would end the timed work.
      if (bl.timed) {
        for (const ex of bl.exercises) {
          if (ex.timeSec == null) continue
          for (const w of Object.values(ex.weeks)) {
            if (!w.complex && !w.name && w.reps != null && w.repsRaw == null && w.timeSec == null) {
              w.timeSec = w.reps
              w.reps = null
            }
          }
        }
      }
    }
  }

  // Drop empty day shells: a "DÍA N" marker with no warm-up and no exercises. These
  // appear when the backend prepends a synthetic marker AND the tab also carries an
  // in-cell marker (version skew) — leaving a phantom day that scrambles day/warm-up
  // alignment. Keep only days that actually have content.
  // A day with a warm-up but no exercise at all is an unfilled template — Julieta
  // Garcia Torres' sheet carries a second, empty copy of the plan below the real one
  // and showed eight phantom days (Dec 2026 audit). Dropped as long as some day has
  // real work; a sheet with none keeps them so the app still has a day to show.
  const hasEx = (d: RoutineDay) => d.blocks.some((b) => b.exercises.length)
  const anyEx = days.some(hasEx)
  const live = days.filter((d) => anyEx ? hasEx(d) : !!d.warmup)
  // de-dup by index, preferring the richer day (more exercises) if two share a number
  const byIndex = new Map<number, RoutineDay>()
  for (const d of live) {
    const prev = byIndex.get(d.index)
    const count = (x: RoutineDay) => x.blocks.reduce((n, b) => n + b.exercises.length, 0)
    if (!prev || count(d) > count(prev)) byIndex.set(d.index, d)
  }
  const dedup = [...byIndex.values()]

  // sort days by number (Día 3 before Día 4)
  dedup.sort((x, y) => x.index - y.index)

  const weeksAvailable = [...new Set(dedup.flatMap((d) => d.weeks))].sort((x, y) => x - y)
  // The header's "8 semanas" is a floor, not a ceiling: coaches stretch a cycle by
  // writing a "Semana 9" column and never touch the header (Candela Perea, Tomás
  // Vitale, Belu's 12 weeks under "10 semanas"). Capped at the header, the weeks the
  // coach actually wrote could never be reached.
  const lastCol = weeksAvailable.length ? Math.max(...weeksAvailable) : 1
  const totalWeeks = Math.max(toNum(meta.weeks) ?? 0, lastCol) || 1
  // weekly (powerlifting: same lifts, per-week columns) vs daily (changes day by day)
  const style: 'weekly' | 'daily' = weeksAvailable.length > 1 ? 'weekly' : 'daily'

  meta.startDate = latestStart(starts)
  if (starts[0] && starts[0] !== meta.startDate) meta.firstTabStart = starts[0]

  if (!dedup.length) warnings.push('No se detectaron días (DÍA N) en la planilla.')
  markVariationWeeks(dedup)
  return { title, meta, days: dedup, weeksAvailable, totalWeeks, style, parsedWarnings: warnings }
}

/**
 * Flag whole-plan VARIATION weeks: the week a coach changes (nearly) every lift for
 * one week and then goes back — Matias's plan does it every 4th week. Real case
 * (Semana 4 / Semana 8): the Big Ones become "6X4 70kg c/bandas" or "Pines", the
 * accessories become Búlgaras, Good Mornings, Remo Gorila… and the weeks after it
 * are left blank or give only reps, meaning "back to what you were doing". Read
 * cell by cell, those blanks inherited the variation's lighter kg and band colours.
 *
 * A week counts when at least 3 lifts are swapped for another exercise AND they
 * make up at least a quarter of that week's written cells — one swap is just a
 * substitution, a whole-plan pattern is a variation week. `resolveWeek` uses the
 * flag to keep that week's loads out of the weeks after it.
 */
function markVariationWeeks(days: RoutineDay[]): void {
  const cells = days.flatMap((d) => d.blocks.filter((b) => b.tag !== 'ramp')
    .flatMap((b) => b.exercises.flatMap((e) => Object.values(e.weeks))))
  const per = new Map<number, { all: number; swaps: number }>()
  for (const c of cells) {
    if (c.inherit) continue
    const n = per.get(c.week) ?? { all: 0, swaps: 0 }
    n.all++
    if (c.name && !c.variant) n.swaps++
    per.set(c.week, n)
  }
  const special = new Set([...per].filter(([, n]) => n.swaps >= 3 && n.swaps / n.all >= 0.25).map(([w]) => w))
  if (!special.size) return
  for (const c of cells) if (special.has(c.week)) c.variation = true
}
