/**
 * Gateway for the coaches' Panel (malu-brand/6-clientes/force/panel).
 *
 * The Panel's Worker asks this script for everything that touches the member app's own
 * config: access links, and the gym news. It comes through here, and not straight from
 * the Worker to the sheet, for two reasons:
 *   - only the gym account can see `Clientes/` in Drive (the Worker is a service account
 *     that only knows spreadsheets), so only this script can tell "new folder, no link";
 *   - the `clientes` tab holds the key to every member's routine. The Panel never reads
 *     it: it gets a list WITHOUT tokens, and one link at a time, when a coach asks.
 *
 * One entry point: POST { action:'panel', secreto, accion, ... }. `secreto` is the Script
 * Property PANEL_APP_SECRET, the same value as the Worker's APP_SECRET (already used by
 * the holiday sign-up in Code.gs). Who the coach is, their role and the log live in the
 * Worker. Runbook: SETUP.md, "Sección App del Panel".
 */

var PANEL_ACCIONES = {
  accesos: panelAccesos_,
  link: panelLink_,
  crear: panelCrear_,
  vincular: panelVincular_,
  renovar: panelRenovar_,
  novedades: panelNovedades_,
  novedad: panelNovedad_,
  novedadTerminar: panelNovedadTerminar_,
}

var NOVEDAD_TIPOS = ['cerrado', 'horario', 'info']

/** Errors the coach can act on. Anything else goes to the generic message in errMsg_. */
function panelFalla_(codigo, mensaje) {
  var e = new Error(mensaje)
  e.panel = codigo
  return e
}

function panel_(body) {
  var secreto = PropertiesService.getScriptProperties().getProperty('PANEL_APP_SECRET') || ''
  if (secreto.length < 16 || String(body.secreto || '') !== secreto) {
    return { error: 'No autorizado.', codigo: 'secreto' }
  }
  if (!PANEL_ACCIONES.hasOwnProperty(body.accion)) return { error: 'Acción desconocida.', codigo: 'accion' }
  try {
    var r = PANEL_ACCIONES[body.accion](body)
    r.ok = true
    return r
  } catch (e) {
    if (e && e.panel) return { error: e.message, codigo: e.panel }
    throw e // doPost logs it and answers with the generic message
  }
}

// ---- reading the config ----------------------------------------------------

function clientesSheet_() {
  return SpreadsheetApp.openById(CONFIG_SHEET_ID).getSheetByName('clientes')
}

/** `clientes` rows as objects. `fila` is the 1-based sheet row. Never leaves this script. */
function clientesFilas_(sh) {
  var v = sh.getDataRange().getValues()
  var out = []
  for (var i = 1; i < v.length; i++) {
    var token = String(v[i][0] || '').trim(), folderId = String(v[i][2] || '').trim()
    if (!token || !folderId) continue
    out.push({
      fila: i + 1, token: token, nombre: String(v[i][1] || ''), folderId: folderId,
      genero: normGender_(v[i][5]), clientId: String(v[i][6] || '').trim(),
    })
  }
  return out
}

/** Member folders in Clientes/: [{ id, nombre }]. Cached 5 min (the scan takes seconds). */
function carpetasClientes_(fresh) {
  var cache = CacheService.getScriptCache()
  var hit = fresh ? null : cache.get('panel:carpetas')
  if (hit) return JSON.parse(hit)
  var it = DriveApp.getFolderById(CLIENTES_FOLDER_ID).getFolders()
  var out = []
  while (it.hasNext()) {
    var f = it.next()
    out.push({ id: f.getId(), nombre: f.getName() })
  }
  try { cache.put('panel:carpetas', JSON.stringify(out), 300) } catch (e) { /* best-effort */ }
  return out
}

function buscar_(lista, campo, valor) {
  for (var i = 0; i < lista.length; i++) if (lista[i][campo] === valor) return lista[i]
  return null
}

