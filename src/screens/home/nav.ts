export interface HomeNav {
  week: number
  onTrain: () => void
  onGoRecords: () => void
  onGoCuenta: () => void
  onPagar: () => void
  onProfile: () => void
  onFeriado: () => void
  /** Sumar de otro día → Hoy (with the sheet open, or with the lift already added) */
  onSumar: (openSheet: boolean) => void
  /** something sits over Inicio (intro, first-run gates): hold the Telón's drop */
  covered: boolean
  /** the reglamento notice took this opening: news stay in their capsule */
  quieto: boolean
}
