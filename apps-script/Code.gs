/**
 * FORCE — Routine App backend (Google Apps Script).
 *
 * Deploy this on the GYM Google account (forcebyaurus@gmail.com), which owns the
 * `Clientes/` folder. No API keys needed — Apps Script runs as the account.
 *
 * Deploy → New deployment → Web app:
 *   - Execute as: Me (the gym account)
 *   - Who has access: Anyone
 * Copy the /exec URL into the app's VITE_FORCE_API env var.
 *
 * Endpoints (GET ?action=...):
 *   getRoutine&token=...   → { title, values }     (current sheet as 2D array)
 *   getHistory&token=...   → [ { id, title } ]      (past cycles in Historial/)
 *   getMyLog&token=...     → { genero, rows }       (own check-ins/sessions, new-phone restore)
 *   getFeriado&token=...   → { ahora, dias: [{ evento, mio }] }  (holiday turno sign-up, see FERIADO below)
 *   getCuenta&token=...    → { pago, turnos, socio } (cuota + turnos from the Panel sheets)
 *   getPago&token=...      → pago only (older app builds)
 * POST (JSON body):
 *   { action:'logInput', token, items:[...] }       → appends to Seguimiento
 *
 * Config: a spreadsheet (CONFIG_SHEET_ID) with a "clientes" tab:
 *   token | nombre | folderId | link | qr | genero
 * Tokens are opaque per-client strings (also encoded in the magic link / QR).
 * `genero` (M/F) is set by staff and is the ONLY gender the records board trusts —
 * the client payload's self-declared gender is a fallback for rows not yet filled.
 */

// ---- CONFIG (fill these once on the gym account) --------------------------
var CONFIG_SHEET_ID = '1DFbuY-IHuyt61zK6RstqtBWvou28IlXFtRI2bsLqKQQ'
var CLIENTES_FOLDER_ID = '1-V8PAlzz4nmlPXB8IGiI1fM6ksX8D7aF' // optional; for name-based fallback
// The gym-news `novedades` tab lives in the CONFIG sheet by default. To instead
// manage it in another file (e.g. the staff "FORCE - Horarios" sheet), put that
// file's ID here AND share the file with the gym account so this script can read
// it. Leave '' to keep it in CONFIG_SHEET_ID.
var NOVEDADES_SHEET_ID = ''

// Where the coach-facing `Seguimiento` digest tab lives — ONE consolidated,
// human-readable log of every member comment/observation (client · fecha ·
// día · ejercicio · observación), so coaches don't have to open each client's
// per-client log and scroll past machine rows. Put the "FORCE - Horarios" file's
// ID here AND give the gym account EDIT access to that file. Leave '' to fall
// back to NOVEDADES_SHEET_ID, then to CONFIG_SHEET_ID.
var COACH_NOTES_SHEET_ID = '1xcsMv97SA8PMwFAkDgc1G6aO_J6a6-eDybCSjt0E0pM'

// La planilla de cuotas (`Pagos FORCE 2026`). Es de la cuenta PERSONAL de Matías y
// está compartida con la cuenta del gym como **Lector**: este backend solo la lee y
// no puede escribirla ni por error. Ver docs/PLAN-PAGOS.md.
var PAGOS_SHEET_ID = '1h_aGDJv6uEHFn7lnkD5GzzJnnkclnyTbQIfZm-DqdSY'
// The file has the YEAR in its name ("Pagos FORCE 2026"). On January 1st the month tab
// lives in next year's file: load its id in `pagos_config` as `planilla_pagos_2027`
// (any year) and nothing here has to change. `planilla_pagos` alone overrides this
// constant for every year. Both stay server-side: they never reach a phone.

// "FORCE Panel — Datos": the coaches' Panel (malu-brand/6-clientes/force/panel). The
// app READS three tabs: `Turnos_Plantilla` (who trains when, by ClientID — the ONLY
// source of schedules since 2026-11-04), `Socios_Estado` (bajas / pausas, and the
// "duplicada: queda X" redirects) and `Socios_Alias` (renames). Owned by Matías'
// personal account: share it with the gym account as VIEWER, never editor (its
// `Panel_Usuarios` tab decides who is admin). `planilla_panel` in `pagos_config`
// overrides this id. If it can't be read, turnos just don't show and cuota falls back
// to the payments sheet alone.
var PANEL_SHEET_ID = '1IxIJVGUs05n3PUI5O7guaeXI5poUsGiilyRVCteAnt0'

// ---- routing --------------------------------------------------------------
function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || ''
  try {
    if (action === 'getRoutine') return json(getRoutine_(e.parameter.token))
    if (action === 'getHistory') return json(getHistory_(e.parameter.token))
    if (action === 'getRecords') return json(getRecords_(e.parameter.token))
    if (action === 'getStreaks') return json(getStreaks_(e.parameter.token))
    if (action === 'getBirthdays') return json(getBirthdays_(e.parameter.token))
    if (action === 'getNews') return json(getNews_(e.parameter.token))
    if (action === 'getPago') return json(getPago_(e.parameter.token))
    if (action === 'getCuenta') return json(getCuenta_(e.parameter.token))
    if (action === 'getMyLog') return json(getMyLog_(e.parameter.token))
    if (action === 'getFeriado') return json(getFeriado_(e.parameter.token))
    if (action === 'ping') return json({ ok: true })
    return json({ error: 'unknown action: ' + action }, 400)
  } catch (err) {
    return json({ error: errMsg_(err) }, 500)
  }
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents)
    if (body.action === 'logInput') return json(logInput_(body.token, body.items))
    if (body.action === 'postRecord') return json(postRecord_(body.token, body.entry))
    if (body.action === 'postStreak') return json(postStreak_(body.token, body.entry))
    if (body.action === 'postBirthday') return json(postBirthday_(body.token, body.mmdd))
    if (body.action === 'updateCells') return json(updateCells_(body.token, body.cells))
    if (body.action === 'annotateCells') return json(annotateCells_(body.token, body.notes))
    if (body.action === 'inscribirFeriado') return json(inscribirFeriado_(body.token, body))
    if (body.action === 'bajaFeriado') return json(bajaFeriado_(body.token, body))
    if (body.action === 'panel') return json(panel_(body)) // the coaches' Panel: see Panel.gs
    return json({ error: 'unknown action' }, 400)
  } catch (err) {
    return json({ error: errMsg_(err) }, 500)
  }
}

// Errors we throw on purpose (bad/missing token) are meaningful to the member and
// safe to show. Anything else (Drive/Sheets internals) is logged server-side and
// replaced with a generic message so internals never reach the client.
var SAFE_ERRORS = ['missing token', 'token no reconocido']
function errMsg_(err) {
  var s = String((err && err.message) || err)
  for (var i = 0; i < SAFE_ERRORS.length; i++) {
    if (s.indexOf(SAFE_ERRORS[i]) >= 0) return s
  }
  try { console.error(s + ((err && err.stack) ? '\n' + err.stack : '')) } catch (e) { /* no-op */ }
  return 'No pudimos procesar el pedido. Probá de nuevo en unos minutos.'
}

function json(obj, code) {
  var out = ContentService.createTextOutput(JSON.stringify(obj))
  out.setMimeType(ContentService.MimeType.JSON)
  return out // Apps Script web apps can't set status codes; errors carry an `error` field
}

// ---- client resolution ----------------------------------------------------
// Positive lookups are cached 5 min so the config sheet isn't re-scanned on every
// call (every endpoint goes through here). Misses are NOT cached — a member added
// a minute ago must be able to open their fresh link right away.
function clientFor_(token) {
  if (!token) throw new Error('missing token')
  var cache = CacheService.getScriptCache()
  var key = 'client:' + token
  var hit = cache.get(key)
  if (hit) return JSON.parse(hit)
  var sh = SpreadsheetApp.openById(CONFIG_SHEET_ID).getSheetByName('clientes')
  var rows = sh.getDataRange().getValues()
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === String(token).trim()) {
      var c = {
        token: token, nombre: rows[i][1], folderId: rows[i][2],
        genero: normGender_(rows[i][5]),
        clientId: String(rows[i][6] || '').trim(), // join con `Clients` de la planilla de pagos
      }
      try { cache.put(key, JSON.stringify(c), 300) } catch (e) { /* cache is best-effort */ }
      return c
    }
  }
  throw new Error('token no reconocido')
}

/** Normalize a staff-entered gender cell to 'M' / 'F' ('' if empty/unknown). */
function normGender_(v) {
  var s = String(v || '').trim().toUpperCase()
  if (s === 'M' || s === 'HOMBRE' || s === 'MASCULINO') return 'M'
  if (s === 'F' || s === 'MUJER' || s === 'FEMENINO') return 'F'
  return ''
}

// ---- shared cache that survives big answers -------------------------------
// CacheService refuses values over 100 KB, and the refusal used to be swallowed: the
// records board outgrew it (~120 KB, Dec 2026) and every phone re-read the sheet every
// time. Anything large is gzipped first (repetitive JSON shrinks ~6×).
var CACHE_PLAIN_MAX = 60000
function cachePut_(key, value, seconds) {
  try {
    var s = JSON.stringify(value)
    if (s.length > CACHE_PLAIN_MAX) {
      s = 'gz:' + Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(s)).getBytes())
    }
    CacheService.getScriptCache().put(key, s, seconds)
  } catch (e) { /* cache is best-effort */ }
}
function cacheGet_(key) {
  try {
    var s = CacheService.getScriptCache().get(key)
    if (!s) return null
    if (s.indexOf('gz:') === 0) {
      s = Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(s.slice(3)), 'application/x-gzip')).getDataAsString()
    }
    return JSON.parse(s)
  } catch (e) { return null }
}

/** A short id for a routine file. It travels with the plan and comes back with every
 *  edit, so an edit made offline on last month's plan never lands on the new one.
 *  A hash, not the file id: the phone has no use for the real one. */
function planId_(file) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, file.getId())).slice(0, 10)
}

// ---- getRoutine: find the current (loose) sheet in the client folder ------
function getRoutine_(token) {
  // Cached 90 s per member. Reading a routine costs 2–6 s (Drive scan + every tab);
  // at peak hour dozens of phones re-fetch within the same minute and would saturate
  // the 30-simultaneous-executions quota of the gym account. A cache hit is ~100 ms.
  var key = 'routine:' + token
  var hit = cacheGet_(key)
  if (hit) return hit
  var c = clientFor_(token)
  anotarVisto_(c.folderId) // "did they ever open it?" in the Panel (Panel.gs)
  var folder = DriveApp.getFolderById(c.folderId)
  var file = currentRoutineFile_(folder)
  // include the client's canonical name so the app can greet them and attribute
  // their records to the real name (not the "Vos" fallback).
  var out
  if (!file) out = { title: 'Sin rutina', values: [], nombre: c.nombre }
  else {
    var r = allTabRows_(file.getId(), true)
    // `notes` = only the FORCE "lo que hizo" notes the app itself wrote (see
    // annotateCells_), as [row, col, text] in the same stitched coordinates as
    // `values` — so the member sees what they really did on any phone.
    out = { title: file.getName(), values: r.values, nombre: c.nombre, notes: r.notes, planId: planId_(file) }
  }
  cachePut_(key, out, 90)
  return out
}

/**
 * Concatenate EVERY tab of the routine spreadsheet into one 2D array. Many plans
 * (especially powerlifting) put one training day per tab, so reading only the
 * first tab would show just Día 1.
 *
 * A day tab may carry its "DÍA N" marker in a cell (column A) OR only in its TAB
 * NAME ("Día 1", "Lunes", "Push") with no in-cell marker — and the first tab is
 * often a summary with no exercises at all. To make every shape render, for any
 * tab that has real exercise rows but NO in-cell "DÍA N" marker we PREPEND a
 * synthetic "DÍA N" row (N from the tab name, else a running counter). Tabs with
 * no exercises (a summary) are left untouched so their meta still flows through.
 *
 * Returns per-tab row counts (`sizes`, INCLUDING any synthetic row) so writeback
 * can map an absolute stitched row back to its tab, and `injected[i]` = how many
 * synthetic rows tab i got, so the local row can be shifted back to the real cell.
 */
function allTabRows_(fileId, withNotes) {
  var sheets = SpreadsheetApp.openById(fileId).getSheets()
  var values = [], sizes = [], injected = [], notes = []
  var counter = 0
  for (var i = 0; i < sheets.length; i++) {
    var range = sheets[i].getLastRow() ? sheets[i].getDataRange() : null
    var v = range ? range.getValues() : []
    var tabNotes = withNotes && range ? range.getNotes() : null
    var inj = 0
    if (v.length && !hasInCellDayMarker_(v) && hasExerciseRow_(v)) {
      counter++
      var n = tabDayNumber_(sheets[i].getName(), counter)
      v = [['DÍA ' + n, '', '', '', '']].concat(v)
      inj = 1
    } else if (hasInCellDayMarker_(v)) {
      counter++ // keep the running counter aligned with day tabs
    }
    injected.push(inj)
    if (tabNotes) {
      for (var nr = 0; nr < tabNotes.length; nr++) {
        for (var nc = 0; nc < tabNotes[nr].length; nc++) {
          var nt = tabNotes[nr][nc]
          if (nt && nt.indexOf(FORCE_NOTE_HEAD) >= 0) notes.push([values.length + inj + nr, nc, nt])
        }
      }
    }
    sizes.push(v.length)
    for (var j = 0; j < v.length; j++) values.push(v[j])
  }
  return { values: values, sizes: sizes, sheets: sheets, injected: injected, notes: notes }
}

/** True if any row carries an in-cell day marker in column A: "DÍA 1"/"DAY 1" or a
 *  weekday name ("SÁBADOS"/"LUNES"…) some coaches use instead. */
function hasInCellDayMarker_(rows) {
  var re = /^\s*(?:d[ií]a|day)\s*\d+|^\s*(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bados?|domingos?)\b/i
  for (var i = 0; i < rows.length; i++) {
    // marker is usually in col A but some coaches indent it into col B/C
    for (var col = 0; col < 3; col++) {
      if (re.test(String((rows[i] && rows[i][col]) || ''))) return true
    }
  }
  return false
}

