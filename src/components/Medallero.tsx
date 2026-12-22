import { useState, type ReactNode } from 'react'
import { liftLabel, wcLabel, weightClass } from '../lib/records'
import { getGender, getBodyweight, getMyRecords, getSessions, getCheckins, getClientName } from '../lib/store'
import { currentStreakWeeks } from '../lib/metrics'
import {
  type Tier, TIER_LABEL, defaultCat, strengthMedals, ladderState, STREAK_LADDER, SESSION_LADDER,
} from '../lib/medals'
import { medalStory } from '../lib/medalFacts'
import { Medal } from './Medal'
import { BottomSheet } from './ui'
import { ShareCard, type ShareData } from './ShareCard'
import { Sparkles, Flame, Dumbbell, CalendarCheck, Share2, ChevronRight, Quote, Lightbulb } from 'lucide-react'

const TIER_COLOR: Record<Tier, string> = { bronce: '#e0a06a', plata: '#cfd2d8', oro: '#C6AE78', platino: '#cfe0ea' }
const fmt = (n: number) => n.toLocaleString('es-AR')

// Everything the detail sheet needs about one medal (earned or still locked).
interface MedalDetail {
  kind: 'lift' | 'streak' | 'sessions'
  title: string
  icon: ReactNode
  tier: Tier | null
  valueText: string      // "Tu mejor: 100 kg" / "12 semanas seguidas"
  nextText: string | null
  category?: string
  lift?: string
}

