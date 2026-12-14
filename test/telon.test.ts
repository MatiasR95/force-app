import { describe, expect, it } from 'vitest'
import { marcarVistos, newsId, pendientes, telonItems, tituloPartes } from '../src/lib/telon'
import { resumenCuota } from '../src/lib/cuotaResumen'
import { DEMO_CONFIG, demoPago } from '../src/lib/pagos'

const N = [
  { tipo: 'cerrado', titulo: 'El 25 cerramos', mensaje: 'Volvemos el 26.' },
  { tipo: 'horario', titulo: '24 y 31, de 7 a 13', mensaje: '' },
  { tipo: 'raro', titulo: 'Discos nuevos', mensaje: 'x' },
  { tipo: 'info', titulo: '   ', mensaje: 'sin título: no va' },
]
const dic = (d: number) => new Date(2026, 11, d, 10)

describe('telonItems', () => {
  it('maps news kinds, unknown tipo → info, skips untitled', () => {
    const it = telonItems(N, null)
    expect(it.map((x) => x.kind)).toEqual(['cerrado', 'horario', 'info'])
    expect(it[0].nota).toBeTruthy()
    expect(it[2].nota).toBeUndefined()
  })

  it('puts an owed cuota first, ember, with amount and days', () => {
    const c = resumenCuota(demoPago('vencida', 'sola', dic(14)), DEMO_CONFIG, dic(14))
    const it = telonItems(N, c, '2026-12')
    expect(it[0].kind).toBe('cuota')
    expect(it[0].id).toBe('cuota:2026-12')
    expect(it[0].cuota?.dias).toBeGreaterThan(0)
    expect(it[0].nota).toBeUndefined()
  })

  it('a cuota with time left, paid, or paid by someone else never drops the telón', () => {
    for (const [estado, rol] of [['por_vencer', 'sola'], ['al_dia', 'sola'], ['vencida', 'me_pagan']] as const) {
      const c = resumenCuota(demoPago(estado, rol, dic(estado === 'por_vencer' ? 4 : 14)), DEMO_CONFIG, dic(estado === 'por_vencer' ? 4 : 14))
      expect(telonItems([], c).some((x) => x.kind === 'cuota')).toBe(false)
    }
  })

  it('last day without surcharge counts too', () => {
    const c = resumenCuota(demoPago('ultimo_dia', 'sola', dic(10)), DEMO_CONFIG, dic(10))
    expect(telonItems([], c)[0]?.titulo).toBe('Hoy vence tu cuota')
  })
})

describe('pendientes / marcarVistos', () => {
  const c = resumenCuota(demoPago('vencida', 'sola', dic(14)), DEMO_CONFIG, dic(14))
  const items = telonItems(N, c, '2026-12')

  it('news drop once; the cuota once per day', () => {
    let seen: Record<string, string> = {}
    expect(pendientes(items, seen, '2026-12-14')).toHaveLength(4)
    seen = marcarVistos(seen, items.map((i) => i.id), items.map((i) => i.id), '2026-12-14')
    expect(pendientes(items, seen, '2026-12-14')).toHaveLength(0)
    expect(pendientes(items, seen, '2026-12-15').map((i) => i.kind)).toEqual(['cuota'])
  })

  it('never on your birthday for the cuota', () => {
    expect(pendientes(items, {}, '2026-12-14', true).some((i) => i.kind === 'cuota')).toBe(false)
  })

  it('prunes ids that are no longer live', () => {
    const s = marcarVistos({ viejo: '2026-01-01', [items[1].id]: '2026-12-01' }, [], items.map((i) => i.id), '2026-12-14')
    expect(s).toEqual({ [items[1].id]: '2026-12-01' })
  })

  it('an edited notice gets a new id (drops again)', () => {
    expect(newsId(N[0])).not.toBe(newsId({ ...N[0], mensaje: 'Volvemos el 27.' }))
  })
})

it('tituloPartes marks the numbers', () => {
  expect(tituloPartes('24 y 31, de 7 a 13').filter((p) => p.num).map((p) => p.w)).toEqual(['24', '31,', '7', '13'])
})