/** True if the tab has at least one exercise-like row (col B filled, not the header). */
function hasExerciseRow_(rows) {
  for (var i = 0; i < rows.length; i++) {
    var b = String(rows[i][1] || '').trim()
    if (b && b.toLowerCase() !== 'ejercicio') return true
  }
  return false
}

/** Day number for a tab: a number in the tab name ("Día 4", "Day 4", "D4", "4"), else fallback. */
function tabDayNumber_(name, fallback) {
  var m = String(name || '').toLowerCase().match(/d[ií]a\s*(\d+)|day\s*(\d+)|\bd(\d+)\b|(\d+)/)
  if (m) return parseInt(m[1] || m[2] || m[3] || m[4], 10)
  return fallback
}

/**
 * The "current" routine = the single spreadsheet directly inside the client
 * folder (NOT inside Historial/). If several exist, the most recently modified.
 *
 * CRITICAL: the per-client "Seguimiento — …" log sheet lives in this same folder
 * and is re-written every time the member trains, so by modified-date it would
 * outrank the routine and get served as the plan (member then sees the raw log:
 * rows like "set | d1-1 | …"). Skip it — and the gym-wide records/rachas sheets
 * if they ever land here — so only an actual routine can be chosen.
 */
function currentRoutineFile_(folder) {
  var files = folder.getFilesByType(MimeType.GOOGLE_SHEETS)
  var best = null, bestMonth = -1
  while (files.hasNext()) {
    var f = files.next()
    if (isNonRoutineFile_(f.getName())) continue
    var m = titleMonthKey_(f.getName())
    // A month-titled sheet ("Agosto 2026") always beats one that isn't, and the
    // LATEST month wins. Coaches leave the previous cycle loose in the folder while
    // they write the next one, and any touch of the old sheet made it the "most
    // recently modified" — serving last month's plan. Same-month/untitled ties still
    // fall back to the modified date.
    if (!best || m > bestMonth || (m === bestMonth && f.getLastUpdated() > best.getLastUpdated())) {
      best = f
      bestMonth = m
    }
  }
  return best
}

/**
 * "Agosto 2026" → 2026*12+7 for ordering. -1 when the title isn't a cycle name.
 *
 * The title must BE the cycle ("Agosto 2026", "Rutina Julio 2026", "Agosto 2026 (v2)",
 * "Copia de Junio 2026", "Diciembre X4 2025") — not merely mention a month. Client
 * folders also hold things like "Evaluación inicial Julio 2026" or "Test de fuerza junio
 * 2026"; treating those as the newest plan would serve an assessment sheet as the
 * routine, and (unlike the old modified-date rule) editing the real plan would never
 * win it back.
 *
 * Coaches misspell the month ("Novimebre 2026", "Noviemre 2026", "Novimbre 2026" — all
 * live in Nov 2026): a near miss (≤2 edits) on a long month name still counts, or the
 * misspelled NEW plan would score -1 and lose to last month's correctly spelled sheet.
 */
function titleMonthKey_(name, now) {
  var s = String(name || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\.(xlsx?|gsheet)$/, '')
    .replace(/[([].*$/, '')          // drop a trailing "(copia)" / "[v2]"
    .replace(/^\s*copia\s+de\s+/, '') // Drive's "Copia de Junio 2026" is still June
    .replace(/\b(?:rutina|plan|programa|mes)\b/g, ' ')
    .replace(/\bde\b/g, ' ')
    .replace(/\bx\s*\d\b/g, ' ')      // "Diciembre X4 2025", "Agosto X2 2025" (frequency tags)
    .replace(/[^a-z0-9\s]+/g, ' ')    // emoji / punctuation ("Octubre 🇪🇸 2024")
    .replace(/[-–_]+/g, ' ')
    .replace(/\s+/g, ' ').trim()
  var m = s.match(/^([a-z]+)\s*(20\d{2})?$/)
  if (!m) return -1
  var i = monthIndex_(m[1])
  if (i < 0) return -1
  if (m[2]) return parseInt(m[2], 10) * 12 + i
  // No year written: the cycle is this month, the next one (a coach writes December's
  // plan in late November) or one already past — never ~10 months AHEAD. Picking the
  // year "nearest to today" made a leftover "Febrero" (Feb 2026) read as Feb 2027 in
  // November and beat the client's real "Abril 2026" plan (real case, Agustín Aguirre).
  now = now || new Date()
  var key = now.getFullYear() * 12 + now.getMonth()
  var cand = now.getFullYear() * 12 + i
  if (cand > key + 1) cand -= 12
  return cand
}

/** Month index (0–11) of a Spanish month word, tolerating small typos; -1 if none. */
function monthIndex_(w) {
  var MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
    'septiembre', 'octubre', 'noviembre', 'diciembre']
  if (w === 'setiembre') return 8
  for (var i = 0; i < MONTHS.length; i++) if (w === MONTHS[i]) return i
  // fuzzy only for long names: "mayo"/"junio"/"julio" are too close to each other
  if (w.length < 6) return -1
  var best = -1, bestD = 3
  for (var j = 0; j < MONTHS.length; j++) {
    if (MONTHS[j].length < 6) continue
    var d = editDistance_(w, MONTHS[j])
    if (d < bestD) { bestD = d; best = j }
  }
  return bestD <= 2 ? best : -1
}

/** Optimal-string-alignment distance (insert/delete/substitute/adjacent swap). */
function editDistance_(a, b) {
  var d = []
  for (var i = 0; i <= a.length; i++) { d[i] = [i] }
  for (var j = 1; j <= b.length; j++) d[0][j] = j
  for (i = 1; i <= a.length; i++) {
    for (j = 1; j <= b.length; j++) {
      var cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}

/** App-managed sheets that must never be mistaken for a routine. */
function isNonRoutineFile_(name) {
  var n = String(name || '').trim().toLowerCase()
  return n.indexOf('seguimiento') === 0 || n === 'records' || n === 'rachas'
}

function getHistory_(token) {
  var c = clientFor_(token)
  var folder = DriveApp.getFolderById(c.folderId)
  var hist = folder.getFoldersByName('Historial')
  var out = []
  if (hist.hasNext()) {
    var files = hist.next().getFilesByType(MimeType.GOOGLE_SHEETS)
    while (files.hasNext()) {
      var f = files.next()
      out.push({ id: f.getId(), title: f.getName() })
    }
  }
  return out
}

// ---- logInput: append client inputs to a Seguimiento sheet ----------------
/**
 * Drop items this script already wrote, by their client-generated id. The outbox
 * replays whenever a response is lost in flight (phone leaves the gym's wifi
 * mid-post), and unlike postRecord_ these appends had no dedupe — one "Llegó:
 * entero" turned into four identical rows in the coach digest. Cache-based, so
 * it covers the retry window (minutes) rather than forever, which is where every
 * duplicate actually comes from.
 */
function dedupeLogged_(items) {
  var cache = CacheService.getScriptCache()
  var fresh = [], seen = {}
  for (var i = 0; i < (items || []).length; i++) {
    var it = items[i]
    var id = it && it.id ? 'log:' + it.id : ''
    if (!id) { fresh.push(it); continue }             // no id (older build): let it through
    if (seen[id]) continue                            // duplicated inside this same batch
    seen[id] = true
    var hit = null
    try { hit = cache.get(id) } catch (e) { /* cache is best-effort */ }
    if (hit) continue
    fresh.push(it)
  }
  return fresh
}

// Marked only AFTER the rows are in the sheet: marking them first meant an append
// that failed (Drive timeout) turned every retry of the batch into a silent skip.
function markLogged_(items) {
  var map = {}, n = 0
  for (var i = 0; i < (items || []).length; i++) {
    if (items[i] && items[i].id) { map['log:' + items[i].id] = '1'; n++ }
  }
  if (!n) return
  try { CacheService.getScriptCache().putAll(map, 21600) } catch (e) { /* best-effort */ } // 6 h
}

function logInput_(token, items) {
  var c = clientFor_(token)
  var folder = DriveApp.getFolderById(c.folderId)
  var ss = seguimientoSheet_(folder, c.nombre)
  var sheet = ss.getSheets()[0]
  items = dedupeLogged_(items)
  var rows = (items || []).map(function (it) {
    var p = it.payload || {}
    return [
      it.ts || new Date(),
      textoCelda_(it.kind), // member text never becomes a formula (textoCelda_, Panel.gs)
      textoCelda_(p.dayId || ''),
      textoCelda_(p.exerciseId || ''),
      p.actualKg != null ? p.actualKg : '',
      p.actualReps != null ? p.actualReps : '',
      p.rpe != null ? p.rpe : '',
      textoCelda_(p.note || p.date || ''),
    ]
  })
  if (rows.length) sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows)
  markLogged_(items)
  // Mirror the free-text comments into the gym-wide coach digest so coaches read
  // them all in one place. Best-effort: a digest hiccup must never fail the member's
  // sync (their input is already safely in the per-client sheet above).
  try { mirrorCoachNotes_(c.nombre, items) } catch (err) { /* digest is best-effort */ }
  return { ok: true, written: rows.length }
}

// ---- updateCells: overwrite prescription cells in the routine sheet -------
// The member edits what they actually did; per the product decision these
// OVERWRITE the matching cell in their current routine sheet. We log the prior
// value to Seguimiento first so the coach's original number stays recoverable.
// cells = [ { row, col, value, prev } ]  (0-based row/col, matching the parsed
// array). `prev` = the cell text the member's app parsed when it loaded: if the
// coach edited the sheet since (inserted a row, changed a number), the member's
// row index may now point at a DIFFERENT cell — the write is skipped and logged
// instead of silently corrupting the plan.
function updateCells_(token, cells) {
  var c = clientFor_(token)
  var folder = DriveApp.getFolderById(c.folderId)
  var file = currentRoutineFile_(folder)
  if (!file) return { error: 'sin rutina' }
  var r = allTabRows_(file.getId())
  var sheets = r.sheets, sizes = r.sizes, injected = r.injected || []
  var log = []
  var written = 0
  var plan = planId_(file)
  ;(cells || []).forEach(function (w) {
    if (w == null || w.row == null || w.col == null) return
    // edited offline on a plan the coach has since replaced (no `plan` = older app)
    if (w.plan && w.plan !== plan) {
      log.push([new Date(), 'cell-skip', '', 'r' + w.row + 'c' + w.col, '', '', '',
        textoCelda_('era de la rutina anterior — NO se escribió "' + w.value + '"')])
      return
    }
    // the app sends an absolute row across the stitched tabs — map it back to
    // its tab + local row so we overwrite the right cell.
    var abs = w.row, ti = 0
    while (ti < sizes.length && abs >= sizes[ti]) { abs -= sizes[ti]; ti++ }
    if (ti >= sheets.length) return
    // shift back over any synthetic "DÍA N" row we prepended to this tab; a write
    // that lands on the synthetic row itself isn't a real cell — skip it.
    abs -= (injected[ti] || 0)
    if (abs < 0) return
    var cell = sheets[ti].getRange(abs + 1, w.col + 1) // Apps Script is 1-based
    var prev = cell.getValue()
    if (String(prev) === String(w.value)) return
    if (w.prev != null && String(prev) !== String(w.prev)) {
      log.push([new Date(), 'cell-skip', '', 't' + ti + 'r' + abs + 'c' + w.col, '', '', '',
        'la celda cambió desde que el cliente cargó la rutina: la app esperaba "' + w.prev +
        '", hay "' + prev + '" — NO se escribió "' + w.value + '"'])
      return
    }
    cell.setValue(textoCelda_(w.value))
    // pale gold = "the member changed this number" — coaches spot edits at a glance
    if (w.tint) { try { cell.setBackground(FORCE_TINT) } catch (e) { /* formatting is best-effort */ } }
    written++
    log.push([new Date(), 'cell', '', 't' + ti + 'r' + abs + 'c' + w.col, '', '', '', 'antes: "' + prev + '" → "' + w.value + '"'])
  })
  // the member should see their own edit on the next refresh, not a stale cache
  if (written) { try { CacheService.getScriptCache().remove('routine:' + token) } catch (e) { /* no-op */ } }
  if (log.length) {
    try {
      var ss = seguimientoSheet_(folder, c.nombre)
      var sh = ss.getSheets()[0]
      sh.getRange(sh.getLastRow() + 1, 1, log.length, log[0].length).setValues(log)
    } catch (err) { /* logging is best-effort */ }
  }
  return { ok: true, written: written }
}

// ---- annotateCells: "lo que hizo" notes on the routine sheet --------------
// Coaches don't read Seguimiento, so what a member really did (and their comments)
// is written as a Sheets NOTE on the exercise's name cell — one note per lift that
// keeps a short log, newest week first:
//
//   FORCE · lo que hizo Juan Pérez
//   Sem 3 · 8/12/26
//   Plan: 10×3 · 25 kg
//   Hizo: 10×3 · 27,5 kg
//   Series: 1ª 25×10 · 2ª 27,5×10
//   Comentario: molestó el hombro
//
// Anything the coach had already written in that note stays above the FORCE block.
// A week's FIRST "Plan:" is kept on later edits — after the first overwrite the cell
// no longer holds the coach's number, the note is where it survives. The app reads
// these notes back (getRoutine_ → notes) to show plan vs done on any phone.
// notes = [ { row, col, prev, entry: { week, date, plan?, did?, series?, comment? } } ]
var FORCE_NOTE_HEAD = 'FORCE · lo que hizo'
var FORCE_TINT = '#F4EAD2'
var FORCE_NOTE_MAX_WEEKS = 8

function annotateCells_(token, notes) {
  var c = clientFor_(token)
  var folder = DriveApp.getFolderById(c.folderId)
  var file = currentRoutineFile_(folder)
  if (!file) return { error: 'sin rutina' }
  var r = allTabRows_(file.getId())
  var sheets = r.sheets, sizes = r.sizes, injected = r.injected || []
  var written = 0
  var plan = planId_(file)
  ;(notes || []).forEach(function (n) {
    if (!n || n.row == null || n.col == null || !n.entry) return
    if (n.plan && n.plan !== plan) return // that note belongs to the previous plan
    var abs = n.row, ti = 0
    while (ti < sizes.length && abs >= sizes[ti]) { abs -= sizes[ti]; ti++ }
    if (ti >= sheets.length) return
    abs -= (injected[ti] || 0)
    if (abs < 0) return
    var cell = sheets[ti].getRange(abs + 1, n.col + 1)
    // same guard as updateCells_: the coach may have moved rows since the member
    // loaded the plan — never hang a note on the wrong lift
    if (n.prev != null && squash_(cell.getValue()) !== squash_(n.prev)) return
    cell.setNote(mergeForceNote_(cell.getNote(), c.nombre, n.entry))
    written++
  })
  if (written) { try { CacheService.getScriptCache().remove('routine:' + token) } catch (e) { /* no-op */ } }
  return { ok: true, written: written }
}

function squash_(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim() }

/** Merge one week's entry into a cell note, keeping the coach's own text above. */
function mergeForceNote_(existing, nombre, e) {
  existing = String(existing || '')
  var at = existing.indexOf('FORCE · ')
  var coach = (at >= 0 ? existing.slice(0, at) : existing).replace(/\s+$/, '')
  var entries = parseForceNote_(at >= 0 ? existing.slice(at) : '')
  var week = Math.max(1, Math.floor(Number(e.week) || 1))
  var cur = null
  for (var i = 0; i < entries.length; i++) if (entries[i].week === week) cur = entries[i]
  if (!cur) { cur = { week: week }; entries.push(cur) }
  cur.date = fmtNoteDate_(e.date) || cur.date || fmtNoteDate_(new Date())
  if (e.plan && !cur.plan) cur.plan = String(e.plan) // the first plan wins: it's the coach's
  if (e.did) cur.did = String(e.did)
  if (e.series != null) cur.series = String(e.series)
  if (e.comment != null) cur.comment = String(e.comment).trim()
  entries.sort(function (a, b) { return b.week - a.week })
  entries = entries.slice(0, FORCE_NOTE_MAX_WEEKS)
  var lines = [FORCE_NOTE_HEAD + ' ' + nombre]
  entries.forEach(function (x) {
    lines.push('')
    lines.push('Sem ' + x.week + ' · ' + (x.date || ''))
    if (x.plan) lines.push('Plan: ' + x.plan)
    if (x.did) lines.push('Hizo: ' + x.did)
    if (x.series) lines.push('Series: ' + x.series)
    if (x.comment) lines.push('Comentario: ' + x.comment)
  })
  return (coach ? coach + '\n\n' : '') + lines.join('\n')
}

function parseForceNote_(text) {
  var out = [], cur = null
  String(text || '').split('\n').forEach(function (raw) {
    var line = raw.trim()
    var m = line.match(/^Sem (\d+) · (.*)$/)
    if (m) { cur = { week: Number(m[1]), date: m[2].trim() }; out.push(cur); return }
    if (!cur) return
    var f = line.match(/^(Plan|Hizo|Series|Comentario): (.*)$/)
    if (!f) return
    var key = { Plan: 'plan', Hizo: 'did', Series: 'series', Comentario: 'comment' }[f[1]]
    cur[key] = f[2]
  })
  return out
}

/** 'YYYY-MM-DD' / Date → 'd/m/yy' (short enough for a note line). */
function fmtNoteDate_(v) {
  if (!v) return ''
  var d = Object.prototype.toString.call(v) === '[object Date]' ? v
    : /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? new Date(String(v).slice(0, 10) + 'T12:00:00') : null
  if (!d || isNaN(d.getTime())) return ''
  return d.getDate() + '/' + (d.getMonth() + 1) + '/' + String(d.getFullYear()).slice(2)
}

// ---- records (gym-wide PRs) -----------------------------------------------
// Stored in a "records" tab of the CONFIG spreadsheet: id | client | gender |
// lift | kg | reps | ts. Members submit only after hitting the mark.
function recordsSheet_() {
  var ss = SpreadsheetApp.openById(CONFIG_SHEET_ID)
  var sh = ss.getSheetByName('records')
  if (!sh) {
    sh = ss.insertSheet('records')
    sh.appendRow(['id', 'client', 'gender', 'lift', 'kg', 'reps', 'ts', 'wc'])
  }
  return sh
}

function getRecords_(token) {
  clientFor_(token) // authorize
  // one shared 2 min cache for the whole gym — the board is identical for everyone
  // and the sheet only grows, so re-reading it per member per refresh is pure waste.
  // A new record clears it at once (postRecord_).
  var hit = cacheGet_('records')
  if (hit) return hit
  var rows = recordsSheet_().getDataRange().getValues()
  var out = []
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i]
    if (!r[0]) continue
    out.push({ id: String(r[0]), client: r[1], gender: r[2], lift: r[3], kg: Number(r[4]), reps: Number(r[5]), ts: String(r[6]), wc: r[7] ? String(r[7]) : '' })
  }
  cachePut_('records', out, 120)
  return out
}

