/**
 * Gym-wide routine audit. Fetches every client's LIVE routine from the backend
 * (the exact data the app receives) and runs the real parser + record matcher,
 * reporting any formatting issue per client. Read-only — never writes anything.
 *
 * Run (portable Node on PATH):
 *   npm run audit              only what is new since the last run
 *   npm run audit -- --todo    everything, already-reviewed cells included
 *
 * The heart of it is `unshown` (src/lib/coverage.ts): it compares each cell the coach
 * wrote with what the app puts on screen for it. What was reported once is remembered in
 * scripts/audit-seen.local.json, so a weekly run only brings new or edited cells. The
 * report is also saved to scripts/audit-report.local.md. Both carry member names:
 * GITIGNORED, never commit.
 *
 * Config — create scripts/audit-tokens.local.json (GITIGNORED, never commit):
 *   {
 *     "api": "https://script.google.com/macros/s/XXXX/exec",
 *     "clients": [ { "nombre": "Rodri Leuzzi", "token": "abc123" }, ... ]
 *   }
 * Copy the `token | nombre` columns from the config `clientes` tab into `clients`.
 * (Or set the API via the FORCE_API env var instead of the json "api" field.)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseRoutine } from '../src/lib/parser'
import { matchRecordLift } from '../src/lib/records'
import { seriesMismatch, unshown } from '../src/lib/coverage'
import { liftOfWeek, resolveWeek } from '../src/lib/week'
import { liftTitle, loadText, setsReps } from '../src/components/TechniqueChips'
import type { Routine } from '../src/lib/types'

const HERE = dirname(fileURLToPath(import.meta.url))
const CFG = resolve(HERE, 'audit-tokens.local.json')
const SEEN = resolve(HERE, 'audit-seen.local.json')
const REPORT = resolve(HERE, 'audit-report.local.md')
const WORKERS = 12

interface Client { nombre: string; token: string }
interface Cfg { api?: string; clients: Client[] }

function loadCfg(): Cfg {
  try {
    return JSON.parse(readFileSync(CFG, 'utf8')) as Cfg
  } catch {
    console.error(`\nMissing/invalid ${CFG}\nCreate it as:\n` +
      `{ "api": "https://script.google.com/macros/s/XXXX/exec",\n  "clients": [ { "nombre": "Rodri Leuzzi", "token": "..." } ] }\n`)
    process.exit(1)
  }
}

interface Issue { level: 'ERROR' | 'WARN' | 'INFO'; msg: string }

function auditRoutine(title: string, routine: Routine): Issue[] {
  const out: Issue[] = []
  const w = routine.parsedWarnings ?? []

  if (routine.days.length === 0) {
    out.push({ level: 'ERROR', msg: 'cero días — la app mostraría "no tiene días" o el screen de error' })
    return out
  }

  // misrouted token: the served sheet/title doesn't mention the client's name.
  // Sheets are usually titled by month, so we can't always tell — only flag a
  // strong mismatch (title clearly names a DIFFERENT person isn't detectable;
  // instead we surface the title so a human can eyeball it).
  out.push({ level: 'INFO', msg: `sheet servido: "${title}" · ${routine.days.length} días · ${routine.style} · ${routine.totalWeeks} sem` })

  // duplicate day numbers
  const idxs = routine.days.map((d) => d.index)
  const dupes = idxs.filter((n, i) => idxs.indexOf(n) !== i)
  if (dupes.length) out.push({ level: 'WARN', msg: `días con número repetido: ${[...new Set(dupes)].join(', ')}` })

  for (const d of routine.days) {
    const big = d.blocks.find((b) => b.tag === 'big')
    const exCount = d.blocks.reduce((n, b) => n + b.exercises.length, 0)
    if (exCount === 0) out.push({ level: 'WARN', msg: `${d.label}: sin ejercicios` })
    if (!d.warmup) out.push({ level: 'INFO', msg: `${d.label}: sin entrada en calor` })
    if (big && big.exercises.length > 3) out.push({ level: 'WARN', msg: `${d.label}: "The Big One" tiene ${big.exercises.length} ejercicios (¿día absorbido?)` })
    // which lifts will auto-capture records (so the coach can sanity-check)
    const recs = [...new Set(d.blocks.filter((b) => b.tag !== 'ramp')
      .flatMap((b) => b.exercises).map((ex) => matchRecordLift(ex.name)).filter(Boolean))]
    if (recs.length) out.push({ level: 'INFO', msg: `${d.label}: récords → ${recs.join(', ')}` })
  }

  // surface the parser's own warnings
  for (const warn of w) out.push({ level: 'WARN', msg: `parser: ${warn}` })
  return out
}

/** One thing on a coach's sheet that the app doesn't show, or shows oddly. */
interface Finding { key: string; line: string }

