import { describe, it, expect, beforeEach } from 'vitest'
import codeGs from '../apps-script/Code.gs?raw'
import tokensGs from '../apps-script/Tokens.gs?raw'
import panelGs from '../apps-script/Panel.gs?raw'

// Runs the three real .gs files together, as Apps Script does, against a small fake of
// the Google services. What's under test: nobody ends up with two links, nobody gets
// somebody else's, and no token leaks in the list.
/* eslint-disable @typescript-eslint/no-explicit-any */

type Cell = string | number | Date
const SECRET = 'secreto-de-prueba-123'

function world() {
  const tabs: Record<string, Cell[][]> = {
    clientes: [
      ['token', 'nombre', 'folderId', 'link', 'qr', 'genero', 'clientId'],
      ['tokAna', 'Ana Ruiz', 'fAna', 'l', 'q', 'F', 'C1'],
      ['tokBru', 'Bru Sosa', 'fBru', 'l', 'q', '', ''],
    ],
    compartir: [['NOMBRE', 'QR', 'LINK DE ACCESO', 'COMPARTIR']],
    novedades: [['desde', 'hasta', 'titulo', 'mensaje', 'tipo'], ['2026-12-01', '2026-12-30', 'Discos nuevos', '', 'info']],
  }
  const folders = [{ id: 'fAna', name: 'Ana Ruiz' }, { id: 'fBru', name: 'Bru Sosa' }, { id: 'fCar', name: 'Caro V' }]
  const cache = new Map<string, string>()
  const props: Record<string, string> = { PANEL_APP_SECRET: SECRET }
  // a leading apostrophe forces text, as in Sheets; a bare "=" would be a formula
  const put = (v: Cell) => {
    if (typeof v === 'string' && v.startsWith('=')) throw new Error('formula written: ' + v)
    return typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v
  }
  const sheet = (name: string) => ({
    getDataRange: () => ({ getValues: () => tabs[name].map((r) => [...r]) }),
    getLastRow: () => tabs[name].length,
    setRowHeight: () => {},
    getRange: (r: number, c: number) => {
      const row = () => (tabs[name][r - 1] ??= [])
      const range: any = {
        setValues: (vs: Cell[][]) => { vs.forEach((line, i) => line.forEach((v, j) => { (tabs[name][r - 1 + i] ??= [])[c - 1 + j] = put(v) })); return range },
        setValue: (v: Cell) => { row()[c - 1] = put(v); return range },
        setFormula: () => range, setRichTextValue: () => range, setFontSize: () => range,
        setFontWeight: () => range, setVerticalAlignment: () => range,
      }
      return range
    },
  })
  const iter = (xs: any[]) => { let i = 0; return { hasNext: () => i < xs.length, next: () => xs[i++] } }
  const folder = (f: { id: string; name: string }) => ({
    getId: () => f.id, getName: () => f.name, getUrl: () => 'https://drive/' + f.id, getFilesByType: () => iter([]),
  })
  const rich: any = { setText: () => rich, setLinkUrl: () => rich, build: () => ({}) }
  const env: Record<string, any> = {
    SpreadsheetApp: { openById: () => ({ getSheetByName: (n: string) => (tabs[n] ? sheet(n) : null) }), flush: () => {}, newRichTextValue: () => rich },
    DriveApp: {
      getFolderById: (id: string) => {
        const f = folders.find((x) => x.id === id)
        if (f) return folder(f)
        return {
          getFolders: () => iter(folders.map(folder)),
          createFolder: (name: string) => { const n = { id: 'new' + folders.length, name }; folders.push(n); return folder(n) },
        }
      },
    },
    CacheService: { getScriptCache: () => ({ get: (k: string) => cache.get(k) ?? null, put: (k: string, v: string) => cache.set(k, v), remove: (k: string) => cache.delete(k), removeAll: (ks: string[]) => ks.forEach((k) => cache.delete(k)) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props[k] ?? null, setProperty: (k: string, v: string) => { props[k] = v }, getProperties: () => ({ ...props }) }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    Utilities: { getUuid: () => crypto.randomUUID(), formatDate: (d: Date) => d.toISOString().slice(0, 10) },
    Session: { getScriptTimeZone: () => 'UTC' },
    MimeType: { GOOGLE_SHEETS: 'sheet' },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s: string) => ({ setMimeType: () => {}, body: s }) },
    Logger: { log: () => {} },
  }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const doPost = new Function(...Object.keys(env), `${codeGs}\n${tokensGs}\n${panelGs}\nreturn doPost`)(...Object.values(env))
  const call = (accion: string, extra: object = {}, secreto = SECRET) =>
    JSON.parse(doPost({ postData: { contents: JSON.stringify({ action: 'panel', secreto, accion, ...extra }) } }).body)
  return { tabs, folders, cache, props, call }
}

