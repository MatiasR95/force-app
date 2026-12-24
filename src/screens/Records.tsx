import { useEffect, useMemo, useState } from 'react'
import type { RecordEntry, Gender, StreakEntry } from '../lib/records'
import { RECORD_LIFTS, rankUnique, bestOf, sameClient, epley1RM, liftLabel, WEIGHT_CLASSES } from '../lib/records'
import { fetchRecords, syncStreak, cachedRecords, cachedStreaks } from '../lib/api'
import { getToken, getGender, getClientName, getCheckins, getMaxStreak, getMyRecords, getOutbox } from '../lib/store'
import { currentStreakWeeks } from '../lib/metrics'
import { Pill, BottomSheet } from '../components/ui'
import { StreakFlame } from '../components/StreakFlame'
import { Trophy, Crown, Sparkles, Flame, Dumbbell, SlidersHorizontal, ChevronDown, Check } from 'lucide-react'

// Chip labels for the lift picker. `label.split(' ')[0]` made three lifts read
// "Peso" and three read "Press" — indistinguishable.
const SHORT: Record<string, string> = {
  'sentadilla': 'Sentadilla', 'peso-muerto': 'Peso muerto', 'peso-muerto-hex': 'Hexagonal',
  'peso-muerto-sumo': 'Sumo', 'press-banca': 'Banca', 'press-banca-db': 'Banca mancuernas',
  'dominadas': 'Dominadas', 'press-militar': 'Militar',
}

export function Records({ embedded = false }: { embedded?: boolean }) {
  const [view, setView] = useState<'records' | 'rachas'>('records')
  const client = getClientName() ?? 'Vos'

  return (
    <div className={embedded ? '' : 'px-4 pt-[calc(var(--safe-top)+1rem)] pb-24'}>
      {!embedded && <>
        <div className="kicker flex items-center gap-1.5"><Trophy size={13} className="text-gold" /> Salón de la fama</div>
        <h1 className="heading text-2xl text-white mb-3 glow-text">Récords FORCE</h1>
      </>}

      {/* quiet underline tabs: Panel already owns the big segmented control */}
      <div className="relative flex gap-6 mb-5 border-b border-white/[0.08]" role="tablist">
        {([['records', 'Récords', <Dumbbell key="d" size={14} />], ['rachas', 'Rachas', <Flame key="f" size={14} />]] as const).map(([v, label, icon]) => (
          <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
            className={`relative inline-flex items-center gap-1.5 min-h-[44px] text-xs font-black uppercase tracking-wide transition-colors
              ${view === v ? 'text-white' : 'text-white/45'}`}>
            <span className={view === v ? 'text-gold' : ''}>{icon}</span>{label}
            <span aria-hidden className={`absolute -bottom-px left-0 right-0 h-[2px] rounded-full bg-gold transition-transform duration-300 origin-left
              ${view === v ? 'scale-x-100' : 'scale-x-0'}`} />
          </button>
        ))}
      </div>

      <div key={view} className="swap-in">
        {view === 'records' ? <RecordsView client={client} /> : <RachasView client={client} />}
      </div>
    </div>
  )
}

// Rotate which lift greets you: a different record leads the board each day (the
// member can still pick any lift from the pills — the whole list is one tap away).
//
// Unless they have marks of their own: then it opens on the lift they improved last.
// The rotation used to land most days on a lift they never did, and the first thing a
// member with five PRs read was "Todavía no hay récords".
function rotatedLifts() {
  const shift = Math.floor(Date.now() / 86_400_000) % RECORD_LIFTS.length
  const all = [...RECORD_LIFTS.slice(shift), ...RECORD_LIFTS.slice(0, shift)]
  const last = getMyRecords().reduce<RecordEntry | null>((a, e) => (!a || e.ts > a.ts ? e : a), null)
  const mine = all.find((l) => l.key === last?.lift)
  return mine ? [mine, ...all.filter((l) => l !== mine)] : all
}
const kgText = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 2 })

