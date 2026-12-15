import { useState } from 'react'
import { BottomSheet } from './ui'
import { AppearanceSheet } from './AppearanceSheet'
import { useUiPrefs } from '../lib/UiPrefsContext'
import {
  getClientName, setClientName, getGender, setGender,
  getBirthday, setBirthday, getBodyweight, addBodyweight, setStartWeek,
  getRestEduPref, setRestEduPref, getMyRecords, clearRecordsLocal,
} from '../lib/store'
import type { Gender } from '../lib/records'
import { weightClass } from '../lib/records'
import { memberCurrentWeek, parseStartDate } from '../lib/week'
import { planStartRaw } from '../lib/planStart'
import { restoreFromServer } from '../lib/restore'
import { isDemo } from '../lib/api'
import { localDate } from '../lib/store'
import type { Routine } from '../lib/types'
import { User, Cake, Scale, Check, CalendarRange, Minus, Plus, BookOpen, Palette, ChevronRight, Trash2, Wallet, RotateCcw } from 'lucide-react'
import { PagoPerfil } from './PagoCard'
import type { PagoConfig, PagoInfo } from '../lib/pagos'

// Member profile: name, gender (record categories), birthday (cumpleaños board),
// current bodyweight (record weight class + monthly nudge) and — for weekly plans —
// "mi semana actual" so a member who joined mid-cycle can fix their week. All local-first.
export function Profile({ open, onClose, routine, pago, pagoConfig, onVerCuenta }: {
  open: boolean; onClose: () => void; routine?: Routine
  // La cuota vive acá: "al día" no ocupa lugar en Inicio para no decir nada, pero
  // el socio tiene que poder mirarla cuando quiere.
  pago?: PagoInfo | null; pagoConfig?: PagoConfig; onVerCuenta?: () => void
}) {
  const [name, setName] = useState(getClientName() ?? '')
  const [gender, setG] = useState<Gender>(getGender() ?? 'M')
  const [bday, setB] = useState(getBirthday() ?? '') // MM-DD
  const [bw, setBw] = useState(getBodyweight()?.toString() ?? '')
  // rest-time micro-education: null = never asked. Treat null as "on" in the UI so
  // the toggle reads true until the member deliberately turns it off.
  const [restEdu, setRestEdu] = useState<boolean>(getRestEduPref() !== false)
  const [appearance, setAppearance] = useState(false)
  const { prefs } = useUiPrefs()
  const weekly = !!routine && routine.style === 'weekly' && routine.totalWeeks > 1
  const [week, setWk] = useState(() => (routine ? memberCurrentWeek(routine) : 1))
  const [saved, setSaved] = useState(false)

  const wc = weightClass(gender, parseFloat(bw) || null)

  const save = () => {
    if (name.trim()) setClientName(name.trim())
    setGender(gender)
    if (bday) setBirthday(bday)
    const n = parseFloat(bw.replace(',', '.'))
    // Save on EVERY Guardar, even when the number didn't change. The monthly nudge
    // ("pasó un mes, actualizá tu peso") is driven by the DATE of the last entry, so
    // skipping the write when the weight was identical left the nudge on screen
    // forever: the member weighed the same, saved, and nothing moved. addBodyweight
    // already keeps one entry per day, so re-saving just re-dates today's.
    if (n > 0) addBodyweight(n)
    setRestEduPref(restEdu)
    if (weekly && routine && week !== memberCurrentWeek(routine)) setStartWeek(week) // re-anchor only if changed
    setSaved(true)
    window.setTimeout(() => { setSaved(false); onClose() }, 650)
  }

  return (
    <BottomSheet open={open} onClose={onClose} label="Tu perfil">
      <div className="px-5 pb-7 pt-1">
        <div className="kicker mb-1">Tu perfil</div>
        <h2 className="heading text-2xl text-white mb-5">Tus datos</h2>

        {pago && pagoConfig && (
          <Field icon={<Wallet size={15} />} label="Mi cuota">
            <PagoPerfil pago={pago} config={pagoConfig} onVer={onVerCuenta ? () => { onClose(); onVerCuenta() } : undefined} />
          </Field>
        )}

        <Field icon={<User size={15} />} label="Nombre">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Tu nombre"
            className="w-full bg-white/5 border border-white/10 rounded-card px-3 py-2.5 text-white placeholder-white/30 focus:border-gold/50 outline-none" />
        </Field>

        <Field icon={<User size={15} />} label="Categoría de récords">
          <div className="flex gap-2">
            <button onClick={() => setG('F')} className={`flex-1 rounded-card py-2.5 font-bold uppercase text-sm border ${gender === 'F' ? 'bg-gold text-ink border-gold' : 'bg-white/5 text-white/60 border-white/10'}`}>Mujeres</button>
            <button onClick={() => setG('M')} className={`flex-1 rounded-card py-2.5 font-bold uppercase text-sm border ${gender === 'M' ? 'bg-gold text-ink border-gold' : 'bg-white/5 text-white/60 border-white/10'}`}>Hombres</button>
          </div>
        </Field>

        <Field icon={<Cake size={15} />} label="Cumpleaños">
          <BirthdayPicker value={bday} onChange={setB} />
          <p className="text-[0.62rem] text-white/40 mt-1.5">Aparecés en el tablero de cumpleaños del día. Guardamos solo día y mes.</p>
        </Field>

        <Field icon={<Scale size={15} />} label="Peso actual (kg)">
          <input value={bw} onChange={(e) => setBw(e.target.value)} inputMode="decimal" placeholder="Ej. 78"
            className="w-full bg-white/5 border border-white/10 rounded-card px-3 py-2.5 text-white placeholder-white/30 focus:border-gold/50 outline-none" />
          <p className="text-[0.62rem] text-white/40 mt-1.5">
            {wc ? <>Tu categoría: <b className="text-gold">{wc.label}</b>. </> : null}
            Actualizalo una vez por mes para clasificar bien tus récords.
          </p>
        </Field>

        <Field icon={<BookOpen size={15} />} label="Datos mientras descansás">
          <div className="flex gap-2">
            <button onClick={() => setRestEdu(true)} className={`flex-1 rounded-card py-2.5 font-bold uppercase text-sm border ${restEdu ? 'bg-gold text-ink border-gold' : 'bg-white/5 text-white/60 border-white/10'}`}>Sí</button>
            <button onClick={() => setRestEdu(false)} className={`flex-1 rounded-card py-2.5 font-bold uppercase text-sm border ${!restEdu ? 'bg-gold text-ink border-gold' : 'bg-white/5 text-white/60 border-white/10'}`}>No</button>
          </div>
          <p className="text-[0.62rem] text-white/40 mt-1.5">Datos cortos sobre cómo funciona tu cuerpo, en cada pausa. También lo activás o desactivás desde el timer.</p>
        </Field>

        <Field icon={<Palette size={15} />} label="Apariencia">
          <button onClick={() => setAppearance(true)}
            className="w-full flex items-center gap-3 rounded-card bg-white/5 border border-white/10 px-3 py-2.5 min-h-[44px] text-left active:scale-[0.99]">
            <span className="flex-1 min-w-0">
              <span className="block text-white font-bold text-sm">Texto y tema</span>
              <span className="block text-white/60 text-[0.62rem]">{appearanceSummary(prefs)}</span>
            </span>
            <ChevronRight size={18} className="text-white/35 shrink-0" />
          </button>
        </Field>

        {weekly && routine && (
          <Field icon={<CalendarRange size={15} />} label="Mi semana actual">
            <div className="flex items-center justify-between rounded-card bg-white/5 border border-white/10 px-3 py-2">
              <button onClick={() => setWk((w) => Math.max(1, w - 1))} disabled={week <= 1}
                className="h-9 w-9 grid place-items-center rounded-full bg-white/8 border border-white/10 text-white disabled:opacity-30 active:scale-90"><Minus size={16} /></button>
              <div className="text-center">
                <span className="text-gold text-2xl font-black tabular-nums">{week}</span>
                <span className="text-white/35 text-sm font-bold"> / {routine.totalWeeks}</span>
              </div>
              <button onClick={() => setWk((w) => Math.min(routine.totalWeeks, w + 1))} disabled={week >= routine.totalWeeks}
                className="h-9 w-9 grid place-items-center rounded-full bg-white/8 border border-white/10 text-white disabled:opacity-30 active:scale-90"><Plus size={16} /></button>
            </div>
            <p className="text-[0.62rem] text-white/40 mt-1.5">Avanza sola cada semana. Ajustala solo si arrancaste el ciclo a mitad de camino.</p>
          </Field>
        )}

        <button onClick={save}
          className="btn-glow w-full flex items-center justify-center gap-2 rounded-full bg-gold-fill text-ink font-black uppercase tracking-wide py-3.5 mt-2 active:scale-[0.98]">
          {saved ? <><Check size={18} /> Guardado</> : 'Guardar'}
        </button>

        <RestoreHistory planStart={routine ? parseStartDate(planStartRaw(routine)) : null} />
        <ResetRecords />
      </div>
      <AppearanceSheet open={appearance} onClose={() => setAppearance(false)} />
    </BottomSheet>
  )
}

