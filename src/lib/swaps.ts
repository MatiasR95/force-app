import type { MovementPattern } from './types'

// "Cambiar ejercicio": same-stimulus alternatives, best first. Names are written the way
// FORCE coaches write them and each one is recognised by pickMove (exerciseMotion.ts), so
// the swapped lift still gets the right animation. Order inside a list: same movement with
// another implement first, then nearby movements, then an easier regression last.

const deburr = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

// First match wins, so specific families come before the generic ones.
const FAMILIES: Array<[RegExp, string[]]> = [
  // legs
  [/bulgar|split squat|sentadilla dividida/, ['Estocadas con Mancuernas', 'Sentadilla Goblet', 'Subidas al Cajón con Mancuernas', 'Estocadas Caminando', 'Prensa de Piernas', 'Sentadilla con Barra']],
  [/estocada|zancada|desplante|lunge/, ['Sentadilla Búlgara', 'Estocadas con Mancuernas', 'Subidas al Cajón con Mancuernas', 'Sentadilla Goblet', 'Prensa de Piernas', 'Estocadas Caminando']],
  [/subida|step ?up|escalon/, ['Estocadas con Mancuernas', 'Sentadilla Búlgara', 'Sentadilla Goblet', 'Prensa de Piernas', 'Estocadas Caminando']],
  [/prensa|leg press|hack/, ['Sentadilla Goblet', 'Sentadilla con Barra', 'Sentadilla Búlgara', 'Extensión de Cuádriceps', 'Estocadas con Mancuernas', 'Sentadilla Frontal']],
  [/frontal|front squat|zercher/, ['Sentadilla Goblet', 'Sentadilla con Barra', 'Prensa de Piernas', 'Sentadilla Búlgara', 'Estocadas con Mancuernas']],
  [/goblet|sentadilla.*(mancuerna|kettlebell|pesa rusa)/, ['Sentadilla Frontal', 'Sentadilla con Barra', 'Prensa de Piernas', 'Sentadilla Búlgara', 'Estocadas con Mancuernas']],
  [/sentadilla|squat/, ['Sentadilla Frontal', 'Prensa de Piernas', 'Sentadilla Goblet', 'Sentadilla Búlgara', 'Estocadas con Mancuernas', 'Subidas al Cajón con Mancuernas']],
  [/rumano|romanian|\brdl\b|stiff|buenos dias|good ?morning/, ['Peso Muerto Rumano con Mancuernas', 'Peso Muerto Rumano con Kettlebell', 'Curl Femoral Sentado', 'Hip Thrust', 'Buenos Días con Barra']],
  [/sumo|peso muerto|deadlift|\bhex\b/, ['Peso Muerto Rumano', 'Peso Muerto con Trap Bar', 'Peso Muerto Sumo', 'Hip Thrust', 'Peso Muerto con Kettlebell', 'Remo con Barra']],
  [/hip ?thrust|puente|glute ?bridge|empuje de cadera/, ['Puente de Glúteos con Barra', 'Hip Thrust con Mancuerna', 'Patada de Glúteo en Polea', 'Peso Muerto Rumano', 'Puente de Glúteos']],
  [/isquio|femoral|leg curl|nordic/, ['Curl Femoral Sentado', 'Curl Femoral Acostado', 'Peso Muerto Rumano', 'Hip Thrust', 'Puente de Glúteos con Pelota']],
  [/cuadricep|sillon|leg ext/, ['Sentadilla Goblet', 'Prensa de Piernas', 'Sentadilla Búlgara', 'Estocadas con Mancuernas']],
  [/gemelo|pantorrilla|calf|soleo/, ['Elevación de Talones Sentado', 'Elevación de Talones de Pie', 'Elevación de Talones en Prensa', 'Elevación de Talones a Una Pierna']],
  [/swing/, ['Peso Muerto Rumano con Kettlebell', 'Hip Thrust', 'Peso Muerto Rumano con Mancuernas', 'Buenos Días con Barra']],
  // push
  [/flexion|push ?up|lagartija/, ['Press Banca con Mancuernas', 'Press Banca', 'Press Inclinado con Mancuernas', 'Press en Máquina', 'Fondos en Paralelas']],
  [/fondo|\bdips?\b|paralela/, ['Press Banca con Mancuernas', 'Press Cerrado en Banca', 'Extensión de Tríceps en Polea', 'Flexiones de Brazos', 'Fondos en Banco']],
  [/inclinad|incline/, ['Press Inclinado con Mancuernas', 'Press Inclinado con Barra', 'Press en Máquina', 'Press Banca con Mancuernas', 'Flexiones de Brazos']],
  [/militar|overhead|hombros?\b|arnold|kodama|push ?press/, ['Press Militar con Mancuernas', 'Press de Hombros en Máquina', 'Press Militar con Barra', 'Press Arnold', 'Elevaciones Laterales', 'Flexiones de Brazos']],
  [/elevacion(es)? lateral|lateral raise|vuelo lateral/, ['Elevaciones Laterales en Polea', 'Elevaciones Laterales con Mancuernas', 'Press Arnold', 'Pájaros con Mancuernas']],
  [/apertura|\bfly\b|mariposa|pec ?deck|cruce/, ['Aperturas con Mancuernas', 'Cruce de Poleas', 'Pec Deck', 'Press Banca con Mancuernas', 'Flexiones de Brazos']],
  [/press|banca|bench|pecho/, ['Press Banca con Mancuernas', 'Press Inclinado con Mancuernas', 'Press en Máquina', 'Fondos en Paralelas', 'Aperturas con Mancuernas', 'Flexiones de Brazos']],
  [/tricep|frances|pushdown|tras ?nuca|rompecraneo|skull/, ['Extensión de Tríceps en Polea', 'Press Francés con Mancuernas', 'Tríceps Tras Nuca con Mancuerna', 'Fondos en Banco', 'Press Cerrado en Banca']],
  // pull
  [/dominada|pull ?up|chin ?up/, ['Jalón al Pecho', 'Jalón al Pecho Agarre Neutro', 'Dominadas con Banda', 'Remo en Polea Sentado', 'Remo con Mancuerna']],
  [/jalon|pull ?down/, ['Dominadas', 'Jalón al Pecho Agarre Neutro', 'Dominadas con Banda', 'Remo en Polea Sentado', 'Pullover en Polea']],
  [/face ?pull|traccion|remo alto|pajaro|reverse fly|vuelo posterior/, ['Pájaros con Mancuernas', 'Face Pull con Banda', 'Pec Deck Invertido', 'Remo Alto en Polea', 'Remo Invertido']],
  [/polea|cable|sentad.*remo|remo.*sentad/, ['Remo con Mancuerna', 'Remo en Máquina', 'Remo con Barra', 'Remo Invertido', 'Jalón al Pecho']],
  [/1 ?brazo|un brazo|unilateral|serrucho|remo.*mancuerna/, ['Remo en Polea Sentado', 'Remo en Máquina', 'Remo con Barra', 'Remo Apoyado en Banco', 'Jalón al Pecho']],
  [/remo|\brow\b/, ['Remo con Mancuerna', 'Remo en Polea Sentado', 'Remo en Máquina', 'Remo Apoyado en Banco', 'Remo Invertido', 'Jalón al Pecho']],
  [/curl|bicep|martillo/, ['Curl de Bíceps con Mancuernas', 'Curl con Barra', 'Curl Martillo', 'Curl en Polea', 'Curl Inclinado con Mancuernas']],
  // core
  [/plancha|plank|isometri/, ['Plancha Lateral', 'Bicho Muerto', 'Pallof Press', 'Rueda Abdominal', 'Bird Dog']],
  [/pall ?off|rotacion|twist|oblicuo|russian/, ['Pallof Press', 'Giros Rusos', 'Leñador en Polea', 'Plancha Lateral', 'Bicho Muerto']],
  [/abdominal|crunch|elevacion(es)? de piernas|leg raise|\babs?\b|rueda|rollout|core/, ['Crunch en Polea', 'Elevación de Piernas', 'Rueda Abdominal', 'Plancha', 'Bicho Muerto', 'Abdominales Bicicleta']],
  // carries
  [/granjero|farmer|maleta|suitcase|caminata|carry/, ['Caminata del Granjero', 'Caminata de Maleta', 'Caminata con Kettlebell Arriba', 'Plancha', 'Pallof Press']],
]

