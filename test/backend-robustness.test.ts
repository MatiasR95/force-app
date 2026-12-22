// @ts-nocheck — uses node built-ins (zlib, crypto) to stand in for Apps Script
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { gzipSync, gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import codeGs from '../apps-script/Code.gs?raw'
import panelGs from '../apps-script/Panel.gs?raw'

// The failures found in the Dec 2026 audit, each run against the real .gs code.
/* eslint-disable @typescript-eslint/no-explicit-any */

const all = (codeGs + '\n' + panelGs).replace(/\r\n/g, '\n')

function world() {
  const cache = new Map<string, string>()
  const log: string[] = []
  const cell = { value: '10X3 25kg', note: '' }
  const seg: any[][] = [['timestamp']]
  const digest: any[][] = [['Fecha']]
  const blob = (b: any) => ({ getBytes: () => b, getDataAsString: () => Buffer.from(b).toString('utf8') })
  const env: Record<string, any> = {
    CacheService: { getScriptCache: () => ({
      get: (k: string) => cache.get(k) ?? null,
      put: (k: string, v: string) => { if (Buffer.byteLength(v) > 100_000) throw new Error('Argument too large: value'); cache.set(k, v) },
      putAll: (m: Record<string, string>) => Object.entries(m).forEach(([k, v]) => cache.set(k, v)),
      remove: (k: string) => cache.delete(k),
    }) },
    Utilities: {
      newBlob: blob,
      gzip: (b: any) => blob(gzipSync(b.getBytes())),
      ungzip: (b: any) => blob(gunzipSync(b.getBytes())),
      base64Encode: (b: any) => Buffer.from(b).toString('base64'),
      base64Decode: (s: string) => Buffer.from(s, 'base64'),
      base64EncodeWebSafe: (b: any) => Buffer.from(b).toString('base64url'),
      computeDigest: (_: any, s: string) => createHash('md5').update(s).digest(),
      DigestAlgorithm: { MD5: 'md5' },
    },
    LockService: { getScriptLock: () => ({
      tryLock: () => { log.push('lock'); return true }, waitLock: () => log.push('lock'), releaseLock: () => log.push('unlock'),
    }) },
    SpreadsheetApp: { flush: () => log.push('flush') },
    DriveApp: { getFolderById: () => ({}) },
    console: { error: () => {}, log: () => {} },
  }
  const sheetOf = (rows: any[][]) => ({
    getLastRow: () => rows.length,
    insertRowsAfter: (at: number, n: number) => { log.push('insert'); rows.splice(at, 0, ...Array.from({ length: n }, () => [])) },
    getRange: (r: number) => ({ setValues: (vs: any[][]) => { log.push('write'); vs.forEach((v, i) => { rows[r - 1 + i] = v }) } }),
  })
  const names = Object.keys(env)
  const api = new Function(...names, 'stub', `${all}
    clientFor_ = function (t) { return { token: t, nombre: 'Ana', folderId: 'f', clientId: '1' } }
    currentRoutineFile_ = function () { return { getId: function () { return 'archivo-nuevo' } } }
    allTabRows_ = function () { return { sizes: [50], injected: [0], sheets: [{ getRange: function () { return stub.range } }] } }
    seguimientoSheet_ = function () { return { getSheets: function () { return [stub.seg] } } }
    coachNotesSheet_ = function () { return stub.digest }
    padronPagos_ = function () { return stub.padron() }
    panelDatos_ = function () { return stub.panel() }
    pagosConfig_ = function () { return { alias: 'ALIAS.SECRETO', whatsapp: '5491100000000' } }
    return { cachePut_: cachePut_, cacheGet_: cacheGet_, planId_: planId_, updateCells_: updateCells_,
      annotateCells_: annotateCells_, logInput_: logInput_, cuentaDe_: cuentaDe_ }
  `)(...names.map((n) => env[n]), {
    range: {
      getValue: () => cell.value, setValue: (v: string) => { cell.value = v }, setBackground: () => {},
      getNote: () => cell.note, setNote: (v: string) => { cell.note = v },
    },
    seg: sheetOf(seg), digest: sheetOf(digest),
    padron: () => state.padron(), panel: () => state.panel(),
  })
  const state = {
    padron: (): any => ({ tabDelMes: false, socios: { 1: { nombre: 'Ana', dias: 3, pagaPor: '' } }, grupos: {} }),
    panel: (): any => ({ estados: { 1: { estado: 'baja', queda: '' } }, aliasIdx: {}, renombres: {}, turnos: {}, recuperos: {} }),
  }
  return { api, cache, log, cell, seg, digest, state }
}

let w: ReturnType<typeof world>
beforeEach(() => { w = world() })

describe('shared cache', () => {
  it('keeps an answer bigger than the 100 KB limit (the records board)', () => {
    const board = Array.from({ length: 1000 }, (_, i) => ({ id: 'r' + i, client: 'Íñigo Núñez ' + (i % 90), gender: 'M', lift: 'sentadilla', kg: 100 + (i % 80), reps: 3, ts: '2026-12-01T21:00:00.000Z', wc: '' }))
    expect(JSON.stringify(board).length).toBeGreaterThan(100_000)
    w.api.cachePut_('records', board, 120)
    expect(w.cache.get('records')!.length).toBeLessThan(100_000)
    expect(w.api.cacheGet_('records')).toEqual(board)
  })
  it('small values stay plain, and a broken entry reads as a miss', () => {
    w.api.cachePut_('x', { a: 1 }, 10)
    expect(w.cache.get('x')).toBe('{"a":1}')
    w.cache.set('y', 'gz:not-gzip')
    expect(w.api.cacheGet_('y')).toBeNull()
  })
})

describe('an edit made offline on the previous plan', () => {
  const edit = { row: 4, col: 5, value: '10X3 30kg', prev: '10X3 25kg' }
  it('never lands on the new sheet, even when the old text matches', () => {
    expect(w.api.updateCells_('t', [{ ...edit, plan: 'rutina-vie' }]).written).toBe(0)
    expect(w.cell.value).toBe('10X3 25kg')
    expect(w.seg.at(-1)![7]).toContain('rutina anterior')
    expect(w.api.annotateCells_('t', [{ row: 4, col: 1, plan: 'rutina-vie', entry: { week: 1, did: '10 × 3' } }]).written).toBe(0)
    expect(w.cell.note).toBe('')
  })
  it('lands when it belongs to this plan, and from an older app with no plan id', () => {
    const plan = w.api.planId_({ getId: () => 'archivo-nuevo' })
    expect(plan).toHaveLength(10)
    expect(w.api.updateCells_('t', [{ ...edit, plan }]).written).toBe(1)
    w.cell.value = '10X3 25kg'
    expect(w.api.updateCells_('t', [edit]).written).toBe(1)
  })
})

describe('member text', () => {
  it('is written as text, never as a formula — in both sheets', () => {
    w.api.logInput_('t', [{ id: 'a', kind: 'note', ts: '2026-12-22', payload: { note: '=IMPORTXML("http://x")', exName: '+Press', dayId: 'd1', date: '2026-12-22' } }])
    expect(w.seg.at(-1)![7]).toBe('\'=IMPORTXML("http://x")')
    expect(w.digest[1][4]).toBe('\'=IMPORTXML("http://x")')
    expect(w.digest[1][3]).toBe("'+Press")
  })
  it('the coach digest inserts and writes inside one lock', () => {
    w.api.logInput_('t', [{ id: 'b', kind: 'note', payload: { note: 'molestó el hombro', dayId: 'd1' } }])
    const l = w.log.slice(w.log.indexOf('lock'))
    expect(l).toEqual(['lock', 'insert', 'write', 'flush', 'unlock'])
  })
})

describe('getCuenta', () => {
  it('a member de baja still gets the FORCE WhatsApp, and never the alias', () => {
    const r = w.api.cuentaDe_({ token: 't', nombre: 'Ana', clientId: '1' })
    expect(r).toMatchObject({ contacto: { whatsapp: '5491100000000' }, pago: { sinDatos: true }, socio: { estado: 'baja' } })
    expect(JSON.stringify(r)).not.toContain('ALIAS')
    expect(w.cache.has('cuenta:t')).toBe(true)
  })
  it('a sheet that could not be read is flagged and not cached', () => {
    w.state.panel = () => { throw new Error('Service timed out') }
    expect(w.api.cuentaDe_({ token: 't', nombre: 'Ana', clientId: '1' }).parcial).toBe(true)
    expect(w.cache.has('cuenta:t')).toBe(false)
  })
})

describe('on the phone', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear(); vi.resetModules()
    vi.stubEnv('VITE_FORCE_API', 'https://api.test/exec')
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) } })
  })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })
  const answer = (body: unknown) => vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => body }))

  it('a partial answer keeps the last good cuenta', async () => {
    const { fetchCuenta } = await import('../src/lib/api')
    const turnos = { fijos: [{ dia: 'lunes', hora: '19:45' }], recuperos: [] }
    answer({ pago: { sinDatos: true }, turnos, contacto: { whatsapp: '549111' } })
    expect(await fetchCuenta('t')).toMatchObject({ turnos, whatsapp: '549111' })
    answer({ pago: { sinDatos: true }, turnos: null, parcial: true })
    expect((await fetchCuenta('t'))?.turnos).toEqual(turnos)
    expect(JSON.parse(store.get('force.cache.cuenta')!).turnos).toEqual(turnos)
  })
  it('every queued edit carries the plan it was made on', async () => {
    const s = await import('../src/lib/store')
    s.setPlanKey('abc123')
    s.queueCellWrites([{ row: 1, col: 2, value: '8' }])
    s.queueCellNote({ row: 1, col: 1, prev: 'Remo', entry: { week: 2 } })
    expect(s.getOutbox().map((i) => (i.payload as any).plan)).toEqual(['abc123', 'abc123'])
  })
})