function postRecord_(token, entry) {
  // Identity comes from the TOKEN, never from the payload — otherwise any member
  // could plant records under someone else's name from devtools/localStorage.
  var c = clientFor_(token)
  if (!entry || !entry.lift) return { error: 'invalid entry' }
  var kg = Number(entry.kg), reps = Number(entry.reps)
  if (!isFinite(kg) || kg <= 0 || kg > 500) return { error: 'invalid entry' }
  if (!isFinite(reps) || reps < 1 || reps > 100) return { error: 'invalid entry' }
  // staff-set gender (clientes tab) wins; the device's self-declared gender is only
  // a fallback for rows staff hasn't filled yet.
  var gender = c.genero || normGender_(entry.gender)
  if (gender !== 'M' && gender !== 'F') return { error: 'invalid entry' }
  var id = String(entry.id || Utilities.getUuid())
  // Idempotent by id: the record also travels in the offline outbox and may be
  // retried — the same PR must never appear twice on the board. The lock keeps a
  // concurrent retry from appending between our duplicate check and the append.
  var lock = LockService.getScriptLock()
  try { lock.waitLock(5000) } catch (e) { return { error: 'ocupado, probá de nuevo' } }
  try {
    var sh = recordsSheet_()
    var last = sh.getLastRow()
    if (last > 1) {
      var ids = sh.getRange(2, 1, last - 1, 1).getValues()
      for (var i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === id) return { ok: true, dup: true }
      }
    }
    sh.appendRow([textoCelda_(id), c.nombre, gender, textoCelda_(entry.lift), kg, reps,
      textoCelda_(entry.ts || new Date().toISOString()), entry.wc ? textoCelda_(entry.wc) : ''])
  } finally {
    lock.releaseLock()
  }
  try { CacheService.getScriptCache().remove('records') } catch (e) { /* no-op */ }
  return { ok: true }
}

// ---- admin: clear records (run manually from the Apps Script editor) -------
// Not exposed as a web endpoint on purpose (anyone could wipe the board). To use:
// open the Apps Script project on the gym account, pick the function in the editor
// toolbar and press Run.

/** Wipe ALL records, keeping the header row. Use to start fresh before launch. */
function clearRecords() {
  return 'records cleared (' + clearSheetRows_(recordsSheet_()) + ' rows)'
}

/** Wipe ALL records AND rachas (streaks), keeping header rows. Full clean slate for
 *  everyone -- e.g. after a weight-category change makes old records incompatible. */
function resetAllBoards() {
  var r = clearSheetRows_(recordsSheet_())
  var s = clearSheetRows_(streaksSheet_())
  return 'records cleared (' + r + '), rachas cleared (' + s + ')'
}
function clearSheetRows_(sh) {
  var last = sh.getLastRow()
  var n = last > 1 ? last - 1 : 0
  if (n > 0) sh.getRange(2, 1, n, sh.getLastColumn()).clearContent()
  return n
}

/**
 * Add a record BY HAND, for a mark the app failed to capture (e.g. the pre-fix
 * build only looked at the closing series, so a lift finished short of the
 * prescribed series count never reached the board). Edit ENTRY, then Run.
 *   lift: sentadilla | peso-muerto | peso-muerto-hex | peso-muerto-sumo |
 *         press-banca | press-banca-db | dominadas | press-militar
 *   kg:   TOTAL kilos moved (bar included), not per side.
 *   wc:   weight category at the time, or '' if the member has no bodyweight loaded.
 * Idempotent by id, same as postRecord_ — running it twice writes one row.
 */
function addRecordManually() {
  var ENTRY = {
    client: 'Matias Rossi',
    gender: 'M',
    lift: 'peso-muerto',
    kg: 190,
    reps: 3,
    ts: '2026-08-12T21:00:00.000Z',
    wc: '',
  }
  var id = 'manual-' + ENTRY.client.toLowerCase().replace(/\s+/g, '-') + '-' + ENTRY.lift + '-' + ENTRY.kg + 'x' + ENTRY.reps
  var sh = recordsSheet_()
  var last = sh.getLastRow()
  if (last > 1) {
    var ids = sh.getRange(2, 1, last - 1, 1).getValues()
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === id) return 'already there (' + id + ')'
    }
  }
  sh.appendRow([id, ENTRY.client, ENTRY.gender, ENTRY.lift, ENTRY.kg, ENTRY.reps, ENTRY.ts, ENTRY.wc])
  try { CacheService.getScriptCache().remove('records') } catch (e) { /* no-op */ }
  return 'added ' + ENTRY.client + ' ' + ENTRY.lift + ' ' + ENTRY.kg + 'x' + ENTRY.reps
}

/** Delete records for specific client names (case-insensitive), keeping the rest.
 *  Edit the NAMES list below before running. Also catches the "Vos" default that a
 *  client gets if their name wasn't set on the device. */
function clearRecordsFor() {
  var NAMES = ['Matias Rossi', 'Belu', 'Princesa Franco', 'Yo', 'Vos']
  var want = NAMES.map(function (n) { return String(n).trim().toLowerCase() })
  var sh = recordsSheet_()
  var rows = sh.getDataRange().getValues()
  var kept = [rows[0]] // header
  var removed = 0
  for (var i = 1; i < rows.length; i++) {
    if (!rows[i][0]) continue
    if (want.indexOf(String(rows[i][1]).trim().toLowerCase()) >= 0) { removed++; continue }
    kept.push(rows[i])
  }
  sh.clearContents()
  sh.getRange(1, 1, kept.length, kept[0].length).setValues(kept)
  return 'removed ' + removed + ' record(s)'
}

/** Delete specific records by their id (surgical). Edit IDS, then Run.
 *  Pre-filled with the accidental "Vos / Mujeres" test entries (Matías captured
 *  while the device had no name and gender set to Mujeres). The first is the
 *  women's-squat one; the other two are the same mistake (deadlift + press). */
function deleteRecordsById() {
  var IDS = [
    'r-mqzpfd5p-tab0', // Vos | F | sentadilla 72,5 — the women's-squat entry
    'r-mqvcx644-1eq13', // Vos | F | peso-muerto 30
    'r-mqvcx644-1eq14', // Vos | F | press-militar 36
  ]
  var sh = recordsSheet_()
  var rows = sh.getDataRange().getValues()
  var kept = [rows[0]]
  var removed = 0
  for (var i = 1; i < rows.length; i++) {
    if (!rows[i][0]) continue
    if (IDS.indexOf(String(rows[i][0])) >= 0) { removed++; continue }
    kept.push(rows[i])
  }
  sh.clearContents()
  sh.getRange(1, 1, kept.length, kept[0].length).setValues(kept)
  return 'removed ' + removed + ' record(s)'
}

/** Reset the records AND rachas boards, keeping ONLY clients whose name contains
 *  "Alexis". Run once from the Apps Script editor to clean up test users. */
function resetBoardsExceptAlexis() {
  var keep = 'alexis'
  var r = keepRowsByClient_(recordsSheet_(), 1, keep)   // records: client in col B (index 1)
  var s = keepRowsByClient_(streaksSheet_(), 0, keep)    // rachas: client in col A (index 0)
  return 'records kept ' + r + ', rachas kept ' + s
}
function keepRowsByClient_(sh, clientCol, keepSubstr) {
  var rows = sh.getDataRange().getValues()
  var kept = [rows[0]]
  for (var i = 1; i < rows.length; i++) {
    if (!rows[i][clientCol]) continue
    if (String(rows[i][clientCol]).toLowerCase().indexOf(keepSubstr) >= 0) kept.push(rows[i])
  }
  sh.clearContents()
  sh.getRange(1, 1, kept.length, kept[0].length).setValues(kept)
  return kept.length - 1
}

// ---- streak board (gym-wide, weeks) ---------------------------------------
// Stored in a "rachas" tab of CONFIG: client | weeks | max | ts (one row/client).
function streaksSheet_() {
  var ss = SpreadsheetApp.openById(CONFIG_SHEET_ID)
  var sh = ss.getSheetByName('rachas')
  if (!sh) { sh = ss.insertSheet('rachas'); sh.appendRow(['client', 'weeks', 'max', 'ts']) }
  return sh
}

function getStreaks_(token) {
  clientFor_(token)
  var cache = CacheService.getScriptCache()
  var hit = cache.get('streaks')
  if (hit) return JSON.parse(hit)
  var rows = streaksSheet_().getDataRange().getValues()
  var out = []
  for (var i = 1; i < rows.length; i++) {
    if (!rows[i][0]) continue
    out.push({ client: rows[i][0], weeks: Number(rows[i][1]), max: Number(rows[i][2]) })
  }
  try { cache.put('streaks', JSON.stringify(out), 45) } catch (e) { /* best-effort */ }
  return out
}

function postStreak_(token, entry) {
  // The row is keyed by the TOKEN's canonical name — the payload's `client` is
  // ignored, so nobody can overwrite (or zero out) someone else's streak.
  var c = clientFor_(token)
  if (!entry) return { error: 'invalid' }
  var weeks = clampInt_(entry.weeks, 0, 520)
  var max = clampInt_(entry.max, 0, 520)
  var lock = LockService.getScriptLock()
  try { lock.waitLock(5000) } catch (e) { return { error: 'ocupado, probá de nuevo' } }
  try {
    var sh = streaksSheet_()
    var rows = sh.getDataRange().getValues()
    var done = false
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === String(c.nombre)) { // upsert: keep the best historical max
        sh.getRange(i + 1, 2, 1, 3).setValues([[weeks, Math.max(Number(rows[i][2]) || 0, max, weeks), new Date().toISOString()]])
        done = true
        break
      }
    }
    if (!done) sh.appendRow([c.nombre, weeks, Math.max(max, weeks), new Date().toISOString()])
  } finally {
    lock.releaseLock()
  }
  try { CacheService.getScriptCache().remove('streaks') } catch (e) { /* no-op */ }
  return { ok: true }
}

