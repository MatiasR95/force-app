import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BadgeCheck, Banknote, CalendarPlus, Check, ChevronDown, ChevronRight, Copy, MessageCircle,
  RefreshCw, ScrollText, RotateCcw, Users, Clock3, CalendarClock,
} from 'lucide-react'
import emblem from '../assets/logo/emblem_gold_t.png'
import { FoilTilt } from '../components/FoilTilt'
import { fiestas } from '../lib/fiestas'
import { BowSvg, NavSnow, SnowflakeMark, starPath } from '../components/fiestas/Adornos'
import { getClientName, getGender } from '../lib/store'
import { isDemo } from '../lib/api'
import { EDICION } from '../lib/reglamento'
import { REGLAMENTO_URL, reglamentoAceptado } from '../lib/reglamentoStore'
import { useCuenta, refreshCuenta, setDemoCuenta, getDemoCuenta } from '../lib/useCuenta'
import { useFeriado } from '../lib/useFeriado'
import { cuandoAbre, horaCorta, libresTotal, tituloDe } from '../lib/feriadoTurnos'
import {
  cuotasQueFaltan, diasVencida, fechaCorta, formatARS, mesDe, recargoAcumulado, semanasDeAtraso,
  type DemoRol, type PagoConfig, type PagoEstado, type PagoInfo,
} from '../lib/pagos'
import {
  DIAS, DIAS_SEMANA, abrirEnCalendario, cuandoTurno, diaLimite, diasDelMes, esFeriado, icsCuota,
  icsTurnos, inicialDia, nombreDia, porDia, proximoTurno, type ProximoTurno, type Turnos,
} from '../lib/cuenta'

// MI CUENTA — lo organizativo de FORCE en una pantalla: tus turnos (los que carga un
// coach en el Panel) y tu cuota (el maestro de cobros). Solo lectura.
//
// La pieza central es EL PASE: una credencial estilo Wallet que se da vuelta. Al
// frente, quién sos y cuándo entrenás; al dorso, cómo pagar. Debajo, la cuota como
// el bisel de un reloj (una marca por día del mes, la ventana de pago en oro, la aguja
// en hoy) y los turnos como filas.
//
// Reglas de la cuota que no se aflojan acá (docs/PLAN-PAGOS.md):
//   - nunca acusa: todo "pendiente" ofrece "ya pagué" y dice hasta cuándo está cargado;
//   - a quien le pagan la cuota no se le muestra deuda ni monto;
//   - a quien no está activo no se le reclama nada.

/** "now" that moves: the countdown to the next turno stays honest while you look. */
function useAhora(ms = 30_000) {
  const [t, setT] = useState(() => new Date())
  useEffect(() => { const id = window.setInterval(() => setT(new Date()), ms); return () => window.clearInterval(id) }, [ms])
  return t
}