// The member's personal achievements: constancia ladders (endless) + per-lift
// strength medals by gender/category. Personal, so it lives in Panel — not on the
// gym-wide Récords board. Every medal opens a detail sheet: fact + quote + share.
export function Medallero() {
  const [detail, setDetail] = useState<MedalDetail | null>(null)
  const [share, setShare] = useState<ShareData | null>(null)
  const gender = getGender()
  if (!gender) {
    return <p className="text-white/45 text-sm text-center py-6">Elegí tu categoría (Mujeres / Hombres) al entrar para ver tus medallas.</p>
  }
  const cat = (weightClass(gender, getBodyweight())?.key ?? defaultCat(gender)) as never
  const records = getMyRecords()
  const streakWeeks = currentStreakWeeks(getCheckins())
  const sessions = getSessions().length
  const lifts = strengthMedals(records, gender, cat)
  const streak = ladderState(streakWeeks, STREAK_LADDER)
  const sess = ladderState(sessions, SESSION_LADDER)

  const earned = lifts.filter((m) => m.tier).length
  // the medal within closest reach, among the lifts the member already has a mark in
  const near = lifts.filter((m) => m.value > 0 && m.nextTier && m.nextAt! > m.value && m.lift !== 'dominadas')
    .sort((a, b) => b.value / b.nextAt! - a.value / a.nextAt!)[0]
  const openLift = (m: (typeof lifts)[number]) => {
    const kg = m.lift === 'dominadas' ? ' kg de lastre' : ' kg'
    setDetail({
      kind: 'lift', title: liftLabel(m.lift), icon: <Dumbbell size={38} />, tier: m.tier, lift: m.lift,
      category: wcLabel(cat),
      valueText: m.tier ? `Tu mejor: ${fmt(m.value)}${kg}` : 'Sin medalla todavía',
      nextText: m.nextTier ? `${TIER_LABEL[m.nextTier]} a ${fmt(m.nextAt!)}${kg} · faltan ${fmt(Math.max(0, m.nextAt! - m.value))}` : null,
    })
  }

  const shareFrom = (d: MedalDetail): ShareData => ({
    kind: 'medal', name: getClientName() ?? 'Vos', tier: d.tier ?? undefined,
    lift: d.title, thresholdText: d.valueText, category: d.category, nextText: d.nextText ?? undefined,
  })

  return (
    <>
      <div className="mb-4 flex items-start gap-2.5">
        <Sparkles size={13} className="text-gold/70 shrink-0 mt-0.5" />
        <p className="flex-1 text-white/50 text-xs leading-relaxed">Se ganan solas, entrenando. Tocá una para ver su historia.</p>
        <span className="shrink-0 whitespace-nowrap rounded-full border border-gold/30 bg-gold/[0.07] px-2.5 py-1 text-[0.62rem] font-black uppercase tracking-wide text-gold tabular-nums">{wcLabel(cat)}</span>
      </div>

      {near && (
        <button onClick={() => openLift(near)} className="press hero-card rounded-card w-full p-4 mb-4 flex items-center gap-4 text-left">
          <Medal tier={near.nextTier} icon={<Dumbbell size={28} />} size={64} shine />
          <div className="flex-1 min-w-0">
            <div className="kicker">Tu próxima medalla</div>
            <div className="text-white font-black text-[1.15rem] leading-tight mt-1">
              Te faltan {fmt(near.nextAt! - near.value)} kg para {TIER_LABEL[near.nextTier!].toLowerCase()} en {liftLabel(near.lift).toLowerCase()}
            </div>
            <div className="medal-near mt-2.5" aria-hidden><span style={{ width: `${Math.min(100, (near.value / near.nextAt!) * 100)}%` }} /></div>
            <div className="text-white/60 text-[0.75rem] font-semibold mt-1.5">Tu mejor: {fmt(near.value)} de {fmt(near.nextAt!)} kg</div>
          </div>
        </button>
      )}

      <Section icon={<Flame size={14} />}>Constancia</Section>
      <div className="space-y-2 mb-6">
        <LadderRow label="Semanas seguidas" icon={<Flame size={22} />} value={streakWeeks} unit="sem" state={streak}
          onOpen={() => setDetail({
            kind: 'streak', title: 'Racha', icon: <Flame size={38} />, tier: streak.step?.tier ?? null,
            valueText: `${fmt(streakWeeks)} semanas seguidas`,
            nextText: streak.next ? `Próxima medalla a ${fmt(streak.next.n)} semanas` : null,
          })} />
        <LadderRow label="Entrenamientos" icon={<CalendarCheck size={20} />} value={sessions} unit="" state={sess}
          onOpen={() => setDetail({
            kind: 'sessions', title: 'Entrenamientos', icon: <CalendarCheck size={36} />, tier: sess.step?.tier ?? null,
            valueText: `${fmt(sessions)} entrenamientos completados`,
            nextText: sess.next ? `Próxima medalla a ${fmt(sess.next.n)}` : null,
          })} />
      </div>

      <Section icon={<Dumbbell size={14} />}>Fuerza · {earned} de {lifts.length}</Section>
      {/* a trophy case, not a list: won first, the ones still to win dimmed after */}
      <div className="medal-case">
        {[...lifts].sort((a, b) => Number(!a.tier) - Number(!b.tier)).map((m) => (
          <button key={m.lift} onClick={() => openLift(m)} className="press medal-slot"
            aria-label={`${liftLabel(m.lift)}: ${m.tier ? `${TIER_LABEL[m.tier]}, tu mejor ${fmt(m.value)} kg` : 'sin medalla todavía'}`}>
            <Medal tier={m.tier} icon={<Dumbbell size={24} />} size={60} locked={!m.tier} shine />
            <span className="medal-name">{liftLabel(m.lift)}</span>
            {m.tier
              ? <span className="medal-kg tier-ink" style={{ ['--tc' as string]: TIER_COLOR[m.tier] }}>{fmt(m.value)} kg</span>
              : <span className="medal-kg text-white/55">desde {fmt(m.nextAt ?? 0)} kg</span>}
          </button>
        ))}
      </div>

      {detail && (
        <MedalSheet detail={detail} onClose={() => setDetail(null)}
          onShare={() => { setShare(shareFrom(detail)); setDetail(null) }} />
      )}
      {share && <ShareCard data={share} onClose={() => setShare(null)} />}
    </>
  )
}

