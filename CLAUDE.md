# FORCE — Mi Rutina (member routine app)

This repo is the FORCE gym member app: a free, installable **PWA** that renders the
routines coaches plan in Google Sheets, lets members train them, and tracks progress.
**Open this folder as the project root** when working on the app.

## Run / test (portable Node — not on system PATH)
Node lives at `C:\Users\Matia\node-portable\node-v24.16.0-win-x64`. The preview server is
launched via `C:\Users\Matia\run-force-dev.cmd` (sets PATH, runs `npm run dev` on :5173) —
see `.claude/launch.json`. For terminal commands, prefix PATH:
`$env:Path = "C:\Users\Matia\node-portable\node-v24.16.0-win-x64;" + $env:Path` then `npm ...`.

- `npm run dev` — demo mode (uses the bundled sample routine)
- `npm test` — parser + metrics + records unit tests (Vitest)
- `npm run build` — typecheck + production build
- `npm run audit` — reads every member's live routine and lists what a coach wrote that the app doesn't
  show (`src/lib/coverage.ts`); only new/edited cells, `-- --todo` for all. Local only: never in Actions

## Architecture
- **Frontend:** React + Vite + TypeScript + Tailwind, PWA. GitHub Pages
  (`github.com/MatiasR95/force-app` → https://matiasr95.github.io/force-app/), CI in
  `.github/workflows/deploy.yml` (runs tests+build; needs `VITE_FORCE_API` Actions secret).
- **Backend:** Google Apps Script on the gym account `forcebyaurus@gmail.com` (owns `Clientes/`).
  Code in `apps-script/` (`Code.gs`, `Tokens.gs`); setup in `apps-script/SETUP.md`.
- **Parser** (`src/lib/parser.ts`): Sheet 2D values → structured Routine. Tolerant; keeps raw
  fallback. Handles ramp sets, `kg x lado`, tempos/pauses/myo/cluster/bands, per-week "Semana N"
  columns ("Mismo semana ant." inherits), HIIT seconds, circuits/supersets, day sorting.
- **Two archetypes** (`routine.style`): `weekly` (powerlifting — per-week columns, week stepper)
  vs `daily` (changes day by day, no stepper).

## Key product rules
- Spanish rioplatense (vos). Brand = FORCE; never say "gym"/"box" → entrenar/fuerza. Gold `#C6AE78`
  on dark, Montserrat, emblem. Brand kit originates in the sibling `force-ig` repo.
- Coaches keep planning in Sheets unchanged; the app reads the current (loose) sheet in
  `Clientes/<name>/`. Member inputs (RPE, notes, check-ins, records) flow to a `Seguimiento` sheet
  + a gym-wide `records` sheet. **Exception (Dec 2026, "lo que hiciste"):** kg/reps/series edits
  overwrite that week's cell in the routine sheet (tinted pale gold) and a "FORCE · lo que hizo"
  note on the lift's name cell keeps the coach's original + what was done (coaches don't read
  Seguimiento). Code: `src/lib/done.ts`, `didCommit.ts`, `sheetWrite.ts`, `annotateCells_` in Code.gs.
- **Tu historia** (Dec 29 2026): every lift keeps its own log by NAME (`src/lib/liftLog.ts`, key `force.liftLog`), so it
  survives a new cycle, unlike the position ids (`d1-1-x3`) that restart with each plan. Written by `snapshotItem` in
  Entrenar when a lift closes and again on the way to the finish. UI in `src/components/lift/`. On this phone only: it is
  not on the server yet. Kilos and series at the finish are the ones DONE, never the plan's.
- **Records** are captured automatically when a record-eligible lift's set is completed, split by
  gender; members don't enter them manually.
- Photos/animations must have no baked-in text or faces (brand rule); exercise demos are generated
  animated SVGs (`AnimatedExercise.tsx`), implement-aware.
- **Share images** (Dec 2026): one canvas renderer (`src/lib/share/cards.ts`) draws the preview AND the
  exported 1080×1920 PNG, so they can't differ. No emoji in images; content inside Instagram's safe zones;
  the file is built before the tap so iOS `navigator.share` keeps its permission. QA at `/share-lab.html`.
  **Tu año en FORCE** (yearly story + poster + MP4 video): `src/lib/yearRecap.ts`, `src/components/year/`.
- **Reglamento interno** (Dec 2026, "La Barra"): a public page of its own, `/force-app/reglamento/` (second Vite entry
  `reglamento/index.html`, code in `src/reglamento/`, three.js + vanilla TS, no React). Linked from Cuenta and Modo Simple.
  All the copy lives in the HTML. Kept out of the app's precache (`vite.config.ts`). `?sala` = self-playing loop with QR for a
  screen at the gym. Prices are never written there. Print pieces + link preview: `docs/reglamento/` (`exportar.py`).
  New season: change the year in the HTML, `EDICION` in `src/lib/reglamento.ts` (page, Cuenta and notice read it) and `impresos.html`, then re-export.
- **La traba** (Jan 2027): the notice that the year's reglamento is ready. Up to 3 showings, one per day from Jan 1, over Inicio
  or Modo Simple; a gold sheet hangs from a barbell that gains a disc each time and the member slides the collar to accept; the
  3rd accepts by itself. Rules `src/lib/reglamento.ts`, storage + the `reglamento` row in the member's Seguimiento
  `src/lib/reglamentoStore.ts`, UI `src/components/traba/` (pre-rendered WebP pieces, no three.js). It goes before the Telón,
  which stays in its capsule that day. `?traba=1|2|3` previews any showing without saving.

## Screens
`Inicio` (Dec 2026 "widget stack": sky-glyph greeting + name + one smart line, status rings
[semana · cuota · turno, tap for legend], turno island, Hoy card with the Big One as title + animated
lifter, always-on cuota widget [`src/lib/cuotaResumen.ts`], weather/racha/feriado widgets, coach tip;
code in `src/screens/home/`), `Hoy` (Dec 2026 "la Pizarra": today's session as a route — gold rail filling on scroll, warm-up
tick chips, ramp staircase into the Big One hero card [count-up stats, plates per side], sticky jump
bar sized by series, Entrenar docks as a pill; code in `src/screens/hoy/route.tsx`), `Semana`/Plan (Dec 2026
"Tu ciclo" explorer: Semana N de M + week capsule, a strip of every week [Hoy pill, focus label], the
"foco de la semana" card [series · reps · kg/rep vs the week before, Big One read apart from accessories,
so more reps counts as progress too] + "qué cambia", sticky day bar, any day of any week inline; logic in
`src/lib/cycle.ts`, UI in `src/screens/plan/`, CSS `src/styles/plan.css`),
`Cuenta` (Dec 2026: El Pase — Wallet-style flip card with next turno + week of turnos, cuota bezel
dial, turnos list, .ics calendar export, prices; data via `src/lib/useCuenta.ts`), `Panel` (dashboard,
with a Progreso | Récords segmented control — Récords lives inside Panel since Cuenta took its tab);
`Entrenar` is the full-screen lifting mode. 5-tab nav + week state in `src/App.tsx`. Motion system
(stagger entrances, nav lens, pass flip, bezel) lives in `src/styles/motion.css`. The S&C coach
agent (`.claude/agents/sc-coach.md`) owns exercise accuracy: animated icons, `coachTips.ts`, plan audits.