const BY_PATTERN: Record<MovementPattern, string[]> = {
  squat: ['Sentadilla Goblet', 'Prensa de Piernas', 'Sentadilla Búlgara', 'Estocadas con Mancuernas', 'Subidas al Cajón con Mancuernas'],
  hinge: ['Peso Muerto Rumano', 'Hip Thrust', 'Curl Femoral Sentado', 'Peso Muerto con Kettlebell', 'Buenos Días con Barra'],
  push: ['Press Banca con Mancuernas', 'Press Inclinado con Mancuernas', 'Press Militar con Mancuernas', 'Press en Máquina', 'Flexiones de Brazos'],
  pull: ['Remo con Mancuerna', 'Jalón al Pecho', 'Remo en Polea Sentado', 'Remo en Máquina', 'Pájaros con Mancuernas'],
  core: ['Plancha', 'Bicho Muerto', 'Pallof Press', 'Crunch en Polea', 'Plancha Lateral'],
  carry: ['Caminata del Granjero', 'Caminata de Maleta', 'Plancha', 'Pallof Press', 'Remo con Mancuerna'],
  other: ['Sentadilla Goblet', 'Peso Muerto Rumano', 'Press Banca con Mancuernas', 'Remo con Mancuerna', 'Plancha'],
}

/** 4–6 sensible same-stimulus alternatives for this exercise, best first, written the way FORCE coaches name exercises in their sheets (rioplatense Spanish, e.g. "Sentadilla Goblet", "Remo con Mancuerna", "Press Banca con Mancuernas", "Hip Thrust", "Jalón al Pecho"). Never returns the exercise itself. */
export function swapOptions(name: string, pattern: MovementPattern): string[] {
  const self = deburr(name)
  const fam = FAMILIES.find(([re]) => re.test(self))?.[1] ?? BY_PATTERN[pattern] ?? BY_PATTERN.other
  const seen = new Set<string>()
  const out: string[] = []
  // pattern list tops up families that end up short after removing the lift itself
  for (const opt of [...fam, ...(BY_PATTERN[pattern] ?? [])]) {
    const k = deburr(opt)
    if (k === self || seen.has(k)) continue
    seen.add(k)
    out.push(opt)
    if (out.length === 6) break
  }
  return out
}