// ---- cumpleaños board (gym-wide) ------------------------------------------
// Stored in a "cumples" tab of CONFIG: client | mmdd | ts (one row per client).
// ONLY day and month are ever stored — never the year, so this can't be used to
// work out anyone's age. The app shows today's birthdays on Inicio so the room
// can greet each other; that is the whole point of collecting it.
function cumplesSheet_() {
  var ss = SpreadsheetApp.openById(CONFIG_SHEET_ID)
  var sh = ss.getSheetByName('cumples')
  if (!sh) { sh = ss.insertSheet('cumples'); sh.appendRow(['client', 'mmdd', 'ts']) }
  // Column B ("mmdd") must stay plain text: Sheets' locale (day-first here)
  // auto-parses an ambiguous "10-08" string into a real Date and silently
  // flips day/month whenever both are ≤12 (Ale's Oct-8 became Aug-10 this
  // way). Force @ format so setValues/appendRow never gets reinterpreted.
  sh.getRange(2, 2, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('@')
  return sh
}

function getBirthdays_(token) {
  clientFor_(token) // authorize
  var cache = CacheService.getScriptCache()
  var hit = cache.get('cumples')
  if (hit) return JSON.parse(hit)
  var rows = cumplesSheet_().getDataRange().getValues()
  var out = []
  for (var i = 1; i < rows.length; i++) {
    if (!rows[i][0] || !rows[i][1]) continue
    out.push({ client: String(rows[i][0]), mmdd: normMmdd_(rows[i][1]) })
  }
  // 10 min: the board changes when someone edits their profile, which is rare,
  // and every member polls this on every Inicio refresh.
  try { cache.put('cumples', JSON.stringify(out), 600) } catch (e) { /* best-effort */ }
  return out
}

function postBirthday_(token, mmdd) {
  // Identity from the TOKEN, like records and rachas — the payload only carries
  // the date, so nobody can write a birthday under someone else's name.
  var c = clientFor_(token)
  var v = normMmdd_(mmdd)
  if (!v) return { error: 'invalid date' }
  var lock = LockService.getScriptLock()
  try { lock.waitLock(5000) } catch (e) { return { error: 'ocupado, probá de nuevo' } }
  try {
    var sh = cumplesSheet_()
    var rows = sh.getDataRange().getValues()
    var done = false
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === String(c.nombre)) {
        sh.getRange(i + 1, 2, 1, 2).setValues([[v, new Date().toISOString()]])
        done = true
        break
      }
    }
    if (!done) sh.appendRow([c.nombre, v, new Date().toISOString()])
  } finally {
    lock.releaseLock()
  }
  try { CacheService.getScriptCache().remove('cumples') } catch (e) { /* no-op */ }
  return { ok: true }
}

/** 'MM-DD' (or a Date a coach typed into the cell) → 'MM-DD', else ''. Sheets
 *  loves turning "08-02" into a date, so accept both shapes on the way in. */
function normMmdd_(v) {
  if (v instanceof Date) {
    return ('0' + (v.getMonth() + 1)).slice(-2) + '-' + ('0' + v.getDate()).slice(-2)
  }
  var m = String(v || '').match(/^(\d{2})-(\d{2})$/)
  if (!m) return ''
  var mo = Number(m[1]), da = Number(m[2])
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return ''
  return m[1] + '-' + m[2]
}

/** Whole number clamped to [lo, hi]; garbage becomes lo. */
function clampInt_(v, lo, hi) {
  var n = Math.round(Number(v))
  if (!isFinite(n)) return lo
  return Math.max(lo, Math.min(hi, n))
}

// ---- gym news (novedades) -------------------------------------------------
// Staff-managed announcements shown on the app's Inicio — especially holiday
// hours ("cerramos el 9 de Julio", "sábado abrimos 9-13"). Stored in a
// `novedades` tab of the CONFIG sheet: desde | hasta | titulo | mensaje | tipo
//   desde/hasta = YYYY-MM-DD visibility window (blank = always/until further notice)
//   tipo = 'cerrado' | 'horario' | 'info' (drives the icon/tone in the app)
// Cached 5 min gym-wide (news changes rarely; everyone sees the same list).
function newsSheet_() {
  var ss = SpreadsheetApp.openById(NOVEDADES_SHEET_ID || CONFIG_SHEET_ID)
  var sh = ss.getSheetByName('novedades')
  if (!sh) { sh = ss.insertSheet('novedades'); sh.appendRow(['desde', 'hasta', 'titulo', 'mensaje', 'tipo']) }
  return sh
}

function getNews_(token) {
  clientFor_(token) // authorize
  var cache = CacheService.getScriptCache()
  var hit = cache.get('news')
  if (hit) return JSON.parse(hit)
  var rows = newsSheet_().getDataRange().getValues()
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd')
  var out = []
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i]
    var titulo = String(r[2] || '').trim()
    if (!titulo) continue
    var desde = fmtDateCell_(r[0]), hasta = fmtDateCell_(r[1])
    // `hasta` BEFORE `desde` is a typo (Dec 2026: desde 2026-12-04, hasta 2026-11-10 hid
    // the "cerramos el 8" notice from everyone). Read it as "a week from desde" instead
    // of silently dropping a closure notice.
    if (desde && hasta && hasta < desde) {
      var d0 = new Date(desde + 'T12:00:00'); d0.setDate(d0.getDate() + 7)
      hasta = localIso_(d0)
    }
    if (desde && today < desde) continue        // not open yet
    if (hasta && today > hasta) continue         // expired
    out.push({ titulo: titulo, mensaje: String(r[3] || '').trim(), tipo: String(r[4] || 'info').trim().toLowerCase(), desde: desde, hasta: hasta })
  }
  try { cache.put('news', JSON.stringify(out), 300) } catch (e) { /* best-effort */ }
  return out
}

/** A date cell (a real Date or a YYYY-MM-DD string) → 'YYYY-MM-DD' or '' . */
function fmtDateCell_(v) {
  if (!v) return ''
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, Session.getScriptTimeZone() || 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd')
  }
  var s = String(v).trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''
}

// ---- getMyLog: the member's own training history, for a new phone ----------
/**
 * Everything the app shows about a member's past (rachas, heatmap, Panel, medals)
 * is built from the phone's localStorage. A new phone starts empty even though
 * every check-in and session already reached the per-client Seguimiento log, so
 * the app calls this once on a device with no history and rebuilds from it.
 * Only `checkin` and `session` rows are returned (sets/cells/notes are coach-side
 * detail the app doesn't replay), trimmed to the columns the client parses:
 * [timestamp, tipo, dia, rpe, nota]. Read-only: never creates the sheet.
 */
function getMyLog_(token) {
  var c = clientFor_(token)
  var out = { genero: c.genero || '', rows: [] }
  var files = DriveApp.getFolderById(c.folderId).getFilesByName('Seguimiento — ' + (c.nombre || 'Cliente'))
  if (!files.hasNext()) return out
  var values = SpreadsheetApp.openById(files.next().getId()).getSheets()[0].getDataRange().getValues()
  for (var i = 1; i < values.length; i++) {
    var r = values[i]
    var kind = String(r[1] || '')
    if (kind !== 'checkin' && kind !== 'session') continue
    var ts = r[0] instanceof Date ? r[0].toISOString() : String(r[0] || '')
    var nota = r[7] instanceof Date
      ? Utilities.formatDate(r[7], 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd')
      : String(r[7] || '')
    out.rows.push([ts, kind, String(r[2] || ''), r[6] === '' ? '' : Number(r[6]), nota])
  }
  return out
}

/** A per-client "Seguimiento" spreadsheet (created once, kept beside the routine). */
function seguimientoSheet_(folder, nombre) {
  var name = 'Seguimiento — ' + (nombre || 'Cliente')
  var existing = folder.getFilesByName(name)
  if (existing.hasNext()) return SpreadsheetApp.openById(existing.next().getId())
  var ss = SpreadsheetApp.create(name)
  // move it into the client folder
  var file = DriveApp.getFileById(ss.getId())
  folder.addFile(file)
  DriveApp.getRootFolder().removeFile(file)
  ss.getSheets()[0].appendRow(['timestamp', 'tipo', 'dia', 'ejercicio', 'kg_real', 'reps_real', 'rpe', 'nota'])
  return ss
}

// ---- coach comments digest (gym-wide, human-readable) ---------------------
// One `Seguimiento` tab (in the FORCE - Horarios file — see COACH_NOTES_SHEET_ID)
// that gathers only what a MEMBER actively did, each as its own row: Fecha | Cliente
// | Día | Ejercicio | Observación | Tipo, where Tipo is `Ejercicio` (a note on one
// lift), `Sesión` (an end-of-session note) or `Peso` (a weight/reps they logged as
// what they really did). Machine noise — check-ins, plain set completions, bodyweight
// /birthday meta, cell edits and any date-only rows — is deliberately left out.
// Written newest-first (each batch inserted right under the header) so coaches never
// scroll — the latest entry is always on top.
var COACH_NOTES_HEAD = ['Fecha', 'Cliente', 'Día', 'Ejercicio', 'Observación', 'Tipo']

/** The `Seguimiento` digest sheet, created + formatted on first use (staff-tab style). */
function coachNotesSheet_() {
  var ss = SpreadsheetApp.openById(COACH_NOTES_SHEET_ID || NOVEDADES_SHEET_ID || CONFIG_SHEET_ID)
  var sh = ss.getSheetByName('Seguimiento')
  if (sh) return sh
  sh = ss.insertSheet('Seguimiento', 0) // front of the file so coaches land on it
  sh.getRange(1, 1, 1, COACH_NOTES_HEAD.length).setValues([COACH_NOTES_HEAD])
    .setFontWeight('bold').setBackground('#111111').setFontColor('#C6AE78')
  sh.setFrozenRows(1)
  sh.setColumnWidth(1, 100) // Fecha
  sh.setColumnWidth(2, 160) // Cliente
  sh.setColumnWidth(3, 80)  // Día
  sh.setColumnWidth(4, 180) // Ejercicio
  sh.setColumnWidth(5, 420) // Observación
  sh.setColumnWidth(6, 90)  // Tipo
  sh.getRange('A2:A').setNumberFormat('yyyy-mm-dd')
  sh.getRange('E2:E').setWrap(true)
  // band only the data rows (showHeader=false) so the gold header above stays intact
  try {
    sh.getRange(2, 1, sh.getMaxRows() - 1, COACH_NOTES_HEAD.length)
      .applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, false, false)
  } catch (e) { /* banding optional */ }
  return sh
}

/** Insert digest rows directly under the header so the newest comment stays on top. */
function prependCoachRows_(sh, rows) {
  if (!rows.length) return
  // Insert + write must be ONE step: two members syncing together both inserted their
  // blank rows and then both wrote on row 2, so one note overwrote the other and left
  // an empty row behind. If the lock never frees, writing still beats losing the note.
  var lock = LockService.getScriptLock()
  var mine = false
  try { mine = lock.tryLock(15000) } catch (e) { /* go on without it */ }
  try {
    sh.insertRowsAfter(1, rows.length)
    sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows.map(function (r) {
      return r.map(function (v) { return typeof v === 'string' ? textoCelda_(v) : v })
    }))
    SpreadsheetApp.flush()
  } finally { if (mine) lock.releaseLock() }
}

/**
 * Turn logInput items into digest rows and prepend them. Only two things a member
 * DID belong here:
 *   • a free-text comment  — an end-of-session note (`session`) or a per-exercise
 *     observación (`note`)  → Tipo "Sesión" / "Ejercicio"
 *   • a weight/reps they logged (`set` from adjusting what they really did) → Tipo "Peso"
 * Everything else (check-ins, set-completions with no weight, bodyweight/birthday meta,
 * cell edits) is skipped, and any "comment" that is really just a date is dropped.
 * Repeated weight logs for the same exercise in one flush collapse to the latest.
 */
function mirrorCoachNotes_(nombre, items) {
  var out = []
  var lastSet = {} // exerciseId → latest Peso row this flush (kills same-session repeats)
  ;(items || []).forEach(function (it) {
    var p = it.payload || {}
    if (it.kind === 'session' || it.kind === 'note') {
      var note = String(p.note || '').trim()
      if (!note || isDateLike_(note)) return
      var ej = it.kind === 'session' ? (p.bigOne || '—') : (p.exName || p.exerciseId || '—')
      out.push([dateCell_(p.date || it.ts), nombre, dayName_(p.dayLabel || p.dayId), ej, note,
        it.kind === 'session' ? 'Sesión' : 'Ejercicio'])
    } else if (it.kind === 'set') {
      var txt = pesoText_(p.actualKg, p.actualReps)
      if (!txt) return // a set completion with no logged weight — not a change, skip
      lastSet[String(p.exerciseId || '')] = [dateCell_(p.date || it.ts), nombre,
        dayName_(p.dayLabel || p.dayId), p.exName || p.exerciseId || '—', txt, 'Peso']
    }
  })
  Object.keys(lastSet).forEach(function (k) { out.push(lastSet[k]) })
  prependCoachRows_(coachNotesSheet_(), out)
}

/** A date/timestamp (Date, 'YYYY-MM-DD' or ISO) → a real Date so the column sorts &
 *  formats; anything unparseable passes through as text. */
function dateCell_(v) {
  if (!v) return ''
  if (Object.prototype.toString.call(v) === '[object Date]') return v
  var s = String(v).trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return new Date(s.length > 10 ? s : s + 'T00:00:00')
  return s
}

/** True if a value is really just a date/timestamp, NOT a member comment — so it
 *  never leaks into the digest as a fake observation. Catches a Date object, ISO
 *  ('2026-06-26'), a JS Date.toString() ('Fri Jun 26 2026 … GMT-0300 (…)') and
 *  d/m/yyyy. Real comments ("bajé a 25 kg", "molestó el hombro") never match. */
function isDateLike_(v) {
  if (!v) return false
  if (Object.prototype.toString.call(v) === '[object Date]') return true
  var s = String(v).trim()
  if (!s) return false
  if (/^\d{4}-\d{2}-\d{2}([T ]|$)/.test(s)) return true                                   // ISO / 2026-06-26
  if (/\bGMT[+-]?\d{2,4}\b/i.test(s)) return true                                          // "…GMT-0300…"
  if (/^(mon|tue|wed|thu|fri|sat|sun|lun|mar|mi[eé]|jue|vie|s[aá]b|dom)[a-z]*\s+\w+\s+\d/i.test(s)) return true // "Fri Jun 26 2026"
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}\b/.test(s)) return true                                  // 26/6/2026
  return false
}