export function Cuenta({ abrirPago = false, onAbierto, onFeriado }: { abrirPago?: boolean; onAbierto?: () => void; onFeriado?: () => void } = {}) {
  const { pago, turnos, config, leidoEl, cargando } = useCuenta()
  const [flipped, setFlipped] = useState(false)
  // arriving from "Cómo pagar" (Inicio / Perfil): turn the pass once it has landed
  useEffect(() => {
    if (!abrirPago) return
    const t = window.setTimeout(() => { setFlipped(true); onAbierto?.() }, 650)
    return () => window.clearTimeout(t)
  }, [abrirPago]) // eslint-disable-line react-hooks/exhaustive-deps
  const [refresh, setRefresh] = useState<'idle' | 'busy' | 'ok'>('idle')
  const ahora = useAhora()
  const prox = useMemo(() => proximoTurno(turnos, ahora), [turnos, ahora])
  const top = useRef<HTMLDivElement>(null)

  const g = pago?.grupo
  const meLaPagan = !!g && !g.soyPagador
  const activo = pago?.activo !== false
  const debe = !!pago && pago.estado !== 'al_dia' && !meLaPagan && activo
  const puedePagar = !!pago && !meLaPagan && activo && !!(config.alias || config.cvu)

  const verComoPagar = () => {
    setFlipped(true)
    top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    try { navigator.vibrate?.(10) } catch { /* no-op */ }
  }
  const doRefresh = () => {
    if (refresh === 'busy') return
    setRefresh('busy')
    Promise.allSettled([refreshCuenta(), new Promise((r) => window.setTimeout(r, 600))]).then(() => {
      setRefresh('ok'); window.setTimeout(() => setRefresh('idle'), 1300)
    })
  }

  return (
    <div className="px-4 pt-[calc(var(--safe-top)+1rem)] pb-24 stagger">
      <div ref={top} className="flex items-end justify-between gap-3 mb-5 scroll-mt-4">
        <div>
          <div className="kicker">Turnos · cuota · pagos</div>
          <h1 className="heading text-2xl text-white mt-0.5">Mi cuenta</h1>
        </div>
        {!isDemo() && (
          <button onClick={doRefresh} aria-label="Actualizar mi cuenta" aria-busy={refresh === 'busy'}
            className={`press h-11 w-11 grid place-items-center rounded-full border transition
              ${refresh === 'ok' ? 'bg-gold/20 border-gold/50 text-gold' : 'bg-white/8 border-white/10 text-white/70'}`}>
            {refresh === 'ok' ? <Check size={18} className="copied-pop" /> : <RefreshCw size={18} className={refresh === 'busy' ? 'animate-spin' : ''} />}
          </button>
        )}
      </div>

      {/* EL PASE */}
      <Pase flipped={flipped} setFlipped={setFlipped} pago={pago} config={config} turnos={turnos}
        prox={prox} ahora={ahora} puedePagar={puedePagar} debe={debe} cargando={cargando} />

      {/* cuota */}
      {pago && <CuotaDial pago={pago} config={config} hoy={ahora} onPagar={debe && puedePagar ? verComoPagar : undefined} />}
      {pago && meLaPagan && g && (
        <p className="mt-4 px-1 text-white/70 text-sm flex items-start gap-2.5">
          <Users size={17} className="text-gold shrink-0 mt-0.5" />
          <span>Tu cuota de {mesDe(pago.periodo)} la paga {g.pagador}. No tenés que hacer nada.</span>
        </p>
      )}
      {pago && !activo && config.whatsapp && (
        <a href={`https://wa.me/${config.whatsapp ?? ''}?text=${encodeURIComponent('¡Hola! Quiero volver a entrenar en FORCE.')}`}
          target="_blank" rel="noreferrer"
          className="press mt-4 card flex items-center gap-3 px-4 py-3.5">
          <MessageCircle size={18} className="text-gold shrink-0" />
          <span className="text-white/80 text-sm flex-1">No figurás con turnos este mes. ¿Querés volver? Escribinos.</span>
          <ChevronRight size={17} className="text-white/45" />
        </a>
      )}

      {/* turnos de feriado (inscripción por orden de llegada) */}
      {onFeriado && <FeriadoFila onOpen={onFeriado} />}

      {/* turnos */}
      {turnos && (turnos.fijos.length > 0 || turnos.recuperos.length > 0) && (
        <TurnosLista turnos={turnos} prox={prox} />
      )}

      {/* el aviso que sí llega con el teléfono bloqueado */}
      {(!!turnos?.fijos.length || (!!pago && !meLaPagan && activo)) && (
        <Calendario turnos={turnos} config={config} conCuota={!!pago && !meLaPagan && activo} />
      )}

      {!!pago?.precios?.length && !meLaPagan && <Precios pago={pago} />}

      <ReglamentoFila />

      <p className="mt-7 px-1 text-white/40 text-[0.7rem] leading-relaxed">
        Turnos y cuota salen de lo que cargan los coaches.
        {pago && <> Pagos registrados al {fechaCorta(pago.actualizadoAl)}.</>}
        {leidoEl && !isDemo() && <> Actualizado {haceCuanto(leidoEl)}.</>}
        {' '}¿Algo no coincide?{' '}
        {config.whatsapp
          ? <><a className="text-gold font-semibold" target="_blank" rel="noreferrer"
              href={`https://wa.me/${config.whatsapp}`}>Escribinos</a>.</>
          : 'Avisale a tu coach.'}
      </p>

      {isDemo() && <DemoSwitch />}
    </div>
  )
}

function haceCuanto(ms: number): string {
  const min = Math.round((Date.now() - ms) / 60_000)
  if (min < 1) return 'recién'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  return h < 24 ? `hace ${h} h` : `el ${new Date(ms).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })}`
}

// ---- El pase --------------------------------------------------------------------

