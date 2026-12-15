export interface HomeNav {
  week: number
  onTrain: () => void
  onGoRecords: () => void
  onGoCuenta: () => void
  onPagar: () => void
  onProfile: () => void
  onFeriado: () => void
  /** something sits over Inicio (intro, first-run gates): hold the Telón's drop */
  covered: boolean
}