// Changed phones (or cleared the browser)? Rachas, medals and "mis récords" live on
// the device, but every session and mark is also on the server — this pulls them
// back. Safe to tap any time: it merges, never overwrites what's on the phone.
function RestoreHistory({ planStart }: { planStart: Date | null }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')
  const [msg, setMsg] = useState('')
  if (isDemo()) return null

  const run = () => {
    setState('busy')
    restoreFromServer(planStart ? localDate(planStart) : null)
      .then((n) => {
        const got = n.sessions + n.records
        setMsg(got === 0
          ? 'Ya tenías todo en este teléfono.'
          : `Recuperamos ${n.sessions} entrenamiento${n.sessions === 1 ? '' : 's'} y ${n.records} marca${n.records === 1 ? '' : 's'}.`)
        setState('done')
        // every screen reads history at mount: reopen the app on what was restored
        if (got > 0) window.setTimeout(() => window.location.reload(), 1600)
      })
      .catch(() => { setMsg('No pudimos conectarnos. Probá de nuevo en un rato.'); setState('error') })
  }

  return (
    <div className="mt-6">
      <button onClick={run} disabled={state === 'busy' || state === 'done'}
        className="w-full flex items-center justify-center gap-2 min-h-[44px] rounded-full bg-white/5 border border-white/10 text-white/80 text-sm font-bold active:scale-95 disabled:opacity-60">
        <RotateCcw size={15} className={state === 'busy' ? 'animate-spin' : ''} />
        {state === 'busy' ? 'Buscando tu historial…' : 'Recuperar mi historial'}
      </button>
      <p className={`text-[0.62rem] mt-1.5 text-center ${state === 'done' ? 'text-gold/90 font-bold' : 'text-white/55'}`}>
        {msg || '¿Cambiaste de teléfono? Traemos tus entrenamientos, rachas y récords.'}
      </p>
    </div>
  )
}