function Pase({ flipped, setFlipped, pago, config, turnos, prox, ahora, puedePagar, debe, cargando }: {
  flipped: boolean; setFlipped: (f: boolean) => void
  pago: PagoInfo | null; config: PagoConfig; turnos: Turnos | null; prox: ProximoTurno | null
  ahora: Date; puedePagar: boolean; debe: boolean; cargando: boolean
}) {
  const front = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLDivElement>(null)
  // the hidden face must not be reachable by Tab / screen readers
  useEffect(() => {
    front.current?.toggleAttribute('inert', flipped)
    back.current?.toggleAttribute('inert', !flipped)
  }, [flipped])
  // the stage takes the height of the face on show (the back is far taller)
  const [faceH, setFaceH] = useState<number>()
  useLayoutEffect(() => {
    const face = flipped ? back.current : front.current
    if (!face) return
    const fit = () => setFaceH(face.offsetHeight)
    fit()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(fit)
    ro.observe(face)
    return () => ro.disconnect()
  }, [flipped])

  const nombre = getClientName()
  const socio = getGender() === 'F' ? 'Socia' : 'Socio'
  const plan = pago?.dias ? `${pago.dias} ${pago.dias === 1 ? 'día' : 'días'} x sem` : null
  const flip = (v: boolean) => { setFlipped(v); try { navigator.vibrate?.(8) } catch { /* no-op */ } }
  // Christmas edition of the pass: snow resting on its top edge + a snowflake in the foil
  const fx = !!fiestas()

  return (
    <div className="pass-stage">
      <div className="pass-flip" data-flipped={flipped ? '1' : '0'}
        style={faceH ? ({ ['--face-h' as string]: `${faceH}px` }) : undefined}>
        {/* FRENTE */}
        <div ref={front} className="pass-face">
          <FoilTilt className="pass-front rounded-[22px]">
            <span className="pass-glint" aria-hidden />
            {fx && <span className="fx-pass-flake" aria-hidden><SnowflakeMark /></span>}
            {fx && <NavSnow className="fx-passsnow" />}
            <div className="relative px-5 pt-4 pb-5">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <div className="flex items-center gap-2">
                  <img src={emblem} alt="" className="h-7 w-7 object-contain" />
                  <span className="text-[0.6rem] font-bold uppercase tracking-[0.28em] text-white/60 whitespace-nowrap">FORCE · {socio}</span>
                </div>
                {plan && (
                  <span className="rounded-full border border-gold/35 bg-gold/[0.08] px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-wide text-gold tabular-nums whitespace-nowrap shrink-0">{plan}</span>
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 min-w-0">
                <h2 className="heading text-white text-[1.45rem] truncate max-w-full">{nombre ?? 'Tu pase'}</h2>
                {fx && <span className="fx-pass-ed shrink-0">Fiestas</span>}
              </div>

              {prox ? <ProximoTurnoTile prox={prox} ahora={ahora} /> : (
                <div className="mt-4 flex items-center gap-3">
                  <span className="h-12 w-12 shrink-0 grid place-items-center rounded-2xl bg-white/[0.05] border border-white/10 text-white/50">
                    <CalendarClock size={20} />
                  </span>
                  <p className="text-white/55 text-sm leading-snug">
                    {cargando ? 'Buscando tus turnos…'
                      : turnos ? 'Todavía no tenés turnos fijos cargados. Tu coach los anota en el Panel.'
                        : 'Tus turnos aparecen acá cuando tu coach los carga en el Panel.'}
                  </p>
                </div>
              )}

              {turnos && turnos.fijos.length > 0 && <SemanaStrip turnos={turnos} hoy={ahora} prox={prox} />}
            </div>

            <div className="pass-perf" aria-hidden />

            {/* talón: la cuota en una línea + la vuelta al dorso */}
            <div className="relative flex flex-wrap items-center gap-3 px-5 py-3.5">
              <div className="flex-1 min-w-[9.5rem]">
                <div className="text-[0.58rem] uppercase tracking-micro font-bold text-white/45">
                  {pago ? `Cuota de ${mesDe(pago.periodo)}` : 'Cuota'}
                </div>
                <div className="text-sm font-bold mt-0.5 truncate">{pago ? <EstadoCorto pago={pago} config={config} /> : (
                  <span className="text-white/50 font-semibold">{cargando ? 'Leyendo…' : 'Aparece cuando la planilla está al día'}</span>
                )}</div>
              </div>
              {puedePagar && (
                <button onClick={() => flip(true)}
                  className={`press shrink-0 inline-flex items-center gap-1.5 rounded-full min-h-[40px] px-3.5 text-xs font-black uppercase tracking-wide
                    ${debe ? 'btn-glow bg-gold-fill text-ink' : 'border border-gold/40 text-gold'}`}>
                  <Banknote size={15} /> {debe ? 'Pagar' : 'Datos de pago'}
                </button>
              )}
            </div>
          </FoilTilt>
        </div>

        {/* DORSO */}
        <div ref={back} className="pass-face pass-back" aria-hidden={!flipped}>
          {pago && <Dorso pago={pago} config={config} onBack={() => flip(false)} />}
        </div>
      </div>
    </div>
  )
}

/** Cuánto falta, siempre: "en 40 min", "en 32 h", "en 3 días". */
function falta(enMin: number): string {
  if (enMin <= 0) return 'en curso'
  if (enMin < 60) return `en ${enMin} min`
  if (enMin < 48 * 60) return `en ${Math.round(enMin / 60)} h`
  const d = Math.round(enMin / 1440)
  return `en ${d} día${d === 1 ? '' : 's'}`
}

/** Próximo turno: a calendar tile (month band + day) beside the day, the time and the countdown. */
function ProximoTurnoTile({ prox, ahora }: { prox: ProximoTurno; ahora: Date }) {
  const { dia } = cuandoTurno(prox, ahora)
  const f = new Date(prox.fecha + 'T12:00:00')
  const mes = f.toLocaleDateString('es-AR', { month: 'short' }).replace('.', '')
  const hoy = dia === 'hoy'
  const fer = prox.salteados[0]
  return (
    <div className="mt-4 flex items-center gap-3.5">
      <div className="cal-tile shrink-0 w-[3.4rem] overflow-hidden rounded-[14px] text-center bg-white/[0.06] border border-white/[0.12]"
        aria-hidden>
        <div className="bg-gold-fill text-ink text-[0.55rem] font-black uppercase tracking-[0.18em] py-[3px]">{mes}</div>
        <div className="text-white text-[1.55rem] font-black tabular-nums leading-none pt-1.5 pb-2">{f.getDate()}</div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[0.58rem] uppercase tracking-micro font-bold text-white/45">Próximo turno</div>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="heading text-[1.35rem] text-white leading-none first-letter:uppercase truncate">{dia}</span>
          <span className="text-gold text-[1.35rem] font-black tabular-nums leading-none">{prox.hora}</span>
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 text-[0.72rem] font-semibold text-white/60">
          {hoy ? <span className="live-dot mr-0.5" aria-hidden /> : <Clock3 size={12} className="text-gold/80" aria-hidden />}
          <span className="truncate">
            {prox.recupero ? 'Recuperás' : 'Turno fijo'} · {falta(prox.enMin)}
            {fer && <span className="text-white/45"> · el {Number(fer.fecha.slice(8))} es feriado</span>}
          </span>
        </div>
      </div>
    </div>
  )
}

/** The week as a calendar strip: one cell per day, the time inside the days you train,
 *  the next turno filled gold, today ringed. Compact: one row, everything readable. */
function SemanaStrip({ turnos, hoy, prox }: { turnos: Turnos; hoy: Date; prox: ProximoTurno | null }) {
  const dias = porDia(turnos.fijos)
  const hoyDia = DIAS[hoy.getDay()]
  const proxDia = prox && !prox.recupero ? DIAS[new Date(prox.fecha + 'T12:00:00').getDay()] : null
  const lunes = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - ((hoy.getDay() + 6) % 7))
  const fechaDe = (i: number) => {
    const d = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + i)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const label = [...dias.entries()].map(([d, l]) => `${nombreDia(d)} ${l.map((t) => t.hora).join(' y ')}`).join(', ')
  return (
    // times are sized off the strip, so six cells never collide on a narrow phone
    <div className="mt-4" style={{ containerType: 'inline-size' }}>
    <div className="grid grid-cols-6 gap-[min(.375rem,2.2cqi)]" role="img" aria-label={`Tus turnos: ${label}`}>
      {DIAS_SEMANA.map((d, i) => {
        const l = dias.get(d) ?? []
        const on = l.length > 0
        const next = d === proxDia
        const esHoy = d === hoyDia
        const fer = on ? esFeriado(fechaDe(i)) : null
        const md = fechaDe(i).slice(5)
        const noche = md === '12-24' ? 'Nochebuena' : md === '12-31' ? 'Fin de año' : null
        return (
          <div key={d} style={{ animationDelay: `${380 + i * 45}ms` }}
            className={`cell-in relative h-[3.25rem] rounded-xl flex flex-col items-center justify-center gap-1
              ${next ? 'bg-gold-fill text-ink shadow-[0_6px_18px_-6px_rgb(var(--gold-rgb)/0.7)]'
                : on ? 'bg-gold/[0.10] border border-gold/25'
                  : 'bg-white/[0.03] border border-white/[0.06]'}
              ${esHoy && !next ? 'ring-1 ring-white/50' : ''} ${fer ? 'opacity-45' : ''}`}>
            <span className={`text-[0.6rem] font-black leading-none ${next ? 'text-ink/75' : on ? 'text-gold' : 'text-white/35'}`}>{inicialDia(d)}</span>
            {on
              ? <span className={`text-[min(.66rem,4.2cqi)] font-black tabular-nums leading-none ${next ? 'text-ink' : 'text-white/90'} ${fer ? 'line-through' : ''}`}>{l[0].hora}</span>
              : <span className="h-1 w-1 rounded-full bg-white/20" aria-hidden />}
            {l.length > 1 && <span className="absolute top-1 right-1.5 text-[0.5rem] font-black opacity-70">+{l.length - 1}</span>}
            {noche && (
              <svg viewBox="0 0 20 20" className="fx-noche" aria-label={noche} role="img"><path d={starPath(10, 10.5, 8.5)} /></svg>
            )}
          </div>
        )
      })}
    </div>
    </div>
  )
}

function EstadoCorto({ pago, config }: { pago: PagoInfo; config: PagoConfig }) {
  const g = pago.grupo
  const lim = diaLimite(config)
  if (pago.estado === 'al_dia') return <span className="inline-flex items-center gap-1.5 text-gold"><BadgeCheck size={16} /> Al día</span>
  if (g && !g.soyPagador) return <span className="text-white/75">La paga {g.pagador}</span>
  if (pago.activo === false) return <span className="text-white/60">Sin turnos este mes</span>
  if (pago.estado === 'vencida') return <span className="text-white">Pendiente · venció el {lim}</span>
  if (pago.estado === 'ultimo_dia') return <span className="text-white">Vence hoy</span>
  return <span className="text-white/90">Vence el {lim}</span>
}

/** El dorso: cómo pagar. Efectivo primero (lo que FORCE prefiere), datos con un toque para copiar. */
function Dorso({ pago, config, onBack }: { pago: PagoInfo; config: PagoConfig; onBack: () => void }) {
  const mes = mesDe(pago.periodo)
  const lim = diaLimite(config)
  const g = pago.grupo?.soyPagador ? pago.grupo : null
  const recargo = pago.estado === 'vencida' && config.recargoSemanal ? recargoAcumulado(config, new Date(), lim) : 0
  const semanas = semanasDeAtraso(new Date(), lim)
  return (
    <div className="px-5 pt-4 pb-4 h-full flex flex-col">
      <div className="flex items-center justify-between">
        <span className="text-[0.6rem] font-bold uppercase tracking-[0.28em] text-white/60">Cómo pagar</span>
        <button onClick={onBack} aria-label="Volver al frente del pase"
          className="press -mr-2 h-10 px-3 inline-flex items-center gap-1.5 rounded-full text-white/60 text-xs font-bold">
          <RotateCcw size={14} /> Volver
        </button>
      </div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <div className="min-w-0">
          {pago.monto != null && <div className="text-white text-[2.2rem] font-light tabular-nums leading-none tracking-tight">{formatARS(pago.monto)}</div>}
          <p className="text-white/55 text-xs mt-1.5">
            {g ? `${cuotasQueFaltan(g) ?? `Las ${g.cuotasTotales} cuotas`} de ${mes}` : `Cuota de ${mes}`}{pago.estado === 'vencida' ? '' : ` · hasta el ${lim}`}
          </p>
        </div>
      </div>
      {recargo > 0 && (
        <p className="text-white/55 text-[0.7rem] mt-2 leading-snug">
          Pasado el {lim} se suman {formatARS(config.recargoSemanal!)} por semana: {semanas === 1 ? 'va 1 semana' : `van ${semanas} semanas`} ({formatARS(recargo)}).
        </p>
      )}
      <div className="mt-3 rounded-2xl bg-white/[0.04] border border-white/[0.07] divide-y divide-white/[0.07]">
        {config.alias && <Copiable label="Alias" valor={config.alias} />}
        {config.cvu && <Copiable label="CVU" valor={config.cvu} mono />}
        {(config.titular || config.banco) && (
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <span className="text-white/45 text-[0.7rem] font-bold uppercase tracking-wide">Titular</span>
            <span className="text-white/85 text-xs font-semibold truncate text-right">
              {config.titular}{config.titular && config.banco ? ' · ' : ''}{config.banco}
            </span>
          </div>
        )}
      </div>
      <p className="text-white/55 text-[0.7rem] mt-2.5 leading-snug">
        <Banknote size={12} className="inline -mt-0.5 mr-1 text-gold" />
        Si podés, en efectivo en el local cuando venís a entrenar. Nos da una mano enorme.
      </p>
      <a href={`https://wa.me/${config.whatsapp ?? ''}?text=${encodeURIComponent(`¡Hola! Ya aboné la cuota de ${mes}. Les aviso para que lo registren.`)}`}
        target="_blank" rel="noreferrer"
        className="press mt-auto pt-3">
        <span className="w-full min-h-[44px] rounded-full border border-gold/45 text-gold text-xs font-black uppercase tracking-wide flex items-center justify-center gap-2">
          <MessageCircle size={15} /> Ya pagué, avisar
        </span>
      </a>
    </div>
  )
}

function Copiable({ label, valor, mono }: { label: string; valor: string; mono?: boolean }) {
  const [ok, setOk] = useState(false)
  const copiar = () => {
    navigator.clipboard?.writeText(valor).then(() => {
      setOk(true)
      try { navigator.vibrate?.(8) } catch { /* no-op */ }
      window.setTimeout(() => setOk(false), 1600)
    }).catch(() => { /* sin permiso: el valor está a la vista */ })
  }
  return (
    <button onClick={copiar} aria-label={`Copiar ${label}: ${valor}`}
      className="w-full flex items-center justify-between gap-3 px-3.5 min-h-[46px] text-left active:bg-white/[0.04] transition-colors">
      <span className="text-white/45 text-[0.7rem] font-bold uppercase tracking-wide shrink-0">{label}</span>
      <span className="flex items-center gap-2 min-w-0">
        <span className={`text-white font-bold truncate ${mono ? 'tabular-nums text-[0.72rem] tracking-wide' : 'text-sm'}`}>{valor}</span>
        {ok ? <Check size={15} className="text-gold shrink-0 copied-pop" /> : <Copy size={14} className="text-white/45 shrink-0" />}
      </span>
      <span className="sr-only" aria-live="polite">{ok ? `${label} copiado` : ''}</span>
    </button>
  )
}

// ---- La cuota: el bisel ---------------------------------------------------------

const ARC = 300 // degrees of the bezel; the gap sits at the bottom like a gauge

function CuotaDial({ pago, config, hoy, onPagar }: {
  pago: PagoInfo; config: PagoConfig; hoy: Date; onPagar?: () => void
}) {
  const g = pago.grupo
  const meLaPagan = !!g && !g.soyPagador
  const apagado = meLaPagan || pago.activo === false
  const lim = diaLimite(config)
  const n = diasDelMes(pago.periodo)
  const hoyD = hoy.getDate()
  const pagada = pago.estado === 'al_dia'
  const pagoD = pago.pagadoEl && pago.pagadoEl.slice(0, 7) === pago.periodo ? Number(pago.pagadoEl.slice(8)) : null
  const faltan = lim - hoyD

  let titular: string
  let sub: string
  if (pagada) { titular = 'Al día'; sub = meLaPagan ? `La pagó ${g!.pagador}` : pagoD ? `Pagaste el ${pagoD}` : 'Ya figura registrada' }
  else if (meLaPagan) { titular = 'La paga'; sub = g!.pagador }
  else if (pago.activo === false) { titular = 'Sin turnos'; sub = 'Nada que pagar este mes' }
  else if (pago.estado === 'vencida') { const d = diasVencida(hoy, lim); titular = 'Pendiente'; sub = `${d} día${d === 1 ? '' : 's'} de atraso` }
  else if (pago.estado === 'ultimo_dia') { titular = 'Vence hoy'; sub = 'Último día sin recargo' }
  else { titular = `${faltan} día${faltan === 1 ? '' : 's'}`; sub = `para pagar · vence el ${lim}` }

  // geometry
  const S = 232, C = S / 2, R = 98
  const ang = (d: number) => -ARC / 2 + ((d - 1) / Math.max(1, n - 1)) * ARC
  const pt = (deg: number, r: number) => {
    const a = (deg * Math.PI) / 180
    return [C + r * Math.sin(a), C - r * Math.cos(a)] as const
  }
  const arcPath = (d0: number, d1: number, r: number) => {
    const [x0, y0] = pt(ang(d0), r), [x1, y1] = pt(ang(d1), r)
    const large = ang(d1) - ang(d0) > 180 ? 1 : 0
    return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`
  }
  const winLen = (R + 10) * ((ang(lim) - ang(1)) * Math.PI) / 180
  const gold = (a: number) => `rgb(var(--gold-rgb) / ${a})`
  const fg = (a: number) => `rgb(var(--fg-rgb) / ${a})`
  const label = pagada
    ? `Cuota de ${mesDe(pago.periodo)} al día${pagoD ? `, pagada el ${pagoD}` : ''}.`
    : `Cuota de ${mesDe(pago.periodo)}: ${titular} ${sub}. Hoy es ${hoyD}; se paga del 1 al ${lim}.`

  return (
    <section className="mt-6 card px-4 pt-4 pb-5">
      <div className="flex items-center justify-between">
        <div className="kicker">Cuota de {mesDe(pago.periodo)}</div>
        {pago.monto != null && !meLaPagan && pago.activo !== false && (
          <span className="text-white/70 text-sm font-bold tabular-nums">{formatARS(pago.monto)}</span>
        )}
      </div>
      <div className="relative mx-auto mt-1" style={{ width: S, maxWidth: '100%' }}>
        <svg viewBox={`0 0 ${S} ${S}`} className="w-full block" role="img" aria-label={label}>
          {/* ticks: one per day; the payment window is taller and gold */}
          {Array.from({ length: n }, (_, i) => {
            const d = i + 1
            const win = d <= lim
            const [x0, y0] = pt(ang(d), win ? R - 13 : R - 7)
            const [x1, y1] = pt(ang(d), R)
            const stroke = apagado ? fg(0.14)
              : pagada && win ? gold(0.8)
                : win ? (d <= hoyD ? gold(0.95) : gold(0.42))
                  : d < hoyD ? fg(0.35) : fg(0.16)
            return <line key={d} className="bezel-tick" style={{ animationDelay: `${120 + i * 18}ms` }}
              x1={x0} y1={y0} x2={x1} y2={y1} stroke={stroke} strokeWidth={win ? 2 : 1.3} strokeLinecap="round" />
          })}
          {/* the window, as an outer arc that draws itself on */}
          <path d={arcPath(1, lim, R + 10)} fill="none" className="bezel-arc"
            style={{ ['--len' as string]: `${winLen}` }}
            stroke={apagado ? fg(0.14) : gold(pagada ? 0.9 : 0.6)} strokeWidth={2} strokeLinecap="round" />
          {/* day labels at the edges of the window */}
          {[1, lim, n].map((d) => {
            const [x, y] = pt(ang(d), R - 26)
            return <text key={d} x={x} y={y + 3} textAnchor="middle" fontSize="9.5" fontWeight="700"
              fill={d === lim && !apagado ? 'rgb(var(--gold-ink-rgb))' : fg(0.45)}>{d}</text>
          })}
          {/* paid marker */}
          {pagoD && !apagado && (() => { const [x, y] = pt(ang(pagoD), R + 10); return <circle cx={x} cy={y} r={4.5} fill={gold(1)} stroke="rgb(var(--bg-rgb))" strokeWidth={2} /> })()}
          {/* the hand: swings in to today */}
          {!apagado && (
            <g className="bezel-hand" style={{ rotate: `${ang(hoyD)}deg` }}>
              <line x1={C} y1={C - R + 6} x2={C} y2={C - R - 14} stroke={fg(0.95)} strokeWidth={2} strokeLinecap="round" />
              <circle cx={C} cy={C - R - 16} r={3.2} fill={fg(1)} />
            </g>
          )}
        </svg>
        {/* Christmas: the bezel gets tied with a bow at its gap, like a wreath */}
        {fiestas() && <BowSvg className="fx-dial-bow" />}
        {/* center readout */}
        <div className="absolute inset-0 grid place-items-center pointer-events-none">
          <div className="text-center -mt-1">
            {pagada && <BadgeCheck size={22} className="mx-auto mb-1 text-gold rise" style={{ ['--d' as string]: '700ms' }} />}
            <div className={`heading text-[1.6rem] leading-none ${pagada ? 'text-gold' : 'text-white'}`}>{titular}</div>
            <div className="text-white/55 text-[0.72rem] font-semibold mt-1.5 max-w-[8.25rem] mx-auto leading-snug">{sub}</div>
          </div>
        </div>
      </div>
      <div className="mt-1 flex items-center justify-center gap-4 text-[0.62rem] font-bold uppercase tracking-wide text-white/45">
        <span className="inline-flex items-center gap-1.5"><span className="h-[3px] w-3.5 rounded-full bg-gold" /> del 1 al {lim}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-[2px] rounded-full bg-white" /> hoy, {hoyD}</span>
      </div>
      {onPagar && (
        <button onClick={onPagar}
          className="press mt-4 w-full min-h-[48px] rounded-full border border-gold/45 text-gold font-black uppercase tracking-wide text-sm inline-flex items-center justify-center gap-2">
          <Banknote size={17} /> Cómo pagar
        </button>
      )}
    </section>
  )
}

// ---- Turnos ---------------------------------------------------------------------

function TurnosLista({ turnos, prox }: { turnos: Turnos; prox: ProximoTurno | null }) {
  const dias = porDia(turnos.fijos)
  const proxDia = prox && !prox.recupero ? DIAS[new Date(prox.fecha + 'T12:00:00').getDay()] : null
  return (
    <section className="mt-6">
      <div className="kicker flex items-center gap-1.5 mb-2.5 px-1"><CalendarClock size={13} className="text-gold" /> Tus turnos</div>
      <div className="card divide-y divide-white/[0.06] overflow-hidden">
        {[...dias.entries()].map(([d, l]) => {
          const esProx = d === proxDia
          return (
            <div key={d} className={`flex items-center gap-3 px-4 min-h-[52px] ${esProx ? 'bg-gold/[0.06]' : ''}`}>
              <span className={`h-8 w-8 shrink-0 grid place-items-center rounded-full text-[0.7rem] font-black
                ${esProx ? 'bg-gold-fill text-ink' : 'bg-white/[0.06] text-white/70'}`}>{inicialDia(d)}</span>
              <span className="flex-1 text-white text-sm font-bold first-letter:uppercase">{nombreDia(d)}</span>
              {esProx && <span className="text-[0.58rem] font-black uppercase tracking-micro text-gold">Próximo</span>}
              <span className="text-white/85 text-sm font-bold tabular-nums">{l.map((t) => t.hora).join(' · ')}</span>
            </div>
          )
        })}
        {turnos.recuperos.map((r) => (
          <div key={r.fecha + r.hora} className="flex items-center gap-3 px-4 min-h-[52px]">
            <span className="h-8 w-8 shrink-0 grid place-items-center rounded-full border border-gold/40 text-gold"><Clock3 size={14} /></span>
            <span className="flex-1 text-white/85 text-sm">
              Recuperás el {new Date(r.fecha + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric' })}
            </span>
            <span className="text-white/85 text-sm font-bold tabular-nums">{r.hora}</span>
          </div>
        ))}
      </div>
      {prox?.salteados.map((s) => (
        <p key={s.fecha} className="mt-2 px-1 text-[0.72rem] text-white/55">
          El {nombreDia(DIAS[new Date(s.fecha + 'T12:00:00').getDay()])} {Number(s.fecha.slice(8))} es feriado ({s.feriado}): ese día no hay turno.
        </p>
      ))}
      <p className="mt-2 px-1 text-[0.7rem] text-white/40">¿Querés cambiar o sumar un día? Hablalo con tu coach y te anota en el Panel.</p>
    </section>
  )
}

// ---- Calendario -----------------------------------------------------------------

function Calendario({ turnos, config, conCuota }: { turnos: Turnos | null; config: PagoConfig; conCuota: boolean }) {
  const [hecho, setHecho] = useState<Record<string, boolean>>({})
  const lim = diaLimite(config)
  const llevar = async (k: string, ics: string, nombre: string) => {
    const ok = await abrirEnCalendario(ics, nombre)
    if (ok) setHecho((h) => ({ ...h, [k]: true }))
  }
  const hayTurnos = !!turnos?.fijos.length
  if (!hayTurnos && !conCuota) return null
  return (
    <section className="mt-6">
      <div className="kicker flex items-center gap-1.5 mb-2.5 px-1"><CalendarPlus size={13} className="text-gold" /> Que te avise el teléfono</div>
      <div className="card divide-y divide-white/[0.06] overflow-hidden">
        {hayTurnos && (
          <Fila hecho={hecho.turnos} onClick={() => llevar('turnos', icsTurnos(turnos!.fijos), 'force-turnos.ics')}
            titulo="Mis turnos en el calendario" sub="Aviso una hora antes. Los feriados no suenan." />
        )}
        {conCuota && (
          <Fila hecho={hecho.cuota} onClick={() => llevar('cuota', icsCuota(config), 'force-cuota.ics')}
            titulo="Recordatorio de la cuota" sub={`El ${Math.max(1, lim - 2)} de cada mes a las 10, con el alias a mano.`} />
        )}
      </div>
    </section>
  )
}

function Fila({ titulo, sub, onClick, hecho }: { titulo: string; sub: string; onClick: () => void; hecho?: boolean }) {
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 px-4 py-3 min-h-[60px] text-left active:bg-white/[0.04] transition-colors">
      <span className={`h-9 w-9 shrink-0 grid place-items-center rounded-full transition-colors
        ${hecho ? 'bg-gold-fill text-ink' : 'bg-gold/[0.1] text-gold border border-gold/25'}`}>
        {hecho ? <Check size={17} className="copied-pop" /> : <CalendarPlus size={16} />}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-white text-sm font-bold">{titulo}</span>
        <span className="block text-white/50 text-xs mt-0.5">{hecho ? 'Listo. Si no lo ves, elegí Calendario al compartir.' : sub}</span>
      </span>
      <ChevronRight size={17} className="text-white/35 shrink-0" />
    </button>
  )
}

// ---- Precios (plegado: no es lo primero que se busca) -------------------------

function Precios({ pago }: { pago: PagoInfo }) {
  const [open, setOpen] = useState(false)
  const mes = mesDe(pago.periodo)
  return (
    <section className="mt-6 card overflow-hidden">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 px-4 min-h-[52px] text-left">
        <span className="kicker">Valores de {mes}</span>
        <ChevronDown size={18} className="text-white/50 transition-transform duration-300" style={{ rotate: open ? '180deg' : '0deg' }} />
      </button>
      <div className="disclose" data-open={open ? '1' : '0'}>
        <div>
          <div className="px-4 pb-3 divide-y divide-white/[0.06]">
            {pago.precios!.map((p) => {
              const mio = p.dias === pago.dias
              return (
                <div key={p.dias} className="flex items-center justify-between py-2.5">
                  <span className={`text-sm ${mio ? 'text-white font-bold' : 'text-white/65'}`}>
                    {p.dias} {p.dias === 1 ? 'vez' : 'veces'} por semana
                    {mio && <span className="ml-2 text-[0.58rem] font-black uppercase tracking-wide text-gold border border-gold/40 rounded-full px-1.5 py-[1px] align-middle">Tu plan</span>}
                  </span>
                  <span className={`tabular-nums text-sm ${mio ? 'text-gold font-black' : 'text-white/65 font-semibold'}`}>{formatARS(p.monto)}</span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </section>
  )
}

// ---- Muestra (solo demo) --------------------------------------------------------

function DemoSwitch() {
  const [s, setS] = useState(getDemoCuenta)
  const set = (n: Partial<typeof s>) => { setDemoCuenta(n); setS(getDemoCuenta()) }
  const estados: Array<[PagoEstado, string]> = [['al_dia', 'Al día'], ['por_vencer', 'Por vencer'], ['ultimo_dia', 'Día 10'], ['vencida', 'Vencida']]
  const roles: Array<[DemoRol, string]> = [['sola', 'Paga lo suyo'], ['pagadora', 'Paga al grupo'], ['me_pagan', 'Se la pagan']]
  const pill = (on: boolean) => `shrink-0 rounded-full px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-wide border transition-colors ${
    on ? 'bg-gold text-ink border-gold' : 'bg-white/5 text-white/50 border-white/10'}`
  return (
    <div className="mt-6 space-y-1.5 opacity-80">
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <span className="text-white/30 text-[0.58rem] uppercase tracking-micro font-bold shrink-0">Muestra</span>
        {estados.map(([v, l]) => <button key={v} onClick={() => set({ estado: v })} className={pill(s.estado === v)}>{l}</button>)}
      </div>
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <span className="text-white/30 text-[0.58rem] uppercase tracking-micro font-bold shrink-0">Quién paga</span>
        {roles.map(([v, l]) => <button key={v} onClick={() => set({ rol: v })} className={pill(s.rol === v)}>{l}</button>)}
      </div>
    </div>
  )
}

/** Way into the Reglamento interno: a public page of its own (src/reglamento), same address as
 *  the QR at the gym. That page saves the edition read when the member closes the lock. */
function ReglamentoFila() {
  const aceptado = reglamentoAceptado()
  return (
    <a href={REGLAMENTO_URL}
      onClick={() => { try { sessionStorage.setItem('force.volverA', 'cuenta') } catch { /* no storage: back lands on Inicio */ } }}
      className="press tap mt-6 w-full card flex items-center gap-3 px-4 py-3.5 text-left">
      <span className="grid place-items-center h-10 w-10 shrink-0 rounded-[0.8rem] bg-gold/10 text-gold"><ScrollText size={18} /></span>
      <span className="flex-1 min-w-0">
        <span className="block text-white font-bold text-[0.92rem]">Reglamento interno</span>
        <span className="block text-white/55 text-[0.75rem] mt-0.5">Horarios, cuota, feriados y orden</span>
      </span>
      {aceptado
        ? <span className="shrink-0 inline-flex items-center gap-1 text-white/60 text-[0.72rem] font-semibold"><Check size={14} className="text-gold" /> Aceptado</span>
        : <span className="shrink-0 rounded-full bg-gold-fill text-ink px-2 py-[3px] text-[0.62rem] font-black">{EDICION}</span>}
      <ChevronRight size={17} className="text-gold/70 shrink-0" />
    </a>
  )
}

/** Entry to the holiday sign-up, only while there is one. */
function FeriadoFila({ onOpen }: { onOpen: () => void }) {
  const { estado, ahora, fase } = useFeriado({ tick: 30_000 })
  const ev = estado?.evento
  if (!ev || !fase || fase === 'cerrada') return null
  const mio = estado?.mio
  const sub = mio ? `Vas a las ${horaCorta(mio.hora)} · ${mio.antes ? 'cambió el horario' : `lugar ${mio.lugar} de ${ev.cupo}`}`
    : fase === 'antes' ? `La inscripción abre ${cuandoAbre(ev.apertura!, ahora)}`
      : fase === 'abierta' ? `Abierta · ${libresTotal(ev, ahora)} lugares libres`
        : fase === 'completo' ? 'Cupos completos'
          : fase === 'cerramos' ? 'Ese día no abrimos' : 'Inscripción pronto'
  return (
    <button onClick={onOpen} className="press tap mt-5 w-full card flex items-center gap-3 px-4 py-3.5 text-left border-gold/30">
      <span className="grid place-items-center h-10 w-10 shrink-0 rounded-[0.8rem] bg-gold/10 text-gold"><CalendarClock size={18} /></span>
      <span className="flex-1 min-w-0">
        <span className="block text-white font-bold text-[0.92rem] truncate">Turnos de feriado · {tituloDe(ev)}</span>
        <span className="block text-white/55 text-[0.75rem] mt-0.5 truncate">{sub}</span>
      </span>
      <ChevronRight size={17} className="text-gold/70 shrink-0" />
    </button>
  )
}