let w: ReturnType<typeof world>
beforeEach(() => { w = world() })

describe('Panel gateway — who gets in', () => {
  it('rejects a wrong, empty or unset secret', () => {
    expect(w.call('accesos', {}, 'otra-cosa-cualquiera').codigo).toBe('secreto')
    expect(w.call('accesos', {}, '').codigo).toBe('secreto')
    delete w.props.PANEL_APP_SECRET
    expect(w.call('accesos', {}, '').codigo).toBe('secreto')
  })
  it('only runs listed actions', () => {
    expect(w.call('constructor').codigo).toBe('accion')
    expect(w.call('borrarTodo').codigo).toBe('accion')
  })
})

describe('Panel gateway — access links', () => {
  it('lists members and folders with no link, and never a token', () => {
    w.props['visto:fAna'] = '2026-12-14'
    const r = w.call('accesos')
    expect(r.accesos.map((a: any) => a.nombre)).toEqual(['Ana Ruiz', 'Bru Sosa'])
    expect(r.accesos[0]).toMatchObject({ clientId: 'C1', genero: 'F', visto: '2026-12-14' })
    expect(r.carpetas).toEqual([{ folderId: 'fCar', nombre: 'Caro V' }])
    expect(JSON.stringify(r)).not.toMatch(/tokAna|tokBru|secreto/)
  })
  it('creates a link for an existing folder with gender and ClientID already filled', () => {
    const r = w.call('crear', { folder_id: 'fCar', client_id: 'C3', nombre: 'Carla Vega', genero: 'Mujer' })
    expect(r).toMatchObject({ ok: true, ya: false, nombre: 'Caro V' })
    const row = w.tabs.clientes[3]
    expect(row.slice(1, 3)).toEqual(['Caro V', 'fCar'])
    expect(row.slice(5)).toEqual(['F', 'C3'])
    expect(r.link).toBe('https://matiasr95.github.io/force-app/?t=' + row[0])
    expect(r.mensaje).toContain(r.link)
    expect(w.tabs.compartir).toHaveLength(2)
  })
  it('a second tap gives the same link, not a second one', () => {
    const body = { folder_id: 'fCar', client_id: 'C3', nombre: 'Carla Vega', genero: 'Mujer' }
    const a = w.call('crear', body), b = w.call('crear', body)
    expect(b).toMatchObject({ ya: true, link: a.link })
    expect(w.tabs.clientes).toHaveLength(4)
  })
  it('creates the folder when there is none, and reuses one with the same name', () => {
    expect(w.call('crear', { nueva: true, client_id: 'C9', nombre: 'Tomás Gil', genero: 'Hombre' }).ya).toBe(false)
    expect(w.folders.at(-1)!.name).toBe('Tomás Gil')
    const n = w.folders.length
    w.call('crear', { nueva: true, client_id: 'C3', nombre: 'CARO V', genero: 'Mujer' })
    expect(w.folders).toHaveLength(n)
    expect(w.tabs.clientes.at(-1)![2]).toBe('fCar')
  })
  it("never hands over somebody else's folder", () => {
    expect(w.call('crear', { folder_id: 'fAna', client_id: 'C7', nombre: 'Otra' }).codigo).toBe('otra-persona')
    expect(w.call('crear', { folder_id: 'fCar', client_id: 'C1', nombre: 'Ana' }).codigo).toBe('otra-carpeta')
    expect(w.call('crear', { folder_id: 'not-in-clientes', client_id: 'C7' }).codigo).toBe('sin-carpeta')
    expect(w.tabs.clientes).toHaveLength(3)
  })
  it('a name that looks like a formula is stored as text', () => {
    w.folders[2].name = '=IMPORTXML("x")'
    expect(w.call('crear', { folder_id: 'fCar', client_id: 'C3' }).ok).toBe(true)
    expect(w.tabs.clientes[3][1]).toBe('=IMPORTXML("x")')
  })
  it('ties a link to the padrón once; changing it needs the admin flag', () => {
    expect(w.call('vincular', { folder_id: 'fBru', client_id: 'C1' }).codigo).toBe('otra-carpeta')
    expect(w.call('vincular', { folder_id: 'fBru', client_id: 'C2', genero: 'Hombre' })).toMatchObject({ clientId: 'C2', genero: 'M' })
    expect(w.call('vincular', { folder_id: 'fBru', client_id: 'C5' }).codigo).toBe('ya-vinculado')
    expect(w.call('vincular', { folder_id: 'fBru', client_id: 'C5', genero: 'Mujer', pisar: true })).toMatchObject({ clientId: 'C5', genero: 'F' })
  })
  it('renewing kills the old link at once, caches included', () => {
    for (const k of ['client:', 'routine:', 'cuenta:', 'feriado:id:']) w.cache.set(k + 'tokAna', '{}')
    const r = w.call('renovar', { folder_id: 'fAna' })
    expect(r.link).not.toContain('tokAna')
    expect(w.tabs.clientes[1][0]).not.toBe('tokAna')
    expect(w.tabs.clientes[1].slice(5)).toEqual(['F', 'C1'])
    expect([...w.cache.keys()].filter((k) => k.endsWith('tokAna'))).toEqual([])
  })
})