function exigirFila_(filas, folderId) {
  var f = buscar_(filas, 'folderId', String(folderId || '').trim())
  if (!f) throw panelFalla_('sin-acceso', 'Esa persona todavía no tiene link. Actualizá la lista.')
  return f
}

/** A value that must stay text: a name or title starting with "=" is not a formula. */
function textoCelda_(v) {
  var s = String(v == null ? '' : v)
  return /^[=+\-@']/.test(s) ? "'" + s : s
}

function hoyAr_() {
  return Utilities.formatDate(new Date(), 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd')
}

function conCandado_(fn) {
  var lock = LockService.getScriptLock()
  try { lock.waitLock(15000) } catch (e) { throw panelFalla_('ocupado', 'La app está ocupada. Probá de nuevo en unos segundos.') }
  try {
    var r = fn()
    SpreadsheetApp.flush() // everything written before the next one reads
    return r
  } finally { lock.releaseLock() }
}

// ---- "last opened" ---------------------------------------------------------
// One Script Property per member folder (`visto:<folderId>` = yyyy-MM-dd), written at
// most once every 6 h. It answers the question a coach has after sending a link: did
// they ever open it? Never keyed by token, and it can never break getRoutine.

function anotarVisto_(folderId) {
  try {
    var cache = CacheService.getScriptCache()
    var key = 'visto:' + folderId
    if (cache.get(key)) return
    var p = PropertiesService.getScriptProperties()
    var hoy = hoyAr_()
    p.setProperty(key, hoy)
    if (!p.getProperty('visto_desde')) p.setProperty('visto_desde', hoy)
    cache.put(key, '1', 21600)
  } catch (e) { console.error('visto: ' + e) }
}

// ---- access links ----------------------------------------------------------

/** Everyone, without a single token: who has a link, which folders don't, who opened it. */
function panelAccesos_(body) {
  var filas = clientesFilas_(clientesSheet_())
  var carpetas = carpetasClientes_(!!body.fresco)
  var props = PropertiesService.getScriptProperties().getProperties()
  var vivas = {}
  for (var i = 0; i < carpetas.length; i++) vivas[carpetas[i].id] = carpetas[i].nombre

  var conLink = {}
  var accesos = filas.map(function (f) {
    conLink[f.folderId] = true
    return {
      folderId: f.folderId, nombre: vivas[f.folderId] || f.nombre, clientId: f.clientId, genero: f.genero,
      carpeta: vivas.hasOwnProperty(f.folderId),
      visto: props['visto:' + f.folderId] || '', alta: props['alta:' + f.folderId] || '',
    }
  })
  return {
    accesos: accesos,
    carpetas: carpetas.filter(function (c) { return !conLink[c.id] })
      .map(function (c) { return { folderId: c.id, nombre: c.nombre } }),
    vistoDesde: props.visto_desde || '',
  }
}

/** One member's link, ready to share, and which routine they'd see right now. */
function panelLink_(body) {
  return paraCompartir_(exigirFila_(clientesFilas_(clientesSheet_()), body.folder_id))
}

function paraCompartir_(f) {
  var link = APP_URL + '?t=' + encodeURIComponent(f.token)
  var out = { folderId: f.folderId, nombre: f.nombre, link: link, mensaje: mensajeAcceso_(f.nombre, link), rutina: null, carpetaUrl: '' }
  // the link is what matters: a Drive hiccup must not hide it
  try {
    var folder = DriveApp.getFolderById(f.folderId)
    out.carpetaUrl = folder.getUrl()
    var file = currentRoutineFile_(folder)
    if (file) out.rutina = { titulo: file.getName(), url: file.getUrl(), tocada: Utilities.formatDate(file.getLastUpdated(), 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd') }
  } catch (e) { out.sinDrive = true }
  return out
}

/**
 * Create a member's access. Idempotent: a second tap, a retry after a timeout or two
 * coaches at once all end in the same single link (`ya: true`).
 *   body: { folder_id | nueva:true, client_id, nombre, genero }
 * `nombre`, `genero` and `client_id` come from the Panel's padrón, resolved by the Worker.
 */
function panelCrear_(body) {
  var clientId = String(body.client_id || '').trim()
  var genero = normGender_(body.genero)
  var pedida = String(body.folder_id || '').trim()
  var carpetas = carpetasClientes_(true) // slow: before taking the lock

  var r = conCandado_(function () {
    var sh = clientesSheet_()
    var filas = clientesFilas_(sh)

    var mia = clientId ? buscar_(filas, 'clientId', clientId) : null
    if (mia) {
      if (pedida && pedida !== mia.folderId) throw panelFalla_('otra-carpeta', 'Esa persona ya tiene link, con la carpeta «' + mia.nombre + '».')
      return { fila: mia, ya: true }
    }

    var carpeta
    if (pedida) {
      carpeta = buscar_(carpetas, 'id', pedida)
      if (!carpeta) throw panelFalla_('sin-carpeta', 'Esa carpeta ya no está en Clientes. Actualizá la lista.')
    } else {
      if (!body.nueva || !clientId) throw panelFalla_('pedido', 'Elegí la carpeta de la persona.')
      var nombre = String(body.nombre || '').replace(/\s+/g, ' ').trim()
      if (!nombre) throw panelFalla_('pedido', 'Falta el nombre para la carpeta.')
      var igual = carpetas.filter(function (c) { return normNombre_(c.nombre) === normNombre_(nombre) })[0]
      // a folder with that very name exists: use it, never create a twin
      if (igual) carpeta = igual
      else {
        var f = DriveApp.getFolderById(CLIENTES_FOLDER_ID).createFolder(nombre)
        carpeta = { id: f.getId(), nombre: nombre }
      }
    }

    var previa = buscar_(filas, 'folderId', carpeta.id)
    if (previa) {
      if (clientId && previa.clientId && previa.clientId !== clientId) {
        throw panelFalla_('otra-persona', 'La carpeta «' + carpeta.nombre + '» ya es el acceso de otra persona.')
      }
      completarFila_(sh, previa, clientId, genero)
      return { fila: previa, ya: true }
    }

    var token = newToken_()
    var link = APP_URL + '?t=' + encodeURIComponent(token)
    var fila = sh.getLastRow() + 1
    sh.getRange(fila, 1, 1, 7).setValues([[token, textoCelda_(carpeta.nombre), carpeta.id, link, qrUrl_(link), genero, clientId]])
    PropertiesService.getScriptProperties().setProperty('alta:' + carpeta.id, hoyAr_())
    return { fila: { fila: fila, token: token, nombre: carpeta.nombre, folderId: carpeta.id, genero: genero, clientId: clientId }, ya: false }
  })

  CacheService.getScriptCache().remove('panel:carpetas')
  if (!r.ya) compartirFila_(r.fila, '')
  var out = paraCompartir_(r.fila)
  out.ya = r.ya
  return out
}

/** Fill the two staff columns, only where they are empty. */
function completarFila_(sh, f, clientId, genero) {
  if (clientId && !f.clientId) { sh.getRange(f.fila, 7).setValue(clientId); f.clientId = clientId }
  if (genero && !f.genero) { sh.getRange(f.fila, 6).setValue(genero); f.genero = genero }
  // clientFor_ keeps the member 5 min: without this the cuota would take that long to show
  olvidarToken_(f.token)
}

/**
 * Tie an existing link to a person of the padrón: it's what makes their cuota and turnos
 * show up in the app. Changing an existing tie needs `pisar` (the Worker: admin only),
 * because a wrong one shows somebody else's cuota.
 */
function panelVincular_(body) {
  var clientId = String(body.client_id || '').trim()
  if (!clientId) throw panelFalla_('pedido', 'Elegí a la persona del padrón.')
  return conCandado_(function () {
    var sh = clientesSheet_()
    var filas = clientesFilas_(sh)
    var f = exigirFila_(filas, body.folder_id)
    var otra = buscar_(filas, 'clientId', clientId)
    if (otra && otra.folderId !== f.folderId) throw panelFalla_('otra-carpeta', 'Esa persona ya está vinculada a «' + otra.nombre + '».')
    if (f.clientId && f.clientId !== clientId) {
      if (!body.pisar) throw panelFalla_('ya-vinculado', 'Ese link ya está vinculado a otra persona. Lo cambia un admin.')
      f.clientId = ''
      f.genero = ''
    }
    completarFila_(sh, f, clientId, normGender_(body.genero))
    return { folderId: f.folderId, nombre: f.nombre, clientId: f.clientId, genero: f.genero }
  })
}

/** New token, old link dead at once. For a lost phone or a link that got around. */
function panelRenovar_(body) {
  var r = conCandado_(function () {
    var sh = clientesSheet_()
    var f = exigirFila_(clientesFilas_(sh), body.folder_id)
    var viejo = f.token
    f.token = newToken_()
    var link = APP_URL + '?t=' + encodeURIComponent(f.token)
    sh.getRange(f.fila, 1).setValue(f.token)
    sh.getRange(f.fila, 4, 1, 2).setValues([[link, qrUrl_(link)]])
    return { f: f, viejo: viejo }
  })
  olvidarToken_(r.viejo)
  compartirFila_(r.f, APP_URL + '?t=' + encodeURIComponent(r.viejo))
  return paraCompartir_(r.f)
}

/** Every cache keyed by a token. getRoutine serves from its own without re-checking. */
function olvidarToken_(token) {
  CacheService.getScriptCache().removeAll(['client:' + token, 'routine:' + token, 'cuenta:' + token, 'feriado:id:' + token])
}

/** Keep the staff `compartir` tab in step (one row, not a rebuild). Best-effort. */
function compartirFila_(f, linkViejo) {
  try {
    var sh = SpreadsheetApp.openById(CONFIG_SHEET_ID).getSheetByName('compartir')
    if (!sh) return
    var link = APP_URL + '?t=' + encodeURIComponent(f.token)
    var fila = sh.getLastRow() + 1
    if (linkViejo) {
      var v = sh.getDataRange().getValues()
      for (var i = 1; i < v.length; i++) if (String(v[i][2]) === linkViejo) fila = i + 1
    }
    sh.getRange(fila, 1).setValue(textoCelda_(f.nombre)).setFontSize(12).setFontWeight('bold')
    sh.getRange(fila, 2).setFormula('=IMAGE("' + qrUrl_(link) + '")')
    sh.getRange(fila, 3).setValue(link)
    sh.getRange(fila, 4).setRichTextValue(SpreadsheetApp.newRichTextValue()
      .setText('Enviar por WhatsApp').setLinkUrl(waShareUrl_(f.nombre, link)).build())
    sh.setRowHeight(fila, 110)
    sh.getRange(fila, 1, 1, 4).setVerticalAlignment('middle')
  } catch (e) { console.error('compartir: ' + e) }
}

// ---- gym news --------------------------------------------------------------
// Same `novedades` tab getNews_ serves. Rows are never deleted: ending one closes its
// dates, so the tab stays the history of what members were told.

function novedadesFilas_(sh) {
  var v = sh.getDataRange().getValues()
  var out = []
  for (var i = 1; i < v.length; i++) {
    var titulo = String(v[i][2] || '').trim()
    if (!titulo) continue
    var n = {
      fila: i + 1, desde: fmtDateCell_(v[i][0]), hasta: fmtDateCell_(v[i][1]), titulo: titulo,
      mensaje: String(v[i][3] || '').trim(), tipo: String(v[i][4] || 'info').trim().toLowerCase(),
    }
    n.huella = [n.desde, n.hasta, n.titulo, n.mensaje, n.tipo].join('|')
    out.push(n)
  }
  return out
}

function panelNovedades_() {
  return { novedades: novedadesFilas_(newsSheet_()).slice(-40), hoy: hoyAr_() }
}

/** The row the coach was looking at, or a clear "it changed": rows move under your feet. */
function exigirNovedad_(filas, body) {
  var n = buscar_(filas, 'fila', Number(body.fila))
  if (!n || n.huella !== String(body.huella || '')) throw panelFalla_('cambio', 'Esa novedad cambió mientras la mirabas. Actualizá la lista.')
  return n
}

function novedadDe_(body) {
  var fecha = /^\d{4}-\d{2}-\d{2}$/
  var n = {
    desde: String(body.desde || '').trim(), hasta: String(body.hasta || '').trim(),
    titulo: String(body.titulo || '').replace(/\s+/g, ' ').trim(), mensaje: String(body.mensaje || '').trim(),
    tipo: String(body.tipo || 'info'),
  }
  if (!n.titulo || n.titulo.length > 60) throw panelFalla_('pedido', 'El título va de 1 a 60 letras.')
  if (n.mensaje.length > 280) throw panelFalla_('pedido', 'El mensaje es demasiado largo: máximo 280 letras.')
  if (NOVEDAD_TIPOS.indexOf(n.tipo) < 0) throw panelFalla_('pedido', 'Tipo de novedad desconocido.')
  if (!fecha.test(n.desde) || !fecha.test(n.hasta)) throw panelFalla_('pedido', 'Faltan las fechas.')
  if (n.hasta < n.desde) throw panelFalla_('pedido', 'La fecha de cierre es anterior a la de inicio.')
  return n
}

// Dates go in as text ("'2026-12-24"): a Date cell shifts a day when the sheet and the
// script are in different time zones. fmtDateCell_ reads both.
function filaNovedad_(n) {
  return [["'" + n.desde, "'" + n.hasta, textoCelda_(n.titulo), textoCelda_(n.mensaje), n.tipo]]
}

function panelNovedad_(body) {
  var n = novedadDe_(body)
  return conCandado_(function () {
    var sh = newsSheet_()
    var filas = novedadesFilas_(sh)
    var huella = [n.desde, n.hasta, n.titulo, n.mensaje, n.tipo].join('|')
    if (buscar_(filas, 'huella', huella)) return { ya: true } // retry after a timeout
    var fila = body.fila ? exigirNovedad_(filas, body).fila : sh.getLastRow() + 1
    sh.getRange(fila, 1, 1, 5).setValues(filaNovedad_(n))
    CacheService.getScriptCache().remove('news')
    return { ya: false, fila: fila }
  })
}

function panelNovedadTerminar_(body) {
  return conCandado_(function () {
    var sh = newsSheet_()
    var n = exigirNovedad_(novedadesFilas_(sh), body)
    var ayer = Utilities.formatDate(new Date(Date.now() - 86400000), 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd')
    // both dates: getNews_ reads `hasta` before `desde` as a typo and would show it a week
    var desde = n.desde && n.desde < ayer ? n.desde : ayer
    sh.getRange(n.fila, 1, 1, 2).setValues([["'" + desde, "'" + ayer]])
    CacheService.getScriptCache().remove('news')
    return { titulo: n.titulo }
  })
}

/** Run from the editor after installing: checks the wiring without printing any link. */
function probarPanelApp() {
  var s = PropertiesService.getScriptProperties().getProperty('PANEL_APP_SECRET') || ''
  if (s.length < 16) { Logger.log('Falta PANEL_APP_SECRET (16 letras o más) en las Script Properties.'); return }
  var r = panel_({ secreto: s, accion: 'accesos', fresco: true })
  var n = panel_({ secreto: s, accion: 'novedades' })
  if (r.error || n.error) { Logger.log('Error: ' + (r.error || n.error)); return }
  Logger.log('Todo listo. Con link: ' + r.accesos.length + ' · carpetas sin link: ' + r.carpetas.length + ' · novedades: ' + n.novedades.length)
}