// Start the record history over on THIS device. Deliberately two taps and
// deliberately explicit about what survives — it's the only irreversible button
// in the app, so it should never be possible to hit it by accident or to be
// surprised by what it took. The gym-wide board is staff-only (Apps Script).
function ResetRecords() {
  const [armed, setArmed] = useState(false)
  const [gone, setGone] = useState<number | null>(null)
  const n = getMyRecords().length

  if (gone != null) {
    return (
      <p className="mt-6 text-center text-xs text-gold/90 font-bold">
        Listo: {gone === 0 ? 'no había marcas guardadas' : `${gone} marca${gone === 1 ? '' : 's'} borrada${gone === 1 ? '' : 's'}`} en este teléfono.
        Tus entrenamientos y tu racha siguen intactos.
      </p>
    )
  }
  if (!armed) {
    return (
      <button onClick={() => setArmed(true)}
        className="mt-6 w-full min-h-[44px] text-white/35 text-xs font-bold uppercase tracking-micro active:scale-95">
        Borrar mis récords{n > 0 ? ` (${n})` : ''}
      </button>
    )
  }
  return (
    <div className="mt-6 rounded-card border border-white/12 bg-white/[0.04] p-4">
      <div className="flex items-center gap-2 mb-2">
        <Trash2 size={15} className="text-white/60" />
        <span className="kicker text-white/70">Borrar mis récords</span>
      </div>
      <p className="text-white/70 text-sm leading-snug">
        Empezás de cero con tus marcas y tus medallas en este teléfono. No se puede deshacer.
      </p>
      <p className="text-white/45 text-[0.68rem] leading-snug mt-2">
        <b className="text-white/70">No se toca nada más:</b> tus entrenamientos, tu racha, tus
        observaciones, tu peso y tu semana del ciclo quedan igual. El ranking del gimnasio
        tampoco cambia — eso lo maneja el staff.
      </p>
      <div className="flex gap-2 mt-3">
        <button onClick={() => setArmed(false)}
          className="flex-1 min-h-[44px] rounded-full bg-white/5 border border-white/10 text-white/70 font-bold active:scale-95">
          Mejor no
        </button>
        <button onClick={() => setGone(clearRecordsLocal().records)}
          className="flex-1 min-h-[44px] rounded-full bg-white/10 border border-white/20 text-white font-black uppercase text-sm active:scale-95">
          Borrar
        </button>
      </div>
    </div>
  )
}

