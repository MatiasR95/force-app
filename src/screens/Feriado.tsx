import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { CalendarPlus, Check, Clock3, HeartHandshake, Loader2, Users, X } from 'lucide-react'
import { RollNumber } from '../components/RollNumber'
import { abrirEnCalendario } from '../lib/cuenta'
import {
  abierto, cuandoAbre, diaCorto, faseDe, fechaLarga, horaCorta, icsApertura, icsMiTurno, libresDe, libresTotal,
  regresiva, tituloDe, type Fase, type FeriadoDia, type FeriadoEstado, type FeriadoEvento, type FeriadoTurno, type MiLugar,
} from '../lib/feriadoTurnos'
import { inscribirme, liberarLugar, useFeriado } from '../lib/useFeriado'

// TURNOS DE FERIADO — "Largada". The WhatsApp race, made calm: the rules up front,
// a countdown synced to the server, every turno as a row of seats that fill live,
// and one button. Getting a spot drops a ticket in at the top.

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const PLANB_KEY = 'force.feriado.planB'
const buzz = (p: number | number[]) => { try { navigator.vibrate?.(p) } catch { /* no-op */ } }

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

type Aviso = { tono: 'mal' | 'info'; texto: string } | null

export function Feriado({ onClose }: { onClose: () => void }) {
  const [fecha, setFecha] = useState<string | null>(null)
  const { estado, dias, ahora, fase } = useFeriado({ tick: 1000, live: true, fecha })
  const ev = estado?.evento ?? null
  const mio = estado?.mio ?? null
  // stay on the day they are looking at: taking a spot must not jump to another day
  useEffect(() => { if (ev && fecha !== ev.fecha) setFecha(ev.fecha) }, [ev, fecha])
  const [saliendo, setSaliendo] = useState(false)
  const cerrar = () => { setSaliendo(true); window.setTimeout(onClose, 260) }

  // the frame stays put while the day changes: only the body swaps
  return (
    <Shell saliendo={saliendo} onClose={cerrar}>
      {(salir) => !ev || !fase ? (
        <Cuerpo onClose={salir}>
        <div className="fer-empty">
          <div className="fer-empty-ic"><Clock3 size={22} /></div>
          <h1 className="heading text-xl text-white">No hay inscripciones abiertas</h1>
          <p className="text-white/55 text-sm mt-1.5 leading-relaxed">Cuando abramos un feriado, lo vas a ver acá y en Inicio.</p>
        </div>
        </Cuerpo>
      ) : (
        // keyed by day: the chosen turno and the messages belong to one day
        <Inscripcion key={ev.fecha} ev={ev} mio={mio} fase={fase} ahora={ahora} estado={estado!} dias={dias} onDia={setFecha} onClose={salir} />
      )}
    </Shell>
  )
}

/** Two holidays in a row (Carnaval): one sign-up each, switched here. */
function Dias({ dias, ahora, fecha, onDia }: { dias: FeriadoDia[]; ahora: number; fecha: string; onDia: (f: string) => void }) {
  if (dias.length < 2) return null
  return (
    <div className="fer-dias" role="tablist" aria-label="Días">
      {dias.map((d) => {
        const f = faseDe(d.evento, ahora)
        const sub = d.mio ? `Vas ${horaCorta(d.mio.hora)}` : f === 'abierta' ? 'Abierta' : f === 'completo' ? 'Completo'
          : f === 'cerramos' ? 'Cerrado' : f === 'cerrada' ? 'Ya empezó' : 'Pronto'
        return (
          <button key={d.evento.fecha} role="tab" aria-selected={d.evento.fecha === fecha} className="fer-diab tap"
            data-hot={f === 'abierta' && !d.mio ? '1' : '0'} onClick={() => { buzz(6); onDia(d.evento.fecha) }}>
            <span className="fer-diab-d">{diaCorto(d.evento.fecha)}</span>
            <span className="fer-diab-s">{sub}</span>
          </button>
        )
      })}
    </div>
  )
}

