import { describe, it, expect } from 'vitest'
import codeGs from '../apps-script/Code.gs?raw'

// pagoDe_ is the rule that tells a member "al día" or "pendiente". It runs on the gym
// account, so it is pulled out of the real Code.gs and evaluated here.
const src = codeGs.replace(/\r\n/g, '\n')
const grab = (name: string) => {
  const i = src.indexOf(`function ${name}(`)
  if (i < 0) throw new Error(`${name} not found in Code.gs`)
  const j = src.indexOf('\n}\n', i)
  return src.slice(i, j + 2)
}
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const pagoDe = new Function(`
  var DIA_LIMITE_DEF = 10
  function pagosConfig_() { return { alias: 'x' } }
  ${grab('normPago_')}
  ${grab('primerNombre_')}
  ${grab('montoDe_')}
  ${grab('estadoCuota_')}
  ${grab('pagoDe_')}
  return pagoDe_
`)() as (padron: unknown, panel: unknown, id: string, turnos: unknown) => {
  estado: string; monto: number | null; pagadoEl?: string
  grupo: { soyPagador: boolean; cuotasRegistradas: number; cuotasTotales: number } | null
}

// The Luzzi group as it is in `Clientes`: Beatriz (26) pays for Cintia (41) and Micaela (116).
function padron(pagaron: Record<string, { fecha: string; medio: string; monto: number }>) {
  return {
    tabDelMes: true, periodo: '2026-12', actualizadoAl: '2026-12-08', listaPrecios: [],
    precios: { '3': 53000, '4': 55000 },
    socios: {
      26: { nombre: 'Beatriz Mazza', dias: 3, pagaPor: '', montoPactado: 0 },
      41: { nombre: 'Cintia Luzzi', dias: 3, pagaPor: '26', montoPactado: 0 },
      116: { nombre: 'Micaela Luzzi', dias: 3, pagaPor: '26', montoPactado: 0 },
      19: { nombre: 'Ana Luz Ruguera', dias: 4, pagaPor: '', montoPactado: 0 },
    },
    grupos: { 26: ['26', '41', '116'], 19: ['19'] },
    pagaron, pagaronAnterior: {},
  }
}
const fila = (monto: number) => ({ fecha: '2026-12-05', medio: 'Efectivo', monto })

describe('pagoDe_ — family groups are paid one row per person', () => {
  it('Dec 2026: only Beatriz paid her own row → nobody else is "al día"', () => {
    const p = padron({ 'beatriz mazza': fila(53000) })
    const bea = pagoDe(p, null, '26', null)
    expect(bea.estado).not.toBe('al_dia')
    expect(bea.monto).toBe(106000) // the two cuotas still missing, not the whole 159.000
    expect(bea.grupo).toMatchObject({ soyPagador: true, cuotasRegistradas: 1, cuotasTotales: 3 })
    expect(pagoDe(p, null, '41', null).estado).not.toBe('al_dia')
    expect(pagoDe(p, null, '116', null).estado).not.toBe('al_dia')
  })

  it('all three rows → the whole group is al día and the payer sees the total', () => {
    const p = padron({ 'beatriz mazza': fila(53000), 'cintia luzzi': fila(53000), 'micaela luzzi': fila(53000) })
    const bea = pagoDe(p, null, '26', null)
    expect(bea.estado).toBe('al_dia')
    expect(bea.monto).toBe(159000)
    expect(pagoDe(p, null, '116', null).estado).toBe('al_dia')
  })

  it('a dependant with her own row is al día even if the rest is missing', () => {
    const p = padron({ 'cintia luzzi': fila(53000) })
    expect(pagoDe(p, null, '41', null).estado).toBe('al_dia')
    expect(pagoDe(p, null, '26', null).estado).not.toBe('al_dia')
  })

  it('ONE row carrying the whole group\'s money covers everyone (Suárez, Sep 2026)', () => {
    const p = padron({ 'cintia luzzi': fila(159000) })
    expect(pagoDe(p, null, '26', null).estado).toBe('al_dia')
    expect(pagoDe(p, null, '116', null).estado).toBe('al_dia')
    expect(pagoDe(p, null, '26', null).grupo?.cuotasRegistradas).toBe(3)
  })

  it('a single member: own row = al día; a misspelled row does not match', () => {
    expect(pagoDe(padron({ 'ana luz ruguera': fila(55000) }), null, '19', null).estado).toBe('al_dia')
    expect(pagoDe(padron({ 'anita rugera': fila(55000) }), null, '19', null).estado).not.toBe('al_dia')
  })
})

// Both real, December 2026: the cuota was paid, the row was typed wrong, and the app was
// telling the member they owed it.
const filasDePago = new Function(`
  ${src.match(/var MESES_ES = \[[\s\S]*?\]/)![0]}
  ${grab('normPago_')}
  ${grab('monthIndex_')}
  ${grab('editDistance_')}
  ${grab('mesDePago_')}
  ${grab('casarHuerfanas_')}
  ${grab('esTipeo_')}
  return { mesDePago_, casarHuerfanas_ }
`)() as { mesDePago_: (v: unknown, i: number) => string; casarHuerfanas_: (t: Record<string, unknown>, s: unknown) => void }

describe('payment rows typed by hand', () => {
  const casar = (filas: string[], padron: string[]) => {
    const t: Record<string, unknown> = Object.fromEntries(filas.map((f) => [f, { f }]))
    filasDePago.casarHuerfanas_(t, Object.fromEntries(padron.map((nombre, i) => [i, { nombre }])))
    return (n: string) => !!t[n]
  }
  it('the month survives a typo and an empty cell', () => {
    expect(filasDePago.mesDePago_('Dciembre', 11)).toBe('diciembre')
    expect(filasDePago.mesDePago_('', 10)).toBe('noviembre')
    expect(filasDePago.mesDePago_('Setiembre', 8)).toBe('septiembre')
    expect(filasDePago.mesDePago_('Enero', 11)).toBe('enero') // paid ahead: its own month
    expect(filasDePago.mesDePago_('a cuenta', 11)).toBe('a cuenta')
  })
  it('a one-letter typo is credited to the only member it can be', () => {
    expect(casar(['marta quintero'], ['Marta Quinteros', 'Marta Salas'])('marta quinteros')).toBe(true)
    expect(casar(['emilce prado'], ['Emilse Prado'])('emilse prado')).toBe(true)
  })
  it('never guesses between people', () => {
    expect(casar(['juan perez'], ['Juana Perez'])('juana perez')).toBe(false)
    expect(casar(['marcelo lopez'], ['Marcela Lopez'])('marcela lopez')).toBe(false)
    expect(casar(['laura gonzales'], ['Laura Gonzalez', 'Laura Gonzalet'])('laura gonzalez')).toBe(false)
    // the row belongs to someone in the padrón: a near-namesake gets nothing
    expect(casar(['emilce prado'], ['Emilce Prado', 'Emilse Prado'])('emilse prado')).toBe(false)
  })
})