// "Claro · Grande" — the row says what's set without opening it
const THEME_WORD: Record<string, string> = { auto: 'Automático', dark: 'Oscuro', claro: 'Claro', light: 'Claro' }
const SCALE_WORD = (s: number): string =>
  s <= 0.9 ? 'Texto chico' : s < 1.1 ? 'Texto normal' : s < 1.2 ? 'Texto grande' : s < 1.4 ? 'Texto muy grande' : 'Texto máximo'
function appearanceSummary(p: { theme: string; fontScale: number }): string {
  return `${THEME_WORD[p.theme] ?? 'Automático'} · ${SCALE_WORD(p.fontScale)}`
}

// Day + month picker (no year — we only store/use día y mes for the birthday board,
// so a date input's year field just confused people by snapping back).
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const pad2 = (n: number) => String(n).padStart(2, '0')

function BirthdayPicker({ value, onChange }: { value: string; onChange: (mmdd: string) => void }) {
  const [mm, dd] = value ? value.split('-') : ['', '']
  const daysInMonth = mm ? new Date(2024, parseInt(mm, 10), 0).getDate() : 31 // 2024 = leap → allows 29 Feb
  const set = (month: string, day: string) => {
    if (!month || !day) { onChange(''); return }
    onChange(`${month}-${day}`)
  }
  const selCls = 'flex-1 bg-white/5 border border-white/10 rounded-card px-3 py-2.5 text-white focus:border-gold/50 outline-none [color-scheme:dark]'
  return (
    <div className="flex gap-2">
      <select value={dd} onChange={(e) => set(mm || '01', e.target.value)} className={selCls} aria-label="Día">
        <option value="">Día</option>
        {Array.from({ length: daysInMonth }, (_, i) => pad2(i + 1)).map((d) => <option key={d} value={d}>{parseInt(d, 10)}</option>)}
      </select>
      <select value={mm} onChange={(e) => set(e.target.value, dd || '01')} className={selCls} aria-label="Mes">
        <option value="">Mes</option>
        {MESES.map((name, i) => <option key={name} value={pad2(i + 1)}>{name}</option>)}
      </select>
    </div>
  )
}

function Field({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <div className="kicker flex items-center gap-1.5 mb-1.5"><span className="text-gold/70">{icon}</span> {label}</div>
      {children}
    </div>
  )
}