function Shell({ saliendo, onClose, children }: { saliendo: boolean; onClose: () => void; children: (salir: () => void) => React.ReactNode }) {
  // Android's back gesture closes the screen instead of leaving the app
  useEffect(() => {
    history.pushState({ feriado: 1 }, '')
    const pop = () => onClose()
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const cerrar = () => { if (history.state?.feriado) history.back(); else onClose() }
  return (
    <div className="fer-screen fixed inset-0 z-40 bg-dark-stage max-w-[448px] mx-auto flex flex-col" data-out={saliendo ? '1' : '0'}
      role="dialog" aria-modal="true" aria-label="Turnos de feriado">
      <div className="fer-glow" aria-hidden />
      {children(cerrar)}
    </div>
  )
}

function Cuerpo({ onClose, children, dock }: { onClose: () => void; children: React.ReactNode; dock?: React.ReactNode }) {
  return (
    <>
      <div className="relative flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <header className="fer-top">
          <span className="kicker">Turnos de feriado</span>
          <button className="fer-x tap" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="fer-body">{children}</div>
      </div>
      {dock}
    </>
  )
}

function Inscripcion({ ev, mio, fase, ahora, estado, dias, onDia, onClose }: {
  ev: FeriadoEvento; mio: MiLugar | null; fase: Fase; ahora: number; estado: FeriadoEstado
  dias: FeriadoDia[]; onDia: (fecha: string) => void; onClose: () => void
}) {
  const primeroLibre = ev.turnos.find((t) => abierto(t, ahora) && libresDe(t, ev.cupo) > 0)?.hora ?? null
  const [sel, setSel] = useState<string | null>(() => mio?.hora ?? primeroLibre)
  const [planB, setPlanB] = useState(() => { try { return localStorage.getItem(PLANB_KEY) !== '0' } catch { return true } })
  const [busy, setBusy] = useState(false)
  const [aviso, setAviso] = useState<Aviso>(null)
  const [recien, setRecien] = useState(false)
  const [salto, setSalto] = useState(false) // the countdown just landed: the button lights up
  const top = useRef<HTMLDivElement>(null)
  const prevFase = useRef(fase)

  useEffect(() => {
    const antes = prevFase.current
    prevFase.current = fase
    if (antes === 'antes' && fase === 'abierta') {
      setSalto(true); buzz([14, 50, 14])
      const t = window.setTimeout(() => setSalto(false), 1600)
      return () => window.clearTimeout(t)
    }
  }, [fase])
  useEffect(() => { if (mio) setSel((s) => s ?? mio.hora) }, [mio])
  useEffect(() => { try { localStorage.setItem(PLANB_KEY, planB ? '1' : '0') } catch { /* no-op */ } }, [planB])

  const turnoSel = ev.turnos.find((t) => t.hora === sel) ?? null
  const selLleno = !!turnoSel && libresDe(turnoSel, ev.cupo) === 0 && turnoSel.hora !== mio?.hora
  const cambio = !!mio && !!sel && sel !== mio.hora

  const anotar = async () => {
    if (!sel || busy) return
    setBusy(true); setAviso(null); buzz(8)
    try {
      const r = await inscribirme(ev.fecha, sel, planB && !mio)
      if (r.ok) {
        setSel(r.hora); setRecien(true); buzz([10, 40, 22])
        top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        window.setTimeout(() => setRecien(false), 2400)
      } else {
        buzz([30, 60, 30])
        setAviso({
          tono: 'mal',
          texto: r.motivo === 'lleno' ? `El de las ${horaCorta(sel)} se llenó justo antes. Elegí otro turno.`
            : r.motivo === 'completo' ? 'Se completaron todos los lugares.'
              : r.motivo === 'cerrado' ? 'Ese turno ya empezó. Elegí uno más tarde.'
                : r.motivo === 'todavia' ? 'Todavía no abrió. Esperá la cuenta regresiva.'
                  : r.motivo === 'cerramos' ? 'Ese feriado no abrimos, así que no hay turnos para anotarse.'
                    : r.motivo === 'socio' ? 'No te encontramos entre los socios activos. Hablá con tu coach y lo resolvemos.'
                  : 'Ese turno ya no está. Mirá la lista de nuevo.',
        })
      }
    } catch {
      setAviso({ tono: 'mal', texto: 'No pudimos confirmar. Revisá la conexión y tocá de nuevo: si ya entraste, no se duplica.' })
    } finally { setBusy(false) }
  }

  const titulo = tituloDe(ev)
  const d = new Date(ev.fecha + 'T12:00:00')
  const puedeAnotar = fase === 'abierta' || (!!mio && fase !== 'cerrada' && fase !== 'antes')
  const conDock = !busy && (cambio || (!mio && (fase === 'antes' || fase === 'abierta'))) || busy

  return (
    <Cuerpo onClose={onClose} dock={conDock && (
      <Dock fase={fase} ev={ev} ahora={ahora} sel={sel} selLleno={selLleno} planB={planB} cambio={cambio}
        busy={busy} salto={salto} onGo={anotar} />
    )}>
      <div ref={top} className="scroll-mt-20" />
      <Dias dias={dias} ahora={ahora} fecha={ev.fecha} onDia={onDia} />
      <section className="fer-hero">
        <div className="cal-leaf fer-leaf" aria-hidden>
          <div className="cal-leaf-m">{MES[d.getMonth()]}</div>
          <div className="cal-leaf-d"><RollNumber value={d.getDate()} delay={500} /></div>
        </div>
        <div className="min-w-0">
          <h1 className="fer-title">{titulo}</h1>
          <p className="fer-sub">
            {cap(fechaLarga(ev.fecha))}
            {ev.horario && !ev.cerrado && <> · abrimos de {ev.horario}</>}
          </p>
        </div>
      </section>

      <div className="fer-state" key={mio ? `mio-${mio.hora}` : fase}>
        {mio
          ? <Ticket ev={ev} mio={mio} recien={recien} fase={fase} ahora={ahora} />
          : <Estado ev={ev} fase={fase} ahora={ahora} />}
      </div>

      {aviso && (
        <div className="fer-aviso" data-tono={aviso.tono} role="alert" key={aviso.texto}>{aviso.texto}</div>
      )}

      {fase !== 'cerramos' && <section className="mt-7">
        <div className="fer-sec-h">
          <span>{mio ? 'Turnos' : 'Elegí tu turno'}</span>
          <span className="fer-sec-meta">{ev.cupo} lugares cada uno</span>
        </div>
        <div className="fer-turnos" role="radiogroup" aria-label="Turnos">
          {ev.turnos.map((t, i) => (
            <TurnoFila key={t.hora} t={t} i={i} ev={ev} ahora={ahora} fase={fase} mio={mio}
              sel={sel === t.hora} onPick={() => { setSel(t.hora); setAviso(null); buzz(6) }} />
          ))}
        </div>
        {!mio && fase !== 'cerrada' && fase !== 'completo' && (
          <button className="fer-planb tap" role="switch" aria-checked={planB} onClick={() => { setPlanB((v) => !v); buzz(6) }}>
            <span className="min-w-0 text-left">
              <span className="block text-white text-[0.9rem] font-bold">Si se llena, anotame en el siguiente</span>
              <span className="block text-white/50 text-[0.75rem] mt-0.5 leading-snug">
                {planB ? 'Si tu turno se completa mientras te anotás, te pasamos al próximo con lugar.' : 'Si tu turno se completa, no te anotamos y elegís otro.'}
              </span>
            </span>
            <span className="fer-switch" data-on={planB ? '1' : '0'} aria-hidden><span /></span>
          </button>
        )}
      </section>}

      {fase !== 'cerramos' && <Reglas ev={ev} ahora={ahora} />}
      {ev.nota && <p className="fer-nota">{ev.nota}</p>}
      {puedeAnotar && mio && <Liberar ev={ev} />}
      <div className="h-36" aria-hidden />
      <span className="sr-only" aria-live="polite">{estado.mio ? `Estás anotado a las ${horaCorta(estado.mio.hora)}` : ''}</span>
    </Cuerpo>
  )
}

// ---- the state module -----------------------------------------------------------

function Estado({ ev, fase, ahora }: { ev: FeriadoEvento; fase: Fase; ahora: number }) {
  const total = ev.turnos.filter((t) => abierto(t, ahora)).length * ev.cupo
  if (fase === 'pronto') {
    return (
      <div className="fer-card">
        <div className="fer-k">Inscripción</div>
        <div className="text-white text-[1.35rem] font-black leading-tight mt-1">Abre pronto</div>
        <p className="text-white/55 text-sm mt-1.5 leading-relaxed">Estamos definiendo el horario. Apenas esté, la cuenta regresiva aparece acá.</p>
      </div>
    )
  }
  if (fase === 'antes') {
    const r = regresiva(ev.apertura! - ahora)
    const ya = r.total <= 10
    const ics = icsApertura(ev)
    return (
      <div className="fer-card fer-count" data-ya={ya ? '1' : '0'}>
        <div className="fer-k">La inscripción abre en</div>
        <div className="fer-clock" role="timer" aria-label={`Abre ${cuandoAbre(ev.apertura!, ahora)}`}>
          {r.d > 0 && <Unidad n={r.d} u="días" pad={false} />}
          {(r.d > 0 || r.h > 0) && <Unidad n={r.h} u="h" />}
          <Unidad n={r.m} u="min" />
          {r.d === 0 && <Unidad n={r.s} u="seg" />}
        </div>
        <div className="fer-count-foot">
          <span className="text-white/60 text-[0.8rem] font-semibold">Abre {cuandoAbre(ev.apertura!, ahora)}</span>
          {ics && r.total > 300 && (
            <button className="fer-mini tap" onClick={() => abrirEnCalendario(ics, 'force-inscripcion.ics')}>
              <CalendarPlus size={14} /> Recordármelo
            </button>
          )}
        </div>
      </div>
    )
  }
  if (fase === 'abierta') {
    const libres = libresTotal(ev, ahora)
    return (
      <div className="fer-card fer-open">
        <div className="fer-k flex items-center gap-2"><span className="fer-live" aria-hidden /> Inscripción abierta</div>
        <div className="flex items-baseline gap-2 mt-1.5">
          <span className="fer-big"><RollNumber value={libres} /></span>
          <span className="text-white/60 text-sm font-bold">{libres === 1 ? 'lugar libre' : 'lugares libres'} de {total}</span>
        </div>
        <div className="fer-meter" aria-hidden>
          {ev.turnos.filter((t) => abierto(t, ahora)).map((t) => (
            <span key={t.hora} style={{ ['--f' as string]: Math.min(1, t.ocupados / ev.cupo) } as CSSProperties} />
          ))}
        </div>
      </div>
    )
  }
  if (fase === 'cerramos') {
    return (
      <div className="fer-card">
        <div className="fer-k">Este feriado</div>
        <div className="text-white text-[1.35rem] font-black leading-tight mt-1">Ese día no abrimos</div>
        <p className="text-white/55 text-sm mt-1.5 leading-relaxed">Descansá y disfrutalo. Volvemos con los turnos de siempre al día siguiente.</p>
      </div>
    )
  }
  if (fase === 'completo') {
    return (
      <div className="fer-card">
        <div className="fer-k">Inscripción</div>
        <div className="text-white text-[1.35rem] font-black leading-tight mt-1">Se completaron los {total} lugares</div>
        <p className="text-white/55 text-sm mt-1.5 leading-relaxed">Si alguien libera su lugar, aparece acá al instante. Mirá de nuevo más tarde.</p>
      </div>
    )
  }
  return (
    <div className="fer-card">
      <div className="fer-k">Inscripción cerrada</div>
      <div className="text-white text-[1.35rem] font-black leading-tight mt-1">Los turnos ya empezaron</div>
      <p className="text-white/55 text-sm mt-1.5 leading-relaxed">Que tengas un lindo feriado.</p>
    </div>
  )
}

function Unidad({ n, u, pad = true }: { n: number; u: string; pad?: boolean }) {
  return (
    <span className="fer-unit">
      <span className="fer-num"><RollNumber value={pad ? String(n).padStart(2, '0') : String(n)} step={0} /></span>
      <span className="fer-u">{u}</span>
    </span>
  )
}

function Ticket({ ev, mio, recien, fase, ahora }: { ev: FeriadoEvento; mio: MiLugar; recien: boolean; fase: Fase; ahora: number }) {
  const t = ev.turnos.find((x) => x.hora === mio.hora)
  const con = (t?.nombres ?? []).filter((n, i) => i !== mio.lugar - 1 && n !== 'Vos')
  const empezo = !!t && !abierto(t, ahora)
  return (
    <div className="fer-ticket" data-new={recien ? '1' : '0'}>
      <div className="fer-ticket-top">
        <div className="flex items-center gap-2">
          <span className="fer-check"><Check size={14} strokeWidth={3} /></span>
          <span className="text-gold text-[0.72rem] font-black uppercase tracking-micro">{empezo ? 'Tu turno' : 'Estás adentro'}</span>
        </div>
        <div className="flex items-end justify-between gap-3 mt-3">
          <div>
            <div className="fer-ticket-k">Turno</div>
            <div className="fer-ticket-hora">{horaCorta(mio.hora)}</div>
          </div>
          <div className="text-right">
            <div className="fer-ticket-k">Lugar</div>
            <div className="fer-ticket-lugar"><span className="text-white">{mio.lugar}</span><span className="text-white/35"> de {ev.cupo}</span></div>
          </div>
        </div>
        {mio.antes && (
          <p className="fer-movido">Cambió el horario: arrancamos más {mio.hora > mio.antes ? 'tarde' : 'temprano'}. Tu turno sigue siendo el mismo y pasó de las {horaCorta(mio.antes)} a las {horaCorta(mio.hora)}.</p>
        )}
        {mio.como === 'siguiente' && !mio.antes && (
          <p className="text-white/70 text-[0.8rem] leading-snug mt-3">El turno que elegiste se llenó mientras te anotabas: te pasamos a este, el siguiente con lugar.</p>
        )}
      </div>
      <div className="fer-perf" aria-hidden />
      <div className="fer-ticket-stub">
        <div className="min-w-0">
          <div className="text-white text-[0.85rem] font-bold truncate">{tituloDe(ev)} · {fechaLarga(ev.fecha)}</div>
          <div className="text-white/50 text-[0.72rem] mt-0.5 truncate">
            {con.length ? `Con vos: ${con.slice(0, 4).join(', ')}${con.length > 4 ? ` y ${con.length - 4} más` : ''}` : 'Sos el primero de este turno'}
          </div>
        </div>
        {fase !== 'cerrada' && (
          <button className="fer-mini tap shrink-0" onClick={() => abrirEnCalendario(icsMiTurno(ev, mio.hora), 'force-feriado.ics')} aria-label="Agregar al calendario">
            <CalendarPlus size={14} /> Agendar
          </button>
        )}
      </div>
    </div>
  )
}

// ---- turnos ---------------------------------------------------------------------

function TurnoFila({ t, i, ev, ahora, fase, mio, sel, onPick }: {
  t: FeriadoTurno; i: number; ev: FeriadoEvento; ahora: number; fase: Fase; mio: MiLugar | null; sel: boolean; onPick: () => void
}) {
  const libres = libresDe(t, ev.cupo)
  const mine = mio?.hora === t.hora
  const cerrado = !abierto(t, ahora)
  const lleno = libres === 0 && !mine
  const estado = mine ? 'mio' : cerrado ? 'cerrado' : lleno ? 'lleno' : 'libre'
  const caption = mine ? 'Tu turno'
    : cerrado ? 'Ya empezó'
      : fase === 'antes' || fase === 'pronto' ? `${ev.cupo} lugares`
        : lleno ? 'Completo'
          : libres === 1 ? 'Último lugar' : `${libres} libres`
  const disabled = cerrado || lleno || fase === 'cerrada'
  const nombres = t.nombres.filter((n) => n !== 'Vos')
  return (
    <button className="fer-turno tap" role="radio" aria-checked={sel} data-sel={sel ? '1' : '0'} data-state={estado}
      data-urge={!mine && !cerrado && libres > 0 && libres <= 2 && fase === 'abierta' ? '1' : '0'}
      disabled={disabled} onClick={onPick} style={{ ['--i' as string]: i } as CSSProperties}
      aria-label={`${horaCorta(t.hora)}: ${caption}`}>
      <div className="fer-turno-row">
        <div className="fer-hora">
          <span className="fer-hora-n">{horaCorta(t.hora)}</span>
          <span className="fer-hora-c">{caption}</span>
        </div>
        <Asientos cupo={ev.cupo} ocupados={t.ocupados} mio={mine ? mio!.lugar : 0} />
        <span className="fer-radio" aria-hidden>{(sel || mine) && <Check size={12} strokeWidth={3.2} />}</span>
      </div>
      {sel && nombres.length > 0 && fase !== 'antes' && (
        <div className="fer-quienes">Van: {nombres.slice(0, 5).join(', ')}{nombres.length > 5 ? ` y ${nombres.length - 5} más` : ''}</div>
      )}
    </button>
  )
}

/** The signature: one capsule per spot. A seat that gets taken drops in; yours glows. */
function Asientos({ cupo, ocupados, mio }: { cupo: number; ocupados: number; mio: number }) {
  return (
    <span className="fer-seats" aria-hidden style={{ ['--n' as string]: cupo } as CSSProperties}>
      {Array.from({ length: cupo }, (_, k) => {
        const on = k < ocupados
        const yo = mio === k + 1
        return <span key={`${k}-${on ? 1 : 0}-${yo ? 1 : 0}`} className="fer-seat" data-on={on ? '1' : '0'} data-yo={yo ? '1' : '0'} style={{ ['--k' as string]: k } as CSSProperties} />
      })}
    </span>
  )
}

// ---- rules, release, dock -------------------------------------------------------

function Reglas({ ev, ahora }: { ev: FeriadoEvento; ahora: number }) {
  const items = useMemo(() => [
    { Icon: Clock3, t: ev.apertura == null ? 'Abre en el horario que avisemos' : `${ahora < ev.apertura ? 'Abre' : 'Abrió'} ${cuandoAbre(ev.apertura, ahora)}`,
      d: 'Desde ese momento, por orden de llegada. Cuenta cuando tocás Anotarme, no antes.' },
    { Icon: Users, t: `${ev.turnos.length} turnos de ${ev.cupo} lugares`,
      d: 'Si tu turno se llena, te pasamos al siguiente con lugar. Si preferís elegir vos, apagá esa opción.' },
    { Icon: HeartHandshake, t: 'Un lugar por persona',
      d: 'Si al final no podés venir, liberá tu lugar: así lo aprovecha otro de la familia FORCE.' },
  ], [ev, Math.floor(ahora / 60_000)]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="mt-8">
      <div className="fer-sec-h"><span>Cómo funciona</span></div>
      <ol className="fer-reglas">
        {items.map(({ Icon, t, d }, i) => (
          <li key={i} style={{ ['--i' as string]: i } as CSSProperties}>
            <span className="fer-regla-ic"><Icon size={16} /></span>
            <span className="min-w-0">
              <span className="block text-white text-[0.9rem] font-bold">{t}</span>
              <span className="block text-white/55 text-[0.8rem] leading-relaxed mt-0.5">{d}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Liberar({ ev }: { ev: FeriadoEvento }) {
  const [armado, setArmado] = useState(false)
  const [fallo, setFallo] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!armado) return; const t = window.setTimeout(() => setArmado(false), 4000); return () => window.clearTimeout(t) }, [armado])
  const go = async () => {
    if (!armado) { setArmado(true); buzz(10); return }
    setBusy(true)
    setFallo(false)
    try { await liberarLugar(ev.fecha) } catch { setFallo(true) } finally { setBusy(false); setArmado(false) }
  }
  return (
    <div className="mt-6 text-center">
      <button className="fer-liberar tap" data-armado={armado ? '1' : '0'} onClick={go} disabled={busy}>
        {busy ? 'Liberando…' : armado ? 'Tocá de nuevo para liberar tu lugar' : 'No puedo ir: liberar mi lugar'}
      </button>
      {fallo && <p className="text-white/80 text-[0.8rem] mt-2" role="alert">No pudimos liberarlo: todavía tenés tu lugar. Revisá la conexión y probá de nuevo.</p>}
      <p className="text-white/35 text-[0.7rem] mt-2">Tu lugar pasa a quien lo necesite. {tituloDe(ev)} sigue abierto para vos si hay cupo.</p>
    </div>
  )
}

function Dock({ fase, ev, ahora, sel, selLleno, planB, cambio, busy, salto, onGo }: {
  fase: Fase; ev: FeriadoEvento; ahora: number; sel: string | null; selLleno: boolean; planB: boolean; cambio: boolean
  busy: boolean; salto: boolean; onGo: () => void
}) {
  let label: React.ReactNode
  let enabled = false
  if (busy) label = <><Loader2 size={18} className="fer-spin" /> Guardando tu lugar…</>
  else if (fase === 'antes') {
    const r = regresiva(ev.apertura! - ahora)
    const p = (n: number) => String(n).padStart(2, '0')
    label = <span className="tabular-nums">Se habilita en {r.d ? `${r.d} d ${p(r.h)}:${p(r.m)}` : r.h ? `${r.h}:${p(r.m)}:${p(r.s)}` : `${p(r.m)}:${p(r.s)}`}</span>
  } else if (!sel) label = 'Elegí un turno'
  else if (cambio) { label = selLleno ? 'Ese turno está completo' : `Cambiarme a las ${horaCorta(sel)}`; enabled = !selLleno }
  else if (selLleno) { label = planB ? 'Anotarme en el siguiente libre' : 'Ese turno está completo'; enabled = planB }
  else { label = <>Anotarme a las {horaCorta(sel)}</>; enabled = true }
  return (
    <div className="fer-dock">
      {fase === 'antes' && sel && <div className="fer-dock-hint">Ya elegiste el de las {horaCorta(sel)}. Cuando llegue a cero, tocá el botón.</div>}
      <button className="fer-go" data-on={enabled ? '1' : '0'} data-salto={salto ? '1' : '0'} disabled={!enabled || busy} onClick={onGo} aria-busy={busy}>
        <span className="sheen" aria-hidden />
        {label}
      </button>
    </div>
  )
}
