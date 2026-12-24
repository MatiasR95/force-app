/**
 * Holiday sign-up through the app: OFF until Matías says so (Dec 24 2026).
 *
 * The backend is live, so without this a coach's tap in the Panel would be enough to open
 * it to every member. While it's off the app never asks the server about it, ignores
 * whatever the phone remembers and refuses to sign anyone up. `true` + a deploy turns it on.
 * Demo previews still work with `?feriado=abierta` (or any other demo state).
 */
export const INSCRIPCION_EN_APP: boolean = false