function auditCells(nombre: string, routine: Routine): Finding[] {
  const out = new Map<string, Finding>()
  const add = (key: string, line: string) => { if (!out.has(key)) out.set(key, { key: `${nombre}|${key}`, line }) }
  for (const d of routine.days) for (const b of d.blocks) for (const ex of b.exercises) {
    let last: number | null = null
    for (let w = 1; w <= routine.totalWeeks; w++) {
      const lift = liftOfWeek(ex, w)
      const r = resolveWeek(ex, w)
      const where = `${d.label} · S${w} · ${ex.name}`
      const screen = [liftTitle(lift), setsReps(lift, w), loadText(lift, w)].join(' | ')
      const miss = unshown(ex, w)
      // (the row keeps two cells with the same text apart; the coach's text is the key, so
      // an edited cell comes back and a reviewed one doesn't)
      if (miss) add(`${ex.name}|${miss.raw}`, `${where}: la planilla dice "${miss.raw}", la app muestra "${screen}" (falta: ${miss.words.join(', ')})`)
      const mm = seriesMismatch(ex, w)
      if (mm) add(`${ex.name}|${w}|series`, `${where}: la celda suma ${mm.cell} series, la app cuenta ${mm.app}`)
      // a weight that doubles or halves from one week to the next is a misread more often than a plan
      const kg = r.substitution || b.tag === 'ramp' ? null : r.load.value
      if (kg != null && last != null && Math.abs(kg - last) >= 10 && (kg > last * 2 || kg < last / 2)) {
        add(`${ex.name}|${w}|${last}-${kg}`, `${where}: el peso pasa de ${last} a ${kg} kg de una semana a la otra ("${ex.weeks[w]?.raw ?? ex.raw.obs}")`)
      }
      if (kg != null) last = kg
    }
  }
  return [...out.values()]
}

async function fetchRoutine(api: string, token: string): Promise<{ title: string; routine: Routine }> {
  const url = new URL(api)
  url.searchParams.set('action', 'getRoutine')
  url.searchParams.set('token', token)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 60_000)
  try {
    const res = await fetch(url.toString(), { signal: ctrl.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const raw = (await res.json()) as { title?: string; values?: string[][]; notes?: Array<[number, number, string]>; error?: string }
    if (raw.error) throw new Error(raw.error)
    const title = raw.title ?? '(sin título)'
    return { title, routine: parseRoutine(Array.isArray(raw.values) ? raw.values : [], title, raw.notes) }
  } finally {
    clearTimeout(timer)
  }
}

/** The backend drops a request now and then when several arrive together: one more try. */
async function fetchTwice(api: string, token: string) {
  try { return await fetchRoutine(api, token) } catch (e) {
    if (/token/i.test((e as Error).message)) throw e
    await new Promise((ok) => setTimeout(ok, 3000))
    return fetchRoutine(api, token)
  }
}

async function main() {
  const cfg = loadCfg()
  const api = process.env.FORCE_API || cfg.api
  if (!api) { console.error('Falta la URL del backend (api en el json o FORCE_API).'); process.exit(1) }
  const all = process.argv.includes('--todo')
  const seen = new Set<string>(existsSync(SEEN) ? JSON.parse(readFileSync(SEEN, 'utf8')) as string[] : [])
  const now = new Set<string>()

  interface Row { nombre: string; lines: string[]; failed?: boolean }
  const rows: Row[] = []
  let known = 0
  let next = 0
  await Promise.all(Array.from({ length: WORKERS }, async () => {
    while (next < cfg.clients.length) {
      const c = cfg.clients[next++]
      const row: Row = { nombre: c.nombre, lines: [] }
      rows.push(row)
      if (!c.token) { row.failed = true; row.lines.push('sin token'); continue }
      try {
        const { title, routine } = await fetchTwice(api, c.token)
        const found: Finding[] = [
          ...auditRoutine(title, routine).filter((i) => i.level !== 'INFO')
            .map((i) => ({ key: `${c.nombre}|${title}|${i.msg}`, line: `${i.level === 'ERROR' ? 'ERROR: ' : ''}${i.msg}` })),
          ...auditCells(c.nombre, routine),
        ]
        for (const f of found) {
          now.add(f.key)
          if (!all && seen.has(f.key)) known++
          else row.lines.push(f.line)
        }
      } catch (e) {
        // a client that couldn't be read keeps what was already reviewed about them
        for (const k of seen) if (k.startsWith(`${c.nombre}|`)) now.add(k)
        row.failed = true
        row.lines.push(`no se pudo leer la rutina: ${(e as Error).message}`)
      }
    }
  }))

  const withNews = rows.filter((r) => r.lines.length).sort((a, b) => Number(!!b.failed) - Number(!!a.failed) || a.nombre.localeCompare(b.nombre))
  const total = withNews.reduce((n, r) => n + r.lines.length, 0)
  const report = [
    `# FORCE · auditoría de rutinas · ${new Date().toISOString().slice(0, 10)}`, '',
    `${rows.length} rutinas leídas, ${rows.length - withNews.length} sin novedades. ${total} avisos ${all ? 'en total' : 'nuevos'}${known ? `, ${known} ya revisados` : ''}.`,
    ...withNews.flatMap((r) => ['', `## ${r.nombre}`, ...r.lines.map((l) => `- ${l}`)]), '',
  ].join('\n')
  writeFileSync(REPORT, report)
  writeFileSync(SEEN, JSON.stringify([...now].sort(), null, 1))
  console.log(report)
}

main()