// The story behind one medal: big animated disc, what it stands for, a fact, a
// line to keep — and the share button to show it off again whenever they want.
function MedalSheet({ detail, onClose, onShare }: {
  detail: MedalDetail; onClose: () => void; onShare: () => void
}) {
  const story = medalStory(detail.kind, detail.lift)
  return (
    <BottomSheet open onClose={onClose} label="Detalle de la medalla">
      <div className="px-6 pb-8 pt-2 text-center">
        <div className="flex justify-center mb-3">
          <Medal tier={detail.tier} icon={detail.icon} size={104} locked={!detail.tier} hero />
        </div>
        {detail.tier && (
          <div className="text-[0.68rem] uppercase tracking-kicker font-black" style={{ color: TIER_COLOR[detail.tier] }}>
            {TIER_LABEL[detail.tier]}
          </div>
        )}
        <h2 className="heading text-2xl text-white mt-0.5">{detail.title}</h2>
        <div className="text-gold font-bold text-sm mt-1">{detail.valueText}</div>
        {detail.category && <div className="text-white/40 text-xs mt-0.5">Categoría {detail.category}</div>}

        <div className="mt-4 rounded-card bg-white/[0.04] border border-white/10 p-3.5 text-left flex gap-2.5">
          <Lightbulb size={15} className="text-gold/80 shrink-0 mt-0.5" />
          <p className="text-white/80 text-[0.82rem] leading-relaxed">{story.fact}</p>
        </div>
        <div className="mt-2.5 rounded-card border border-gold/25 bg-gold/[0.07] p-3.5 text-left flex gap-2.5">
          <Quote size={15} className="text-gold/80 shrink-0 mt-0.5" />
          <p className="text-white/90 text-[0.82rem] leading-relaxed italic">{story.quote}</p>
        </div>

        {detail.nextText && (
          <p className="text-white/45 text-xs mt-3.5">{detail.nextText}</p>
        )}

        {detail.tier ? (
          <button onClick={onShare}
            className="btn-glow mt-5 w-full rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide py-3.5 flex items-center justify-center gap-2 active:scale-[0.98]">
            <Share2 size={17} /> Compartir medalla
          </button>
        ) : (
          <p className="mt-5 text-white/50 text-xs">Todavía no es tuya — pero ya sabés lo que pide.</p>
        )}
      </div>
    </BottomSheet>
  )
}

function LadderRow({ label, icon, value, unit, state, onOpen }: {
  label: string; icon: ReactNode; value: number; unit: string; state: ReturnType<typeof ladderState>; onOpen: () => void
}) {
  const cur = state.step?.tier ?? null
  const prevN = state.step?.n ?? 0
  const nextN = state.next?.n ?? null
  const pct = nextN ? Math.min(100, Math.round(((value - prevN) / (nextN - prevN)) * 100)) : 100
  return (
    <button onClick={onOpen} className="press card w-full p-3 flex items-center gap-3 text-left">
      <Medal tier={cur} icon={icon} size={52} locked={!cur} shine />
      <div className="flex-1 min-w-0">
        <div className="font-bold text-white text-sm">{label}: <span className="text-gold">{fmt(value)}</span> {unit}</div>
        {cur && <div className="tier-ink text-[0.72rem] font-black" style={{ ['--tc' as string]: TIER_COLOR[cur] }}>{TIER_LABEL[cur]}</div>}
        {nextN
          ? <>
            <div className="h-1.5 rounded-bar bg-white/8 overflow-hidden mt-1.5"><div className="h-full rounded-bar bg-gold-fill" style={{ width: `${pct}%` }} /></div>
            <div className="text-[0.62rem] text-white/40 mt-1">Próxima a {fmt(nextN)} {unit}</div>
          </>
          : <div className="text-[0.62rem] text-gold/80 mt-1">¡Máximo nivel! Y sigue contando</div>}
      </div>
      <ChevronRight size={16} className="text-white/25 shrink-0" />
    </button>
  )
}

function Section({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 mb-2.5 px-1">
      <span className="text-gold">{icon}</span>
      <h3 className="heading text-sm text-white/85">{children}</h3>
      <div className="flex-1 h-px bg-white/8" />
    </div>
  )
}