function RecordsView({ client }: { client: string }) {
  // paint the last known board instantly; the fetch below refreshes it silently
  const [all, setAll] = useState<RecordEntry[]>(() => cachedRecords() ?? [])
  const [lifts] = useState(rotatedLifts)
  const [lift, setLift] = useState(lifts[0].key)
  const [gender, setG] = useState<Gender>(getGender() ?? 'M')
  const [wc, setWc] = useState<string>('all') // 'all' | weight-class key
  const [filtros, setFiltros] = useState(false)
  // marks that haven't reached the gym board yet (offline, or a write the server
  // refused). Silence here was how a PR could be celebrated and then vanish.
  const [pending, setPending] = useState(0)

  useEffect(() => {
    setPending(getOutbox().filter((i) => i.kind === 'record').length)
    fetchRecords(getToken()).then(setAll).catch(() => {})
  }, [])

  // filter → dedupe → rank. One row per person (their best), so someone with three
  // PRs on the same lift can't fill the podium alone — and "#N del ranking" counts
  // people, not marks. Order matters: a category board dedupes *within* that category.
  // The member's OWN marks are folded in from the device before filtering. The
  // board used to be the server list alone, so a mark whose upload failed (or is
  // still queued) was captured, celebrated — and then absent from the one screen
  // that's supposed to show it. Dedupe is by id, so a mark that already reached
  // the sheet appears once, in its server form (the backend names the row from
  // the token, which is the version that must win).
  const withMine = useMemo(() => {
    const ids = new Set(all.map((e) => e.id))
    return [...all, ...getMyRecords().filter((e) => !ids.has(e.id))]
  }, [all])

  const board = useMemo(
    () => rankUnique(withMine.filter((e) =>
      e.lift === lift && e.gender === gender && (wc === 'all' || e.wc === wc))),
    [withMine, lift, gender, wc],
  )
  const mine = bestOf(board, client)
  const top = board[0]
  const gap = mine && top ? Math.round((top.kg - mine.kg) * 10) / 10 : null
  const myPos = mine ? board.findIndex((e) => e.id === mine.id) + 1 : 0

  return (
    <>
      <p className="text-white/45 text-xs mb-4">
        <Sparkles size={12} className="inline -mt-0.5 mr-1.5 text-gold/70" />Se cargan solos cuando terminás una serie de estos ejercicios.
      </p>

      {pending > 0 && (
        <p className="text-gold/80 text-xs mb-4 -mt-2">
          {pending === 1 ? 'Tenés 1 marca esperando subir al tablero' : `Tenés ${pending} marcas esperando subir al tablero`} — se envían solas cuando vuelva la conexión.
        </p>
      )}

      {/* one row of lifts; who you compare against (gender + category) is a single
          line that opens a sheet — three stacked pill rows read as a control panel */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar mb-2 -mx-1 px-1">
        {lifts.map((l) => (
          <Pill key={l.key} active={l.key === lift} onClick={() => setLift(l.key)}>{SHORT[l.key] ?? l.label}</Pill>
        ))}
      </div>
      <button onClick={() => setFiltros(true)}
        className="press mb-5 inline-flex items-center gap-2 min-h-[40px] rounded-full border border-white/10 bg-white/[0.04] pl-3 pr-3.5 text-xs font-bold text-white/75">
        <SlidersHorizontal size={14} className="text-gold" />
        {gender === 'F' ? 'Mujeres' : 'Hombres'} · {wc === 'all' ? 'Todas las categorías' : WEIGHT_CLASSES[gender].find((w) => w.key === wc)?.label}
        <ChevronDown size={14} className="text-white/40" />
      </button>
      <BottomSheet open={filtros} onClose={() => setFiltros(false)} label="Filtrar tablero">
        <div className="px-5 pb-8 pt-1">
          <div className="kicker mb-3">Comparate con</div>
          <div className="seg mb-5" role="tablist">
            <span aria-hidden className="seg-thumb" style={{ width: 'calc((100% - 8px) / 2)', translate: `${gender === 'F' ? 0 : 100}% 0` }} />
            {(['F', 'M'] as const).map((g) => (
              <button key={g} role="tab" aria-selected={gender === g} onClick={() => { setG(g); setWc('all') }}
                className={`text-xs font-black uppercase tracking-wide ${gender === g ? 'text-gold' : 'text-white/55'}`}>
                {g === 'F' ? 'Mujeres' : 'Hombres'}
              </button>
            ))}
          </div>
          <div className="kicker mb-2">Categoría de peso</div>
          <div className="card divide-y divide-white/[0.06] overflow-hidden">
            {[{ key: 'all', label: 'Todas las categorías' }, ...WEIGHT_CLASSES[gender]].map((w) => (
              <button key={w.key} onClick={() => { setWc(w.key); setFiltros(false) }}
                className="w-full flex items-center justify-between px-4 min-h-[50px] text-left text-sm font-bold active:bg-white/[0.04]">
                <span className={wc === w.key ? 'text-white' : 'text-white/70'}>{w.label}</span>
                {wc === w.key && <Check size={17} className="text-gold" />}
              </button>
            ))}
          </div>
        </div>
      </BottomSheet>

      <h2 className="heading text-lg text-white mb-2">{liftLabel(lift)}
        {wc !== 'all' && <span className="text-gold/80 text-sm font-bold"> · {WEIGHT_CLASSES[gender].find((w) => w.key === wc)?.label}</span>}
      </h2>

      <p className="text-white/40 text-[0.7rem] mb-3 -mt-1">Una marca por persona — la mejor de cada uno.</p>

      {/* records captured before the member loaded their bodyweight carry no
          category — surface why a category board can look emptier than "Todas" */}
      {wc !== 'all' && (() => {
        const sinCat = withMine.filter((e) => e.lift === lift && e.gender === gender && !e.wc).length
        return sinCat > 0 ? (
          <p className="text-white/40 text-[0.7rem] mb-3 -mt-1">
            {sinCat} {sinCat === 1 ? 'marca no tiene categoría' : 'marcas no tienen categoría'} (esa persona no cargó su peso corporal) — {sinCat === 1 ? 'la ves' : 'las ves'} en "Todas las categorías".
          </p>
        ) : null
      })()}

      {mine && (
        <div className="hero-card rounded-card p-4 mb-5">
          <div className="flex items-baseline justify-between mb-1">
            <div className="kicker">Tu mejor marca</div>
            {myPos > 0 && (
              <span className="text-[0.62rem] font-black uppercase tracking-micro text-gold/90">
                #{myPos} del ranking
              </span>
            )}
          </div>
          <div className="flex items-end justify-between">
            <div className="text-gold text-3xl font-black tabular-nums">{kgText(mine.kg)}<span className="text-lg"> kg</span> <span className="text-white/50 text-base font-bold">× {mine.reps}</span></div>
            <div className="text-right text-xs text-white/60">
              {gap === 0 ? <span className="text-gold font-black inline-flex items-center gap-1"><Crown size={14} /> ¡Tenés el récord!</span>
                : gap != null ? <>Te faltan <b className="text-gold">{kgText(gap)} kg</b> para el #1</> : null}
            </div>
          </div>
          <PrTimeline lift={lift} gender={gender} />
        </div>
      )}

      {/* top 3 → a real podium (2·1·3); the rest of the board lists from #4.
          Keyed by the active filters so the blocks rise again on each new board. */}
      {board.length >= 3 && <Podium key={`${lift}-${gender}-${wc}`} top3={[board[0], board[1], board[2]]} client={client} />}

      <div className="space-y-2">
        {board.length === 0 && (
          <p className="text-white/45 text-sm text-center py-8">Todavía no hay récords de {liftLabel(lift)}.<br />¡Hacé una serie y entrá al ranking!</p>
        )}
        {(board.length >= 3 ? board.slice(3, 20) : board.slice(0, 20)).map((e, i) => {
          const isMe = sameClient(e.client, client)
          const pos = board.length >= 3 ? i + 4 : i + 1
          return (
            <div key={e.id} className={`flex items-center gap-3 rounded-card border p-3 ${isMe ? 'border-gold/50 bg-gold/[0.10]' : pos <= 3 ? 'border-gold/20 bg-white/[0.04]' : 'border-white/8 bg-white/[0.02]'}`}>
              <div className={`w-7 text-center font-black ${pos === 1 ? 'text-gold text-lg' : 'text-white/50'}`}>
                {pos === 1 ? <Crown size={18} className="text-gold mx-auto" /> : pos}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-bold text-white truncate">{e.client}{isMe && <span className="text-gold/80 text-xs font-bold"> · vos</span>}</div>
                <div className="text-[0.62rem] text-white/40">1RM est. {kgText(epley1RM(e.kg, e.reps))} kg</div>
              </div>
              <div className="text-right">
                <div className="text-white font-black tabular-nums">{kgText(e.kg)} <span className="text-white/50 text-sm">kg</span></div>
                <div className="text-[0.62rem] text-white/45">× {e.reps} reps</div>
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}

// Your PR history for this lift, drawn as a self-tracing gold line — every dot a
// record you set. Appears once there are 2+ marks (a line needs a story).
function PrTimeline({ lift, gender }: { lift: string; gender: Gender }) {
  const hist = getMyRecords()
    .filter((e) => e.lift === lift && e.gender === gender)
    .sort((a, b) => (a.ts < b.ts ? -1 : 1))
  if (hist.length < 2) return null
  const values = hist.map((e) => e.kg)
  const gain = Math.round((values[values.length - 1] - values[0]) * 10) / 10
  const W = 280, H = 62, pad = 8, head = 16 // head: room for the number over the best mark
  const lo = Math.min(...values), hi = Math.max(...values)
  const span = Math.max(0.01, hi - lo)
  const pts = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (W - pad * 2)
    const y = head + (1 - (v - lo) / span) * (H - head - pad)
    return [x, y] as const
  })
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
  // a long history names its first mark and today's; every number while they fit
  const named = (i: number) => values.length <= 7 || i === 0 || i === values.length - 1
  const at = (i: number) => (i === 0 ? 'start' : i === values.length - 1 ? 'end' : 'middle')
  const fmtMon = (ts: string) => new Date(ts).toLocaleDateString('es-AR', { month: 'short' })
  return (
    <div className="mt-3 pt-3 border-t border-white/10">
      <div className="flex items-baseline justify-between mb-1">
        <span className="text-[0.58rem] uppercase tracking-micro text-white/40 font-bold">Tu camino en este ejercicio</span>
        {gain > 0 && <span className="text-gold text-xs font-black">+{gain.toLocaleString('es-AR')} kg desde tu primera marca</span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H + 12}`} className="w-full" style={{ height: (H + 12) * (280 / W) }}>
        <path d={d} pathLength={1} className="spark-draw stroke-gold-ink" fill="none"
          strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p, i) => (
          <g key={i} className="spark-dot" style={{ animationDelay: `${0.4 + i * 0.1}s` }}>
            <circle cx={p[0]} cy={p[1]} r={i === pts.length - 1 ? 4 : 3}
              className={i === pts.length - 1 ? 'fill-gold-pale' : 'fill-gold-ink'} />
            {named(i) && <text x={p[0]} y={p[1] - 7} textAnchor={at(i)} fontSize="10" fontWeight="700" className="fill-white/70">{kgText(values[i])}</text>}
            {named(i) && <text x={p[0]} y={H + 9} textAnchor={at(i)} fontSize="9" className="fill-white/55">{fmtMon(hist[i].ts)}</text>}
          </g>
        ))}
      </svg>
    </div>
  )
}

const initials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return parts.length ? parts.map((w) => w[0].toUpperCase()).slice(0, 2).join('') : '?'
}

// Salón de la fama: the top 3 stand on a gold podium — center elevated, crown on
// #1, monogram rings (brand rule: no faces). Blocks rise from the floor on entry.
function Podium({ top3, client }: { top3: RecordEntry[]; client: string }) {
  const cols = [
    { e: top3[1], place: 2, block: 'h-12' },
    { e: top3[0], place: 1, block: 'h-20' },
    { e: top3[2], place: 3, block: 'h-9' },
  ]
  return (
    <div className="grid grid-cols-3 gap-2 items-end mb-5 px-1">
      {cols.map(({ e, place, block }, col) => {
        const isMe = sameClient(e.client, client)
        const first = place === 1
        return (
          <div key={e.id} className="flex flex-col items-center min-w-0">
            {first && <Crown size={18} className="podium-crown text-gold mb-1" />}
            <div style={{ animationDelay: `${col * 90 + 300}ms` }}
              className={`podium-avatar grid place-items-center rounded-full bg-gold-fill text-ink font-black shrink-0
              ${first ? 'h-12 w-12 text-base' : 'h-10 w-10 text-sm opacity-80'} ${isMe ? 'ring-2 ring-gold-pale' : ''}`}>
              {initials(e.client)}
            </div>
            <div className="w-full text-center mt-1.5 mb-2">
              <div className="text-white text-xs font-bold truncate">
                {e.client.split(' ')[0]}{isMe && <span className="text-gold/80"> · vos</span>}
              </div>
              <div className={`font-black tabular-nums ${first ? 'text-gold text-base' : 'text-gold/90 text-sm'}`}>
                {kgText(e.kg)} <span className="text-[0.62rem] font-bold">kg</span>
                <span className="text-white/45 font-bold text-[0.62rem]"> × {e.reps}</span>
              </div>
            </div>
            <div className={`podium-block ${first ? 'podium-block--champ' : 'podium-block--dim'} w-full rounded-t-lg ${block}`}
              style={{ animationDelay: `${col * 90}ms` }}>
              <span className={`grid place-items-center h-full font-black text-sm ${first ? 'text-ink/70' : 'text-gold/80'}`}>{place}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function RachasView({ client }: { client: string }) {
  // paint the last known board instantly; syncStreak refreshes it silently
  const [streaks, setStreaks] = useState<StreakEntry[]>(() => cachedStreaks() ?? [])
  const myCur = currentStreakWeeks(getCheckins())
  const myMax = Math.max(getMaxStreak(), myCur)

  useEffect(() => {
    syncStreak(getToken(), { client, weeks: myCur, max: myMax }).then(setStreaks).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const board = [...streaks].sort((a, b) => (b.weeks - a.weeks) || (b.max - a.max)).slice(0, 10)
  const historic = streaks.reduce<StreakEntry | null>((m, s) => (!m || s.max > m.max ? s : m), null)

  return (
    <>
      <p className="text-white/45 text-xs mb-4 flex items-center gap-1.5">
        <Sparkles size={12} className="text-gold/70" /> Una racha es entrenar al menos una vez por semana, sin saltarte ninguna.
      </p>

      <div className="grid grid-cols-2 gap-3 mb-5">
        <div className="hero-card rounded-card p-4 text-center">
          <div className="kicker mb-1">Tu racha</div>
          <div className="flex items-center justify-center gap-2">
            <StreakFlame streak={myCur} size={30} />
            <div className="text-gold text-4xl font-black leading-none tabular-nums">{myCur}</div>
          </div>
          <div className="text-[0.6rem] uppercase tracking-micro text-white/45 font-bold mt-1">semanas seguidas</div>
        </div>
        <div className="card p-4 text-center flex flex-col justify-center">
          <div className="kicker mb-1">Tu récord</div>
          <div className="text-white text-3xl font-black leading-none tabular-nums">{myMax}</div>
          <div className="text-[0.6rem] uppercase tracking-micro text-white/45 font-bold mt-1">mejor racha</div>
        </div>
      </div>

      {historic && historic.max > 0 && (
        <div className="rounded-card border border-gold/30 bg-gold/[0.08] p-3 mb-5 flex items-center gap-2.5">
          <Trophy size={16} className="text-gold shrink-0" />
          <p className="text-white/85 text-sm">Récord histórico de FORCE: <b className="text-gold">{historic.max} semanas</b>{historic.client ? ` — ${historic.client}` : ''}</p>
        </div>
      )}

      <h2 className="heading text-lg text-white mb-2">Top 10 rachas activas</h2>
      <div className="space-y-2">
        {board.length === 0 && (
          <p className="text-white/45 text-sm text-center py-8">Todavía no hay rachas.<br />¡Vení cada semana y encabezá la tabla!</p>
        )}
        {board.map((s, i) => {
          const isMe = s.client === client
          return (
            <div key={s.client + i} className={`flex items-center gap-3 rounded-card border p-3 ${isMe ? 'border-gold/50 bg-gold/[0.10]' : i < 3 ? 'border-gold/20 bg-white/[0.04]' : 'border-white/8 bg-white/[0.02]'}`}>
              <div className={`w-7 text-center font-black ${i === 0 ? 'text-gold text-lg' : 'text-white/50'}`}>
                {i === 0 ? <Crown size={18} className="text-gold mx-auto" /> : i + 1}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-bold text-white truncate">{s.client}{isMe && <span className="text-gold/80 text-xs font-bold"> · vos</span>}</div>
                <div className="text-[0.62rem] text-white/40">mejor: {s.max} semanas</div>
              </div>
              <div className="flex items-center gap-1.5 text-gold font-black tabular-nums">
                <Flame size={16} />{s.weeks}
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}