/** A logged weight/reps → a short human string ("45 kg × 8 reps"), or '' if neither
 *  is a real number. This is what a member actually did, shown as a `Peso` row. */
function pesoText_(kg, reps) {
  var k = Number(kg), r = Number(reps)
  var hasK = isFinite(k) && k > 0
  var hasR = isFinite(r) && r > 0
  if (hasK && hasR) return fmtNum_(k) + ' kg × ' + Math.round(r) + ' reps'
  if (hasK) return fmtNum_(k) + ' kg'
  if (hasR) return Math.round(r) + ' reps'
  return ''
}

/** Number with the rioplatense comma the sheets use (27.5 → "27,5"). */
function fmtNum_(n) {
  return (Math.round(Number(n) * 100) / 100).toString().replace('.', ',')
}

/** "DÍA 1" → "Día 1"; a dayId like "d1-3" → "Día 1"; blank → "—". */
function dayName_(v) {
  var s = String(v || '').trim()
  if (!s) return '—'
  var m = s.match(/^d(?:[ií]a)?\s*(\d+)/i)
  return m ? 'Día ' + m[1] : s
}

/**
 * Bootstrap the digest from what's already in every per-client "Seguimiento — …"
 * sheet: free-text comments (Sesión / Ejercicio) and logged weights (Peso), newest
 * first. Date-only rows and machine noise are filtered out; exact same-day repeats of
 * a weight collapse to one. PREPENDS, so run ONCE on an empty digest — use
 * `rebuildCoachDigest` if you need to redo it cleanly. Run from the Apps Script editor.
 */
function backfillCoachNotes() {
  var conf = SpreadsheetApp.openById(CONFIG_SHEET_ID).getSheetByName('clientes').getDataRange().getValues()
  var collected = []
  for (var i = 1; i < conf.length; i++) {
    var nombre = conf[i][1], folderId = conf[i][2]
    if (!folderId) continue
    try {
      var files = DriveApp.getFolderById(folderId).getFilesByName('Seguimiento — ' + (nombre || 'Cliente'))
      if (!files.hasNext()) continue
      var rows = SpreadsheetApp.openById(files.next().getId()).getSheets()[0].getDataRange().getValues()
      var seen = {} // per-client exact-dup guard (same day + día + ejercicio + obs + tipo)
      for (var r = 1; r < rows.length; r++) {
        var kind = String(rows[r][1] || '').toLowerCase() // per-client `tipo` = the outbox kind
        var obs, tipo
        if (kind === 'note' || kind === 'session') {
          if (isDateLike_(rows[r][7])) continue           // a date parked in the note column, not a comment
          obs = String(rows[r][7] || '').trim()
          if (!obs) continue
          tipo = kind === 'session' ? 'Sesión' : 'Ejercicio'
        } else if (kind === 'set') {
          obs = pesoText_(rows[r][4], rows[r][5])          // kg_real, reps_real
          if (!obs) continue
          tipo = 'Peso'
        } else {
          continue                                          // checkin / cell / etc. — not for coaches
        }
        var row = [dateCell_(rows[r][0]), nombre, dayName_(rows[r][2]), rows[r][3] || '—', obs, tipo]
        var sig = String(rows[r][0]).slice(0, 15) + '|' + row.slice(2).join('|') // day-granular
        if (seen[sig]) continue
        seen[sig] = true
        collected.push({ ts: rows[r][0], row: row })
      }
    } catch (e) { /* skip any client sheet we can't open */ }
  }
  collected.sort(function (a, b) { return new Date(b.ts) - new Date(a.ts) }) // newest first
  prependCoachRows_(coachNotesSheet_(), collected.map(function (x) { return x.row }))
  return 'backfill: ' + collected.length + ' fila(s) (comentarios + pesos) agregadas al digest'
}

/**
 * Wipe the digest's data rows (keeping the formatted header) and rebuild it from
 * scratch via backfill. Run this after updating the code to clear out any old junk
 * rows from an earlier backfill. Safe to run as many times as you like.
 */
function rebuildCoachDigest() {
  var sh = coachNotesSheet_()
  var last = sh.getLastRow()
  if (last > 1) sh.deleteRows(2, last - 1)
  return backfillCoachNotes()
}

/**
 * Diagnostic — Run this to confirm WHICH file the digest reads/writes. It resolves
 * exactly like coachNotesSheet_ (COACH_NOTES_SHEET_ID → NOVEDADES_SHEET_ID → CONFIG),
 * so if it doesn't say "FORCE - Horarios", COACH_NOTES_SHEET_ID isn't set and you're
 * looking at the wrong tab. Output shows in the editor's execution log.
 */
function coachDigestWhere() {
  var id = COACH_NOTES_SHEET_ID || NOVEDADES_SHEET_ID || CONFIG_SHEET_ID
  var name = SpreadsheetApp.openById(id).getName()
  var msg = 'El digest usa el archivo: "' + name + '" (id ' + id + ')'
  Logger.log(msg)
  return msg
}

// ---- cuenta del socio: cuota + turnos (SOLO LECTURA) -----------------------
//
// Lo organizativo que el socio necesita saber de FORCE, leído de las mismas planillas
// que usan Matías, Fer y los coaches:
//   - la cuota: `Pagos FORCE <año>` (el maestro de cobros, que escriben el Panel,
//     force-pagos-automation y Matías/Fer a mano)
//   - los turnos: `FORCE Panel — Datos` → `Turnos_Plantilla`
//   - bajas, duplicados y renombres: `Socios_Estado` y `Socios_Alias` del Panel
// No se escribe UNA celda en ninguna. Ver docs/PLAN-PAGOS.md y docs/CUENTA.md.

var MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** El día límite por defecto. `dia_limite` en `pagos_config` lo cambia sin publicar. */
var DIA_LIMITE_DEF = 10

function getPago_(token) {
  return cuentaDe_(clientFor_(token)).pago
}

function getCuenta_(token) {
  return cuentaDe_(clientFor_(token))
}

/**
 * { pago, turnos, socio } para un socio. Cacheado 10 min por token: las dos planillas
 * de fondo se leen UNA vez para todo el gimnasio (padronPagos_ / panelDatos_), y esto
 * es sólo el cruce.
 *
 * Cada pata se degrada sola: sin la planilla del Panel no hay turnos pero la cuota
 * sigue; sin la de pagos no hay cuota pero los turnos siguen. Nunca se inventa una
 * deuda: ante cualquier duda, `sinDatos` y la tarjeta no sale.
 */
function cuentaDe_(c) {
  var cache = CacheService.getScriptCache()
  var key = 'cuenta:' + c.token
  var hit = cache.get(key)
  if (hit) return JSON.parse(hit)

  var padron = null, panel = null
  try { padron = padronPagos_() } catch (err) {
    try { console.error('cuenta: no pude leer la planilla de pagos — ' + err) } catch (e) { /* no-op */ }
  }
  try { panel = panelDatos_() } catch (err2) {
    try { console.error('cuenta: no pude leer la planilla del Panel — ' + err2) } catch (e) { /* no-op */ }
  }

  var socio = resolverSocio_(c, padron, panel)
  var out = { pago: { sinDatos: true }, turnos: null, socio: { estado: socio ? socio.estado : 'desconocido' } }

  // De baja o en pausa: ni cuota ni turnos. Cobrarle a alguien que se fue, o mostrarle
  // un turno que ya cerraron, es exactamente lo que no tiene que pasar.
  if (socio && (socio.estado === 'activo')) {
    if (panel) out.turnos = turnosDe_(panel, socio.id)
    if (padron) out.pago = pagoDe_(padron, panel, socio.id, out.turnos)
  }

  // El WhatsApp de FORCE viaja siempre: quien está de baja también tiene un «Escribinos».
  // El alias y el CVU no: van sólo adentro de `pago`.
  out.contacto = { whatsapp: pagosConfig_().whatsapp || '' }

  // Una planilla que no se pudo leer NO es una respuesta: guardada 10 minutos (y en el
  // teléfono), dejaba al socio sin turnos o sin cuota por un tropiezo de Google.
  if (!padron || !panel) { out.parcial = true; return out }

  try { cache.put(key, JSON.stringify(out), 600) } catch (e) { /* best-effort */ }
  return out
}

/**
 * Qué socio del padrón es este token. Tres pasos, ninguno adivina:
 *  1. el `clientid` del tab `clientes` (lo carga backfillClientIds o una persona);
 *  2. si falta o ya no existe: el nombre de la carpeta IGUAL (sin tildes ni mayúsculas)
 *     al del padrón o a un alias que alguien cargó en `Socios_Alias`, y SÓLO si da un
 *     único ClientID. Es igualdad, no parecido: dos candidatos = no se muestra nada;
 *  3. si ese ClientID quedó de baja como «duplicada: queda X», se sigue a X.
 * Devuelve { id, estado } o null.
 */
function resolverSocio_(c, padron, panel) {
  var socios = padron ? padron.socios : null
  var estados = panel ? panel.estados : {}
  var id = String(c.clientId || '').trim()

  if (!id || (socios && !socios[id] && !estados[id])) {
    var k = normPago_(c.nombre)
    var ids = {}
    if (socios) for (var sid in socios) if (normPago_(socios[sid].nombre) === k) ids[sid] = true
    var al = (panel && panel.aliasIdx[k]) || []
    for (var a = 0; a < al.length; a++) ids[al[a]] = true
    var lista = Object.keys(ids)
    if (lista.length === 1) id = lista[0]
    else if (!id) return null
  }

  for (var hop = 0; hop < 4; hop++) {
    var e = estados[id]
    if (e && e.queda && e.queda !== id) id = e.queda
    else break
  }
  var est = estados[id] ? estados[id].estado : 'activo'
  return { id: id, estado: est || 'activo' }
}

/** La cuota de UN socio, a partir del padrón del mes. */
function pagoDe_(padron, panel, id, turnos) {
  if (!padron.tabDelMes) return { sinDatos: true }   // la pestaña del mes no existe todavía
  var yo = padron.socios[id]
  if (!yo) return { sinDatos: true }
  var renombres = (panel && panel.renombres) || {}

  // Los nombres con los que puede figurar en el maestro: el del padrón y los VIEJOS que
  // dejó un renombre desde el Panel. Las grafías de la grilla NO: podrían tapar a un
  // moroso con el cobro de otro (misma regla que el Panel, snapshot.js).
  function filaDe(sid, tabla) {
    var s = padron.socios[sid]
    if (!s) return null
    var nombres = [s.nombre].concat(renombres[sid] || [])
    for (var i = 0; i < nombres.length; i++) {
      var f = tabla[normPago_(nombres[i])]
      if (f) return f
    }
    return null
  }

  // --- grupo familiar ---
  var pagadorId = yo.pagaPor && padron.socios[yo.pagaPor] ? yo.pagaPor : id
  var miembrosIds = padron.grupos[pagadorId] || [pagadorId]
  var soyPagador = pagadorId === id
  var enGrupo = miembrosIds.length > 1

  // La fila de cada uno. Los grupos se cobran DE A UNO, una fila por persona (así carga
  // el Panel desde Cobros, y así está todo noviembre 2026: Beatriz, Cintia y Micaela,
  // tres filas de $53.000). Una fila del pagador NO cubre a los demás: el 5/12/2026
  // Beatriz pagó sólo la suya y la regla vieja («alcanza con que cualquiera del grupo
  // tenga fila») les decía «al día» a las tres. Excepción: una sola fila que trae la
  // plata de todo el grupo (pasó con los Suárez en septiembre) cubre a todos.
  var filas = {}, registradas = 0, sumaFilas = 0, nombres = [], pagoAnterior = false
  var totalGrupo = 0
  for (var i = 0; i < miembrosIds.length; i++) {
    var mid = miembrosIds[i]
    var m = padron.socios[mid]
    if (!m) continue
    nombres.push(primerNombre_(m.nombre))
    var f = filaDe(mid, padron.pagaron)
    if (f) { filas[mid] = f; registradas++; sumaFilas += Number(f.monto) || 0 }
    if (filaDe(mid, padron.pagaronAnterior)) pagoAnterior = true
    var sub = montoDe_(padron, m)
    totalGrupo = (totalGrupo == null || sub == null) ? null : totalGrupo + sub
  }
  var grupoCubierto = registradas === miembrosIds.length ||
    (enGrupo && totalGrupo != null && totalGrupo > 0 && sumaFilas >= totalGrupo)

  var grupo = null
  if (enGrupo) {
    var pagador = padron.socios[pagadorId]
    grupo = {
      pagador: pagador ? primerNombre_(pagador.nombre) : '',
      soyPagador: soyPagador,
      miembros: nombres,
      cuotasRegistradas: grupoCubierto ? miembrosIds.length : registradas,
      cuotasTotales: miembrosIds.length
    }
  }

  // --- pagado? --- el pagador de un grupo: cuando están TODAS. Los demás: su propia
  // fila, o una fila que cubre al grupo entero.
  var pagado = (soyPagador && enGrupo) ? grupoCubierto : !!(filas[id] || grupoCubierto)
  var pagadoEl = '', medio = ''
  var deMuestra = filas[id] || filas[pagadorId]
  if (!deMuestra) for (var fk in filas) { deMuestra = filas[fk]; break }
  if (pagado && deMuestra) { pagadoEl = deMuestra.fecha; medio = deMuestra.medio }

  // --- monto --- el pagador de un grupo ve lo que FALTA (las cuotas sin fila); al día,
  // el total. Sin días cargados en alguno, null: mejor sin monto que uno inventado.
  var monto = null
  if (soyPagador && enGrupo) {
    if (pagado) monto = totalGrupo
    else {
      monto = 0
      for (var k = 0; k < miembrosIds.length; k++) {
        if (filas[miembrosIds[k]]) continue
        var falta = montoDe_(padron, padron.socios[miembrosIds[k]])
        if (falta == null) { monto = null; break }
        monto += falta
      }
    }
  } else {
    monto = montoDe_(padron, yo)
  }

  var config = pagosConfig_()
  var out = {
    periodo: padron.periodo,
    estado: estadoCuota_(pagado, config.diaLimite || DIA_LIMITE_DEF),
    monto: monto,
    dias: yo.dias || null,
    actualizadoAl: padron.actualizadoAl,
    grupo: grupo,
    // ¿Es socio que entrena HOY? Tiene un turno vigente en el Panel, o pagó el mes
    // pasado. Sin ninguna de las dos (se fue sin que nadie marque la baja), la app no
    // le reclama nada en Hoy: el estado queda sólo en su pase.
    activo: !!(pagado || pagoAnterior || (turnos && turnos.fijos && turnos.fijos.length)),
    precios: padron.listaPrecios,
    config: config,
    // ¿Su cuota del mes ANTERIOR está en la planilla? La escalera de cuota de la app
    // (friccion.ts) la cruza con lo que el teléfono vio vencido: sola NO es deuda
    // (quien arrancó este mes no tiene fila previa).
    pagoMesAnterior: !!(filaDe(id, padron.pagaronAnterior) || (!soyPagador && filaDe(pagadorId, padron.pagaronAnterior))),
  }
  if (pagado) { out.pagadoEl = pagadoEl; out.medio = medio }
  return out
}