describe('Panel gateway — news', () => {
  const n = { titulo: 'Cerramos el 25', mensaje: 'Felices fiestas', tipo: 'cerrado', desde: '2026-12-20', hasta: '2026-12-25' }
  it('publishes once and drops the cached news', () => {
    w.cache.set('news', '[]')
    expect(w.call('novedad', n).ya).toBe(false)
    expect(w.call('novedad', n).ya).toBe(true)
    expect(w.tabs.novedades.at(-1)).toEqual(['2026-12-20', '2026-12-25', n.titulo, n.mensaje, 'cerrado'])
    expect(w.cache.has('news')).toBe(false)
  })
  it('validates dates, type and length', () => {
    for (const bad of [{ hasta: '2026-12-01' }, { desde: '' }, { tipo: 'x' }, { titulo: '' }, { mensaje: 'a'.repeat(281) }]) {
      expect(w.call('novedad', { ...n, ...bad }).codigo).toBe('pedido')
    }
  })
  it('ending one closes both dates and keeps the row; a stale row is refused', () => {
    const [it0] = w.call('novedades').novedades
    expect(w.call('novedadTerminar', { fila: it0.fila, huella: 'vieja' }).codigo).toBe('cambio')
    expect(w.call('novedadTerminar', { fila: it0.fila, huella: it0.huella }).ok).toBe(true)
    const [desde, hasta] = w.tabs.novedades[1] as string[]
    expect(desde <= hasta).toBe(true)
    expect(hasta < new Date().toISOString().slice(0, 10)).toBe(true)
    expect(w.tabs.novedades).toHaveLength(2)
  })
})