/** Los turnos de UN socio: los fijos vigentes y las recuperaciones de las próximas 2 semanas. */
function turnosDe_(panel, id) {
  return {
    fijos: panel.turnos[id] || [],
    recuperos: panel.recuperos[id] || [],
  }
}

/** `al_dia` | `por_vencer` | `ultimo_dia` | `vencida`. El front lo recalcula con la
 *  fecha del teléfono (la respuesta se cachea 10 min y el día límite no puede llegar
 *  tarde); acá va el mismo cálculo para que la respuesta sirva por sí sola. */
function estadoCuota_(pagado, limite) {
  if (pagado) return 'al_dia'
  var dia = new Date().getDate()
  var lim = limite || DIA_LIMITE_DEF
  if (dia < lim) return 'por_vencer'
  if (dia === lim) return 'ultimo_dia'
  return 'vencida'
}

/** Monto esperado de UN socio: `MontoPactado` pisa a la tabla de `Cuotas`. Sin días
 *  cargados no se puede calcular, y se prefiere no mostrar monto antes que inventarlo. */
function montoDe_(padron, socio) {
  if (!socio) return null
  if (socio.montoPactado) return socio.montoPactado
  if (!socio.dias) return null
  var p = padron.precios[String(socio.dias)]
  return p || null
}

/** La primera pestaña que existe de una lista de nombres. `Clients` → `Clientes` y
 *  `Pricing` → `Cuotas` se renombraron en el maestro (lo leyó el Panel el 2026-09-16):
 *  con el nombre viejo solo, `getSheetByName` devolvía null y la cuota se apagaba para
 *  TODOS sin un solo error a la vista. */
function hojaDe_(ss, nombres) {
  for (var i = 0; i < nombres.length; i++) {
    var sh = ss.getSheetByName(nombres[i])
    if (sh) return sh
  }
  throw new Error('falta la pestaña ' + nombres.join(' / ') + ' en ' + ss.getName())
}

/** El id del maestro de cobros para un año: `planilla_pagos_<año>` > `planilla_pagos` > constante. */
function pagosSheetId_(anio) {
  var kv = configKv_()
  return kv['planilla_pagos_' + anio] || kv.planilla_pagos || PAGOS_SHEET_ID
}

/**
 * El padrón + los pagos del mes, en un blob chico que comparten TODOS los socios.
 * Cacheado 10 minutos: sin esto cada teléfono releería las pestañas enteras y a la
 * hora pico se satura la cuota de ejecuciones simultáneas de la cuenta del gym.
 */
function padronPagos_() {
  var hit = cacheGet_('padron3')
  if (hit) return hit

  var hoy = new Date()
  var anio = hoy.getFullYear(), mesIdx = hoy.getMonth()
  var periodo = anio + '-' + pad2_(mesIdx + 1)
  var mesNombre = MESES_ES[mesIdx]
  var ss = SpreadsheetApp.openById(pagosSheetId_(anio))

  // --- Clientes (el padrón; antes `Clients`) ---
  var cl = hojaDe_(ss, ['Clientes', 'Clients']).getDataRange().getValues()
  var iId = col_(cl[0], 'clientid'), iNom = col_(cl[0], 'nombreapellido')
  var iDias = col_(cl[0], 'daysperweek'), iPaga = col_(cl[0], 'pagapor')
  var iPact = col_(cl[0], 'montopactado')
  var socios = {}, grupos = {}
  for (var i = 1; i < cl.length; i++) {
    var id = String(cl[i][iId] || '').trim()
    if (!id) continue
    socios[id] = {
      nombre: String(cl[i][iNom] || ''),
      dias: Number(cl[i][iDias]) || 0,
      pagaPor: iPaga >= 0 ? String(cl[i][iPaga] || '').trim() : '',
      montoPactado: iPact >= 0 ? (Number(String(cl[i][iPact]).replace(/[^0-9.]/g, '')) || 0) : 0
    }
  }
  for (var id2 in socios) {
    var jefe = socios[id2].pagaPor && socios[socios[id2].pagaPor] ? socios[id2].pagaPor : id2
    if (!grupos[jefe]) grupos[jefe] = []
    grupos[jefe].push(id2)
  }

  // --- precios del mes (`Cuotas`; antes `Pricing`) ---
  var pr = hojaDe_(ss, ['Cuotas', 'Pricing']).getDataRange().getValues()
  var pDias = col_(pr[0], 'daysperweek'), pPrecio = col_(pr[0], 'baseprice'), pMes = col_(pr[0], 'month')
  var precios = {}
  for (var k = 1; k < pr.length; k++) {
    if (mesCelda_(pr[k][pMes]) !== periodo) continue
    var d = Number(pr[k][pDias]) || 0, monto = Number(String(pr[k][pPrecio]).replace(/[^0-9.]/g, '')) || 0
    if (d && monto) precios[String(d)] = monto
  }
  var listaPrecios = Object.keys(precios).map(function (x) { return { dias: Number(x), monto: precios[x] } })
    .sort(function (a, b) { return a.dias - b.dias })

  // --- cobros: la pestaña del mes Y la del mes anterior ---
  // Hay quien paga el mes que viene el último día del anterior: según quién la cargó,
  // esa fila cae en una pestaña o en la otra. Se leen las dos y manda `Mes de Pago`.
  // La del mes anterior también dice si pagó el mes pasado (señal de socio activo).
  var tab = pestanaDelMes_(ss, mesNombre, anio)
  var antIdx = (mesIdx + 11) % 12, antAnio = mesIdx === 0 ? anio - 1 : anio
  var ssAnt = antAnio === anio ? ss : abrirSinFallar_(pagosSheetId_(antAnio))
  var tabAnt = ssAnt ? pestanaDelMes_(ssAnt, MESES_ES[antIdx], antAnio) : null

  var pagaron = {}, pagaronAnterior = {}, actualizadoAl = ''
  ;[tab, tabAnt].forEach(function (sh, deAntes) {
    if (!sh) return
    var mv = sh.getDataRange().getValues()
    // por NOMBRE de encabezado: febrero no tiene columna `Medio` y el formato cambia
    var mNom = col_(mv[0], 'nombreyapellido'), mMes = col_(mv[0], 'mesdepago')
    var mFecha = col_(mv[0], 'fecha'), mMedio = col_(mv[0], 'medio'), mMonto = col_(mv[0], 'monto')
    if (mNom < 0 || mMes < 0) return
    for (var r = 1; r < mv.length; r++) {
      var nom = String(mv[r][mNom] || '').trim()
      if (!nom) continue
      var mes = mesDePago_(mv[r][mMes], deAntes ? antIdx : mesIdx)
      var fecha = mFecha >= 0 ? fechaIso_(mv[r][mFecha]) : ''
      if (mes === mesNombre) {
        pagaron[normPago_(nom)] = {
          fecha: fecha, medio: mMedio >= 0 ? String(mv[r][mMedio] || '') : '',
          // la plata de la fila: sólo para ver si UNA fila cubre a todo un grupo familiar
          monto: mMonto >= 0 ? (Number(String(mv[r][mMonto]).replace(/[^0-9.]/g, '')) || 0) : 0
        }
      } else if (mes === MESES_ES[antIdx]) {
        pagaronAnterior[normPago_(nom)] = true
      }
      if (fecha > actualizadoAl && fecha <= localIso_(hoy)) actualizadoAl = fecha
    }
  })

  casarHuerfanas_(pagaron, socios)
  casarHuerfanas_(pagaronAnterior, socios)

  var out = {
    periodo: periodo, socios: socios, grupos: grupos,
    precios: precios, listaPrecios: listaPrecios,
    pagaron: pagaron, pagaronAnterior: pagaronAnterior,
    // Sin la pestaña del mes NO se puede decir que alguien debe: el 1 de enero, con el
    // archivo del año nuevo sin cargar, eso marcaba deudor a todo el gimnasio.
    tabDelMes: !!tab,
    actualizadoAl: actualizadoAl || localIso_(hoy)
  }
  cachePut_('padron3', out, 600)
  return out
}

/**
 * La celda `Mes de Pago` → nombre del mes. Se escribe a mano: «Dciembre» (diciembre 2026)
 * o vacía (noviembre 2026) dejaba la fila afuera y al socio debiendo lo que ya pagó. Un
 * typo se corrige si es claro; una celda vacía vale por el mes de su pestaña. Cualquier
 * otra cosa queda como está y no cuenta.
 */
function mesDePago_(v, mesDeLaPestana) {
  var s = normPago_(v)
  if (!s) return MESES_ES[mesDeLaPestana]
  var i = monthIndex_(s)
  return i >= 0 ? MESES_ES[i] : s
}

/**
 * Filas de pago cuyo nombre no es de nadie del padrón (una letra de más o de menos;
 * en diciembre 2026 a dos que ya habían pagado la app les reclamaba la cuota). La fila se le acredita a un socio SÓLO si la diferencia es un error de tipeo, hay
 * un único candidato y ese socio no tiene fila propia. Como parte de filas huérfanas, nunca
 * le saca un pago a nadie: lo único que puede hacer es dejar de reclamarle a alguien.
 */
function casarHuerfanas_(tabla, socios) {
  var delPadron = {}
  for (var id in socios) delPadron[normPago_(socios[id].nombre)] = true
  Object.keys(tabla).forEach(function (fila) {
    if (delPadron[fila]) return
    var candidatos = Object.keys(delPadron).filter(function (n) { return esTipeo_(fila, n) })
    if (candidatos.length === 1 && !tabla[candidatos[0]]) tabla[candidatos[0]] = tabla[fila]
  })
}

/**
 * ¿Es el mismo nombre con un error de tipeo? Mismas palabras, como mucho UNA distinta, en
 * una sola letra y sólo si es larga: Juan/Juana no. La última letra del nombre de pila
 * tiene que coincidir: Marcelo/Marcela no son un error.
 */
function esTipeo_(a, b) {
  var x = a.split(' '), y = b.split(' ')
  if (x.length < 2 || x.length !== y.length) return false
  var distintas = 0
  for (var i = 0; i < x.length; i++) {
    if (x[i] === y[i]) continue
    if (++distintas > 1 || Math.max(x[i].length, y[i].length) < 6 || editDistance_(x[i], y[i]) > 1) return false
    if (i === 0 && x[0].slice(-1) !== y[0].slice(-1)) return false
  }
  return distintas === 1
}

function abrirSinFallar_(id) {
  try { return SpreadsheetApp.openById(id) } catch (e) { return null }
}

/**
 * Lo que la app necesita de la planilla del Panel, compartido por todo el gimnasio
 * (cacheado 10 min). Se lee por NOMBRE de columna: el Panel agrega columnas sin avisar.
 *   estados:   { ClientID: { estado, queda } }   la ÚLTIMA fila de Socios_Estado gana
 *   renombres: { ClientID: [nombre viejo] }      sólo filas con nota «renombre…»
 *   aliasIdx:  { nombre normalizado: [ClientID] } todos los alias, para identificar
 *   turnos:    { ClientID: [{ dia, hora, desde?, hasta? }] }  vigentes (sin `hasta` o futuro)
 *   recuperos: { ClientID: [{ fecha, hora }] }    `recupera` de hoy a 14 días
 */
function panelDatos_() {
  var hit = cacheGet_('panel')
  if (hit) return hit

  var ss = SpreadsheetApp.openById(configKv_().planilla_panel || PANEL_SHEET_ID)
  var hoy = localIso_(new Date())
  var limite = localIso_(new Date(Date.now() + 14 * 86400000))
  var out = { estados: {}, renombres: {}, aliasIdx: {}, turnos: {}, recuperos: {} }

  var est = filasDe_(ss, 'Socios_Estado')
  est.forEach(function (f) {
    var id = String(f.clientid || '').trim()
    if (!id) return
    var desde = fmtDateCell_(f.desde)
    if (desde && desde > hoy) return                     // una baja programada todavía no corre
    var estado = normPago_(f.estado) || 'activo'
    var m = String(f.motivo || '').match(/queda\s+([A-Za-z0-9]+)/i)
    out.estados[id] = { estado: estado, queda: m ? m[1] : '' }
  })

  filasDe_(ss, 'Socios_Alias').forEach(function (f) {
    var id = String(f.clientid || '').trim(), alias = String(f.alias || '').trim()
    if (!id || !alias) return
    var k = normPago_(alias)
    if (!out.aliasIdx[k]) out.aliasIdx[k] = []
    if (out.aliasIdx[k].indexOf(id) < 0) out.aliasIdx[k].push(id)
    if (normPago_(f.nota).indexOf('renombre') === 0) (out.renombres[id] = out.renombres[id] || []).push(alias)
  })

  filasDe_(ss, 'Turnos_Plantilla').forEach(function (f) {
    var id = String(f.clientid || '').trim()
    var hasta = fmtDateCell_(f.hasta)
    if (!id || (hasta && hasta <= hoy)) return           // cerrado: es historia
    var t = { dia: normPago_(f.dia), hora: horaCelda_(f.hora) }
    if (!t.dia || !t.hora) return
    var desde = fmtDateCell_(f.desde)
    if (desde && desde > hoy) t.desde = desde
    if (hasta) t.hasta = hasta
    var lista = out.turnos[id] = out.turnos[id] || []
    // alguien con su lugar fijo y además un lugar de más en el mismo turno: uno solo
    if (!lista.some(function (x) { return x.dia === t.dia && x.hora === t.hora })) lista.push(t)
  })

  filasDe_(ss, 'Turnos_Datos').forEach(function (f) {
    if (normPago_(f.estado) !== 'recupera') return
    var id = String(f.clientid || '').trim(), fecha = fmtDateCell_(f.fecha)
    if (!id || !fecha || fecha < hoy || fecha > limite) return
    ;(out.recuperos[id] = out.recuperos[id] || []).push({ fecha: fecha, hora: horaCelda_(f.hora) })
  })

  cachePut_('panel', out, 600)
  return out
}

/** Las filas de una pestaña como objetos { encabezado normalizado: valor }. [] si no existe. */
function filasDe_(ss, nombre) {
  var sh = ss.getSheetByName(nombre)
  if (!sh) return []
  var v = sh.getDataRange().getValues()
  if (v.length < 2) return []
  var head = v[0].map(function (h) { return normPago_(h).replace(/ /g, '') })
  var out = []
  for (var r = 1; r < v.length; r++) {
    var o = {}
    for (var c = 0; c < head.length; c++) if (head[c]) o[head[c]] = v[r][c]
    out.push(o)
  }
  return out
}

/** '19:45' a partir de un texto o de una celda con hora. */
function horaCelda_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, Session.getScriptTimeZone() || 'America/Argentina/Buenos_Aires', 'HH:mm')
  }
  var m = String(v || '').trim().match(/^(\d{1,2})[:.](\d{2})/)
  return m ? pad2_(Number(m[1])) + ':' + m[2] : ''
}

/** 'YYYY-MM' a partir de la columna `Month` de Cuotas (texto o fecha). */
function mesCelda_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, Session.getScriptTimeZone() || 'America/Argentina/Buenos_Aires', 'yyyy-MM')
  }
  return String(v || '').trim().slice(0, 7)
}

/**
 * `pagos_config` (clave | valor) ENTERO. Sólo del lado del servidor: acá viven también
 * los ids de las planillas. Lo que viaja al teléfono es `pagosConfig_()`.
 */
function configKv_() {
  var cache = CacheService.getScriptCache()
  var hit = cache.get('pagos_kv')
  if (hit) return JSON.parse(hit)
  var out = {}
  try {
    var sh = SpreadsheetApp.openById(CONFIG_SHEET_ID).getSheetByName('pagos_config')
    if (sh) {
      var rows = sh.getDataRange().getValues()
      for (var i = 0; i < rows.length; i++) {
        var k = normPago_(rows[i][0]).replace(/ /g, '_')
        var v = String(rows[i][1] == null ? '' : rows[i][1]).trim()
        if (k && v) out[k] = v
      }
    }
  } catch (e) { /* sin config: valen las constantes */ }
  try { cache.put('pagos_kv', JSON.stringify(out), 600) } catch (e) { /* best-effort */ }
  return out
}

/**
 * Alias, CVU, titular, WhatsApp, recargo y día límite: lo que el socio necesita para
 * pagar. Viven en `pagos_config` para que Matías los cambie sin tocar código ni
 * publicar, y para que NUNCA estén escritos en el repo, que es público.
 */
function pagosConfig_() {
  var kv = configKv_()
  var out = { alias: kv.alias || '' }
  if (kv.cvu || kv.cbu) out.cvu = String(kv.cvu || kv.cbu).replace(/\s/g, '')
  if (kv.titular) out.titular = kv.titular
  if (kv.whatsapp) out.whatsapp = kv.whatsapp.replace(/[^0-9]/g, '')
  var rec = kv.recargo_semanal || kv.recargo
  if (rec) out.recargoSemanal = Number(String(rec).replace(/[^0-9]/g, '')) || 0
  if (kv.dia_limite) out.diaLimite = clampInt_(kv.dia_limite, 1, 28)
  if (kv.banco) out.banco = kv.banco
  // `friccion = no` apaga la escalera de cuota de la app para todos (ausente = prendida)
  if (kv.friccion) out.friccion = !/^(no|off|0|false|apagada)$/i.test(String(kv.friccion).trim())
  return out
}

/**
 * La pestaña de un mes. Hoy se llaman "Diciembre 2026": se busca la que CONTENGA el mes
 * y el año; si ninguna lleva año, la que contenga el mes y ningún otro año (así una
 * "Enero 2026" vieja nunca pasa por la de 2027). Si no aparece, se revisa la columna
 * `Mes de Pago`. Si igual no está, null: la tarjeta no sale, no inventa deudas.
 */
function pestanaDelMes_(ss, mesNombre, anio) {
  var hojas = ss.getSheets(), sinAnio = null
  for (var i = 0; i < hojas.length; i++) {
    var n = normPago_(hojas[i].getName())
    if (n.indexOf(mesNombre) < 0) continue
    if (n.indexOf(String(anio)) >= 0) return hojas[i]
    if (!/\d{4}/.test(n) && !sinAnio) sinAnio = hojas[i]
  }
  if (sinAnio) return sinAnio
  for (var j = 0; j < hojas.length; j++) {
    if (/\d{4}/.test(hojas[j].getName()) && hojas[j].getName().indexOf(String(anio)) < 0) continue
    if (hojas[j].getLastRow() < 2 || hojas[j].getLastColumn() < 1) continue
    var head = hojas[j].getRange(1, 1, 1, hojas[j].getLastColumn()).getValues()[0]
    var cMes = col_(head, 'mesdepago')
    if (cMes < 0) continue
    var muestra = hojas[j].getRange(2, cMes + 1, Math.min(5, hojas[j].getLastRow() - 1), 1).getValues()
    for (var k = 0; k < muestra.length; k++) {
      if (normPago_(muestra[k][0]) === mesNombre) return hojas[j]
    }
  }
  return null
}

/** Índice de columna por nombre de encabezado, sin acentos, espacios ni mayúsculas. */
function col_(header, nombre) {
  for (var i = 0; i < header.length; i++) {
    var h = String(header[i]).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z]/g, '').toLowerCase()
    if (h === nombre) return i
  }
  return -1
}

/** Nombres para cruzar filas de pago con socios: sin acentos ni dobles espacios. */
function normPago_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ').trim().toLowerCase()
}

function primerNombre_(s) { return String(s || '').trim().split(' ')[0] }
function pad2_(n) { return n < 10 ? '0' + n : String(n) }
function capitalizar_(s) { return s.charAt(0).toUpperCase() + s.slice(1) }
function localIso_(d) { return d.getFullYear() + '-' + pad2_(d.getMonth() + 1) + '-' + pad2_(d.getDate()) }

function fechaIso_(v) {
  if (v instanceof Date) return localIso_(v)
  var s = String(v || '').trim()
  var iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return iso[1] + '-' + iso[2] + '-' + iso[3]
  var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)   // 9/1/2026 = M/D/AAAA (formato del maestro)
  if (m) return m[3] + '-' + pad2_(Number(m[1])) + '-' + pad2_(Number(m[2]))
  return ''
}

/**
 * Para correr a mano en el editor: qué ve un socio. Cambiá NOMBRE por el de la carpeta.
 * Imprime el cruce completo sin el token. Sirve para el "a mí me dice que debo".
 */
function probarCuenta() {
  var NOMBRE = 'Matias Rossi'
  var rows = SpreadsheetApp.openById(CONFIG_SHEET_ID).getSheetByName('clientes').getDataRange().getValues()
  for (var i = 1; i < rows.length; i++) {
    if (normPago_(rows[i][1]) !== normPago_(NOMBRE)) continue
    var c = { token: '__probar__' + i, nombre: rows[i][1], clientId: String(rows[i][6] || '').trim() }
    CacheService.getScriptCache().remove('cuenta:' + c.token)
    Logger.log(JSON.stringify(cuentaDe_(c), null, 2))
    return
  }
  Logger.log('No hay fila con ese nombre en `clientes`.')
}

/** Borra los cachés de cuota y turnos (después de corregir algo a mano en las planillas). */
function limpiarCacheCuenta() {
  CacheService.getScriptCache().removeAll(['padron3', 'panel', 'pagos_kv', 'pagos_config', 'news'])
  Logger.log('Listo. Los cachés por socio (cuenta:<token>) vencen solos en 10 minutos.')
}

// ---- TURNOS DE FERIADO (inscripción por orden de llegada) --------------------
// Some holidays FORCE opens a short morning, FERIADO_CUPO people per turno. It used to
// be a WhatsApp race plus a `Turnos Feriados` tab rebuilt by hand each time.
//
//   - WHICH days: FORCE decides each one a couple of weeks before (half day or closed;
//     Christmas 2026: open the 24th and 31st, closed the 25th and the 1st). The decision
//     is one tap in the Panel's Hoy screen, which writes a row with no ClientID and
//     estado `medio` / `cerrado` / `sin decidir` (title in `nombre`). Undecided = the
//     app shows nothing. A `cerrado` day is shown so members know we don't open.
//   - WHEN it opens: FERIADO_ABRE_DIAS days before, at FERIADO_ABRE_HORA (Argentina) —
//     a Monday holiday opens the Friday before at 10. Decided later than that: the next
//     FERIADO_ABRE_HORA after the decision; if that already falls on the day, right away.
//     A coach can also set the opening by hand (column `abre`), which wins. Same rule
//     as the Panel's aperturaDe().
//   - WHAT turnos: FERIADO_INICIOS. The start (7 or 8) is decided close to the day and
//     can change with people signed up: everyone keeps their turno POSITION (1st stays
//     1st) and the app shows them the new time.
//   - WHERE it lands: the Panel. Every sign-up is a row in `Feriado_Inscripciones` of
//     "FORCE Panel — Datos", written BY THE PANEL (Worker, /api/app/feriado): this script
//     only reads that file, the Panel stays the one writer of its own sheet.
//
// Rows are append-only (the Panel's rule: a row is never deleted): the LAST row of a
// member for a fecha says where they are (`anotado` at an hora, or `baja`); the last
// decision row of a fecha is that day's decision.
//
// Fairness: the seat is decided under a script lock, in the order requests reach this
// script — never by a phone's clock — and nobody gets in before the opening.
//
// Needs two Script Properties (Project Settings → Script properties):
//   PANEL_URL         https://<the Panel's domain>
//   PANEL_APP_SECRET  same value as the Worker's APP_SECRET (`wrangler secret put APP_SECRET`)

var FERIADO_INICIOS = {
  '07:00': { turnos: ['07:00', '08:15', '09:30', '10:45'], horario: '7 a 12' },
  '08:00': { turnos: ['08:00', '09:15', '10:30', '11:45'], horario: '8 a 13' },
}
var FERIADO_INICIO = '07:00'
var FERIADO_CUPO = 8
var FERIADO_ABRE_DIAS = 3
var FERIADO_ABRE_HORA = 10
var FERIADO_MAX_DIAS = 6
var FERIADO_PESTANA = 'Feriado_Inscripciones'
var AR_OFFSET_H = 3 // Argentina = UTC-3 all year (no DST since 2009)

/** Wall-clock time in Argentina → epoch ms. */
function msAr_(y, mo, d, h, mi) { return Date.UTC(y, mo - 1, d, (h || 0) + AR_OFFSET_H, mi || 0) }

/** Pure: a turno's position (0..3) in either start, or -1. */
function feriadoPos_(hora) {
  for (var k in FERIADO_INICIOS) {
    var i = FERIADO_INICIOS[k].turnos.indexOf(hora)
    if (i >= 0) return i
  }
  return -1
}

/** 'YYYY-MM-DD HH:MM' (Argentina) → epoch ms, or NaN. */
function momentoMs_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(String(s || ''))
  return m ? msAr_(+m[1], +m[2], +m[3], +m[4], +m[5]) : NaN
}

/**
 * Pure: when sign-up opens for a half-day `fecha`. `abre` (set by hand) wins; else
 * FERIADO_ABRE_DIAS days before at FERIADO_ABRE_HORA; if `desde` (when the day turned
 * half-day) is later, the next FERIADO_ABRE_HORA after it, or right away if that is the day.
 */
function feriadoApertura_(fecha, desde, abre) {
  var manual = momentoMs_(abre)
  if (!isNaN(manual)) return manual
  var p = fecha.split('-').map(Number)
  var base = msAr_(p[0], p[1], p[2] - FERIADO_ABRE_DIAS, FERIADO_ABRE_HORA, 0)
  var dec = momentoMs_(desde)
  if (isNaN(dec) || !(dec > base)) return base
  var m = String(desde).split(/[- :]/).map(Number)
  var cand = msAr_(m[0], m[1], m[2], FERIADO_ABRE_HORA, 0)
  if (cand < dec) cand += 86400000
  return cand >= msAr_(p[0], p[1], p[2], 0, 0) ? dec : cand
}

/**
 * Pure: the Panel rows → { fecha: { estado, titulo, momento, desde, inicio, abre } }.
 * Last row wins. `desde` = when the day last turned half-day: changing the start or the
 * title later does not move the opening.
 */
function feriadoDecisiones_(filas) {
  var out = {}
  for (var i = 0; i < filas.length; i++) {
    var f = filas[i]
    if (f.id || !f.fecha) continue
    if (f.estado === 'medio' || f.estado === 'cerrado') {
      var prev = out[f.fecha]
      out[f.fecha] = { estado: f.estado, titulo: f.nombre, momento: f.momento || '',
        desde: f.estado === 'medio' && prev && prev.estado === 'medio' ? prev.desde : (f.momento || ''),
        inicio: FERIADO_INICIOS[f.hora] ? f.hora : FERIADO_INICIO,
        abre: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(f.abre || '') ? String(f.abre).slice(0, 16) : '' }
    } else if (f.estado === 'sin decidir') delete out[f.fecha]
  }
  return out
}

/**
 * Pure: every decided day whose day is not over yet, in date order (at most FERIADO_MAX_DIAS).
 * All of them, not just the next one: Carnaval is two days in a row, and the second opens
 * while the first is still ahead. A closed day is returned (cerrado: true) so the app can
 * say so; undecided days never are.
 */
function feriadoProximos_(decisiones, ahora) {
  var fechas = Object.keys(decisiones).sort(), out = []
  for (var i = 0; i < fechas.length; i++) {
    var fecha = fechas[i], d = decisiones[fecha]
    var p = fecha.split('-').map(Number)
    if (ahora >= msAr_(p[0], p[1], p[2] + 1, 0, 0)) continue  // day already over
    var ini = FERIADO_INICIOS[d.inicio] || FERIADO_INICIOS[FERIADO_INICIO]
    out.push({
      fecha: fecha, titulo: d.titulo || 'Feriado', cupo: FERIADO_CUPO, horario: ini.horario, nota: '',
      cerrado: d.estado === 'cerrado',
      apertura: feriadoApertura_(fecha, d.desde, d.abre),
      turnos: ini.turnos.map(function (h) {
        var hm = h.split(':').map(Number)
        return { hora: h, cierra: msAr_(p[0], p[1], p[2], hm[0], hm[1]) }
      }),
    })
    if (out.length >= FERIADO_MAX_DIAS) break
  }
  return out
}

/**
 * Pure: the Panel rows (sheet order) → who holds a spot for `fecha`, in arrival order.
 * Each member's LAST row wins.
 *   filas: [{ fecha, hora, id, nombre, estado, como, pedido }]
 */
function leerInscripciones_(filas, fecha, turnos) {
  var ultima = {}, orden = []
  for (var i = 0; i < filas.length; i++) {
    var f = filas[i]
    if (f.fecha !== fecha || !f.id) continue
    if (!(f.id in ultima)) orden.push(f.id)
    ultima[f.id] = { i: i, f: f }
  }
  var activos = orden.map(function (id) { return ultima[id] })
    .filter(function (x) { return x.f.estado === 'anotado' && feriadoPos_(x.f.hora) >= 0 })
    .sort(function (a, b) { return a.i - b.i })
    .map(function (x) {
      // the row keeps the time they signed up for; if the start changed since, their
      // turno is the one in the same position
      var hora = turnos ? turnos[feriadoPos_(x.f.hora)] : x.f.hora
      return { hora: hora, anotada: x.f.hora, id: x.f.id, socio: x.f.nombre, como: x.f.como || 'elegido', pedido: x.f.pedido || '' }
    })
  return { activos: activos }
}

/** A `momento` cell → 'YYYY-MM-DD HH:MM' (Argentina). The Panel writes it RAW, as text. */
function momentoCelda_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd HH:mm')
  return String(v == null ? '' : v).trim()
}

/** Every row of the Panel's tab, normalised (fresh = skip the 20 s cache). */
function feriadoFilas_(fresh) {
  var cache = CacheService.getScriptCache()
  if (!fresh) { var hit = cache.get('feriado:filas'); if (hit) return JSON.parse(hit) }
  var ss = SpreadsheetApp.openById(configKv_().planilla_panel || PANEL_SHEET_ID)
  var out = filasDe_(ss, FERIADO_PESTANA).map(function (f) {
    return { fecha: fmtDateCell_(f.fecha), hora: horaCelda_(f.hora), id: String(f.clientid || '').trim(),
      nombre: String(f.nombre || '').trim(), estado: normPago_(f.estado), como: String(f.como || '').trim(),
      pedido: String(f.op_id || '').trim(), momento: momentoCelda_(f.momento), abre: momentoCelda_(f.abre) }
  })
  try { cache.put('feriado:filas', JSON.stringify(out), 20) } catch (e) { /* >100 KB: uncached */ }
  return out
}

/** Every decided day ahead with who is in it: [{ ev, activos }]. */
function feriadoEstado_(fresh, ahora) {
  var filas = feriadoFilas_(fresh)
  return feriadoProximos_(feriadoDecisiones_(filas), ahora).map(function (ev) {
    var turnos = ev.turnos.map(function (t) { return t.hora })
    return { ev: ev, activos: ev.cerrado ? [] : leerInscripciones_(filas, ev.fecha, turnos).activos }
  })
}

/** Pure: the day a request is about, or null. */
function feriadoDia_(dias, fecha) {
  for (var i = 0; i < dias.length; i++) if (dias[i].ev.fecha === String(fecha || '')) return dias[i]
  return null
}

/** Stable, non-reversible id for a member the Panel can't match to a ClientID. */
function socioId_(token) {
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'force-feriado:' + token)
  var s = ''
  for (var i = 0; i < 8; i++) s += ((d[i] + 256) % 256).toString(16).replace(/^(.)$/, '0$1')
  return s
}

/** Who this token is for the Panel: its ClientID (or an app id), name, and whether active. */
function socioFeriado_(c) {
  var padron = null, panel = null, dudoso = false
  try { padron = padronPagos_() } catch (e) { dudoso = true }
  try { panel = panelDatos_() } catch (e2) { dudoso = true }
  var s = resolverSocio_(c, padron, panel)
  // dudoso: a sheet didn't answer, so this id may not be their real one. Good enough to
  // look, never to take a seat (they would get a second one under their ClientID later).
  return { id: s ? s.id : 'app-' + socioId_(c.token), nombre: c.nombre, estado: s ? s.estado : 'activo', dudoso: dudoso }
}

/**
 * Pure: where does this request land?  → { ok:true, hora, como, ya? } | { ok:false, motivo }
 *   motivo: 'cerramos' (gym closed that day) | 'todavia' (not open yet) | 'turno' (unknown)
 *           | 'cerrado' (already started) | 'lleno' (full, no Plan B) | 'completo' (all full)
 * A member who already has a spot and asks for another one MOVES only if the new turno
 * has room (Plan B never applies to a change: it would bounce them off their own spot).
 */
function asignarFeriado_(ev, activos, id, hora, planB, ahora, pedido) {
  if (ev.cerrado) return { ok: false, motivo: 'cerramos' }
  if (ev.apertura == null || ahora < ev.apertura) return { ok: false, motivo: 'todavia' }
  var mio = null
  for (var i = 0; i < activos.length; i++) if (activos[i].id === id) { mio = activos[i]; break }
  // a retried request (lost response) answers with what it already got
  if (mio && pedido && mio.pedido === pedido) return { ok: true, hora: mio.hora, como: mio.como, ya: true }
  var idx = -1
  for (var j = 0; j < ev.turnos.length; j++) if (ev.turnos[j].hora === hora) idx = j
  if (idx < 0) return { ok: false, motivo: 'turno' }
  if (mio && mio.hora === hora) return { ok: true, hora: hora, como: mio.como, ya: true }
  var usados = {}
  for (var k = 0; k < activos.length; k++) usados[activos[k].hora] = (usados[activos[k].hora] || 0) + 1
  var abierto = function (t) { return ahora < t.cierra }
  var libre = function (t) { return abierto(t) && (usados[t.hora] || 0) < ev.cupo }
  var t = ev.turnos[idx]
  if (!abierto(t)) return { ok: false, motivo: 'cerrado' }
  if (libre(t)) return { ok: true, hora: t.hora, como: 'elegido' }
  if (!planB || mio) return { ok: false, motivo: 'lleno' }
  // Plan B: the next free turno AFTER the one asked for, then the closest before it
  var orden = ev.turnos.slice(idx + 1).concat(ev.turnos.slice(0, idx).reverse())
  for (var n = 0; n < orden.length; n++) if (libre(orden[n])) return { ok: true, hora: orden[n].hora, como: 'siguiente' }
  return { ok: false, motivo: 'completo' }
}

/** Pure: what a phone sees, every day ahead. */
function vistaFeriados_(dias, id, ahora) {
  return { ahora: ahora, dias: dias.map(function (d) { return vistaFeriado_(d.ev, d.activos, id) }) }
}

/** Pure: one day as a phone sees it. Other members appear by first name only. */
function vistaFeriado_(ev, activos, id) {
  var mio = null
  var turnos = ev.turnos.map(function (t) {
    var aca = activos.filter(function (a) { return a.hora === t.hora })
    for (var i = 0; i < aca.length; i++) {
      if (aca[i].id === id) {
        mio = { hora: t.hora, lugar: i + 1, como: aca[i].como }
        if (aca[i].anotada && aca[i].anotada !== t.hora) mio.antes = aca[i].anotada  // the start changed
      }
    }
    return { hora: t.hora, cierra: t.cierra, ocupados: Math.min(aca.length, ev.cupo),
      nombres: aca.map(function (a) { return primerNombre_(a.socio) }) }
  })
  return { mio: ev.cerrado ? null : mio, evento: { fecha: ev.fecha, titulo: ev.titulo, apertura: ev.apertura,
    cupo: ev.cupo, horario: ev.horario, nota: ev.nota, cerrado: !!ev.cerrado, turnos: turnos } }
}

/** The Panel writes the row (this script is only a reader of the Panel's sheet). */
function panelAnotar_(fila) {
  var p = PropertiesService.getScriptProperties()
  var url = p.getProperty('PANEL_URL'), secreto = p.getProperty('PANEL_APP_SECRET')
  if (!url || !secreto) throw new Error('feriado: faltan PANEL_URL / PANEL_APP_SECRET en las Script Properties')
  var r = UrlFetchApp.fetch(url.replace(/\/+$/, '') + '/api/app/feriado', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-force-app': secreto }, payload: JSON.stringify(fila),
  })
  var body = {}
  try { body = JSON.parse(r.getContentText()) } catch (e) { /* not JSON */ }
  if (r.getResponseCode() !== 200 || !body.ok) throw new Error('feriado: el Panel no guardó (' + r.getResponseCode() + ') ' + (body.error || ''))
}

/**
 * Run by hand from the editor, BEFORE deploying a version with the holiday sign-up: it asks
 * for the "connect to an external service" permission (without it the whole web app can stop
 * answering) and checks both Script Properties against the Panel. Writes nothing: the Panel
 * rejects the empty request after checking the secret.
 */
function probarFeriado() {
  var p = PropertiesService.getScriptProperties()
  var url = p.getProperty('PANEL_URL'), secreto = p.getProperty('PANEL_APP_SECRET')
  var r = UrlFetchApp.fetch((url || 'https://force-panel.forcepanel.workers.dev').replace(/\/+$/, '') + '/api/app/feriado', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-force-app': secreto || '' }, payload: '{}',
  })
  var n = r.getResponseCode()
  Logger.log(!url || !secreto ? 'Permiso OK. Faltan PANEL_URL / PANEL_APP_SECRET en las propiedades del script.'
    : n === 400 ? 'Todo listo: el Panel reconoce el secreto.'
    : n === 401 ? 'Permiso OK, pero el secreto no coincide con el del Panel.'
    : 'El Panel contestó ' + n + '. Revisá PANEL_URL.')
}

function getFeriado_(token) {
  var c = clientFor_(token)
  var ahora = Date.now()
  var dias = feriadoEstado_(false, ahora)
  if (!dias.length) return { ahora: ahora, dias: [] }  // most of the year: no need to know who asks
  return vistaFeriados_(dias, feriadoIdCache_(c).id, ahora)
}

/** The member's Panel id, cached 10 min per token (resolving reads the padrón). */
function feriadoIdCache_(c) {
  var cache = CacheService.getScriptCache()
  var key = 'feriado:id:' + c.token
  var hit = cache.get(key)
  if (hit) return JSON.parse(hit)
  var s = socioFeriado_(c)
  if (!s.dudoso) try { cache.put(key, JSON.stringify(s), 600) } catch (e) { /* no-op */ }
  return s
}

function inscribirFeriado_(token, body) {
  var c = clientFor_(token)
  var yo = feriadoIdCache_(c)
  if (yo.dudoso) return { error: 'ocupado' }  // the app retries
  var pedido = String((body && body.pedido) || '').slice(0, 40)
  if (yo.estado !== 'activo') {
    return { ok: false, motivo: 'socio', estado: vistaFeriados_(feriadoEstado_(false, Date.now()), yo.id, Date.now()) }
  }
  var lock = LockService.getScriptLock()
  // generous wait: at opening time dozens arrive within seconds. Losing the wait means
  // "try again" (the app retries with the same pedido), never a lost spot.
  try { lock.waitLock(25000) } catch (e) { return { error: 'ocupado' } }
  var res, dias, ahora
  try {
    ahora = Date.now()
    dias = feriadoEstado_(true, ahora)
    var st = feriadoDia_(dias, body.fecha)
    if (!st) return { ok: false, motivo: 'turno', estado: vistaFeriados_(dias, yo.id, ahora) }
    res = asignarFeriado_(st.ev, st.activos, yo.id, String(body.hora || ''), !!body.planB, ahora, pedido)
    if (res.ok && !res.ya) {
      panelAnotar_({ op_id: pedido || Utilities.getUuid(), fecha: st.ev.fecha, hora: res.hora, client_id: yo.id,
        nombre: yo.nombre, estado: 'anotado', como: res.como })
      st.activos = st.activos.filter(function (a) { return a.id !== yo.id })
      st.activos.push({ hora: res.hora, id: yo.id, socio: yo.nombre, como: res.como, pedido: pedido })
    }
  } finally {
    try { CacheService.getScriptCache().remove('feriado:filas') } catch (e) { /* no-op */ }
    lock.releaseLock()
  }
  res.estado = vistaFeriados_(dias, yo.id, ahora)
  return res
}

function bajaFeriado_(token, body) {
  var c = clientFor_(token)
  var yo = feriadoIdCache_(c)
  if (yo.dudoso) return { error: 'ocupado' }
  var lock = LockService.getScriptLock()
  try { lock.waitLock(25000) } catch (e) { return { error: 'ocupado' } }
  var dias, ahora
  try {
    ahora = Date.now()
    dias = feriadoEstado_(true, ahora)
    var st = feriadoDia_(dias, body.fecha)
    var tenia = st && st.activos.some(function (a) { return a.id === yo.id })
    if (tenia) {
      panelAnotar_({ op_id: Utilities.getUuid(), fecha: st.ev.fecha, hora: '', client_id: yo.id,
        nombre: yo.nombre, estado: 'baja', como: '' })
      st.activos = st.activos.filter(function (a) { return a.id !== yo.id })
    }
  } finally {
    try { CacheService.getScriptCache().remove('feriado:filas') } catch (e) { /* no-op */ }
    lock.releaseLock()
  }
  return { ok: true, estado: vistaFeriados_(dias, yo.id, ahora) }
}
