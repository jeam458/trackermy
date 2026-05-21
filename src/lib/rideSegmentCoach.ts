import type { RecordedTrackPointRow } from '@/lib/recordedTrackOverviewRows'
import { buildDetailedRideSegments, type DetailedRideSegment } from '@/lib/recordedTrackSegments'
import { COACH_KNOWLEDGE_NODES } from '@/lib/guide-ai/coachKnowledgeTree'
import type { CoachKnowledgeNode } from '@/lib/guide-ai/coachKnowledgeTree.types'

export const DEFAULT_RIDE_SEGMENT_COUNT = 6

export type SegmentCoachStatus = 'en_rango' | 'lento' | 'rapido' | 'riesgo' | 'paradas'

export type SegmentEvidenceRef = {
  nodeId: string
  title_es: string
  citation_label_es: string
  strength: CoachKnowledgeNode['evidence']['strength']
  practice_cue_es: string | null
}

export type RideSegmentCoachEntry = {
  index: number
  label: string
  startDistanceM: number
  endDistanceM: number
  startSec: number
  endSec: number
  distanceM: number
  slopePct: number
  elevationDeltaM: number
  avgSpeedKmh: number
  maxSpeedKmh: number
  targetMinKmh: number
  targetMaxKmh: number
  safeMaxKmh: number
  segmentTimeSec: number
  status: SegmentCoachStatus
  diagnosis_es: string
  narration_es: string
  recommendation_es: string
  evidence: SegmentEvidenceRef
  coaching_lens: 'linea_freno' | 'ritmo_desnivel' | 'postura_manos' | 'habitos_constancia'
}

export type RideSegmentPlan = {
  attemptId: string
  segmentCount: number
  totalDistanceM: number
  totalTimeSec: number
  segments: RideSegmentCoachEntry[]
}

export type OrganizedRideRecommendations = {
  globalSummary: string
  priorities: string[]
  sessionPlan: string[]
  bySegment: Array<{
    index: number
    label: string
    status: SegmentCoachStatus
    diagnosis_es: string
    recommendation_es: string
    evidence: SegmentEvidenceRef
  }>
}

function segmentTimeBounds(
  rows: RecordedTrackPointRow[],
  seg: DetailedRideSegment
): { startSec: number; endSec: number } {
  let startSec = 0
  let endSec = 0
  for (const r of rows) {
    if (r.cumDistanceM >= seg.startDistanceM - 0.05 && r.timeOffsetSec != null) {
      startSec = r.timeOffsetSec
      break
    }
  }
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]!
    if (r.cumDistanceM <= seg.endDistanceM + 0.05 && r.timeOffsetSec != null) {
      endSec = r.timeOffsetSec
      break
    }
  }
  if (endSec < startSec) endSec = startSec
  return { startSec, endSec }
}

function countStopsInSegment(rows: RecordedTrackPointRow[], seg: DetailedRideSegment): number {
  let stops = 0
  let wasStopped = false
  for (const r of rows) {
    if (r.cumDistanceM < seg.startDistanceM - 0.05 || r.cumDistanceM > seg.endDistanceM + 0.05) continue
    const slow = (r.speedKmh ?? 0) < 3
    if (slow && !wasStopped) {
      stops += 1
      wasStopped = true
    } else if (!slow) {
      wasStopped = false
    }
  }
  return stops
}

function classifySegment(
  seg: DetailedRideSegment,
  stopCount: number
): SegmentCoachStatus {
  if (stopCount >= 2) return 'paradas'
  if (seg.maxSpeedKmh > seg.safeMaxKmh + 2) return 'riesgo'
  if (seg.avgSpeedKmh > seg.targetMaxKmh + 4) return 'rapido'
  if (seg.avgSpeedKmh < seg.targetMinKmh - 2) return 'lento'
  return 'en_rango'
}

function lensForSegment(seg: DetailedRideSegment, status: SegmentCoachStatus): RideSegmentCoachEntry['coaching_lens'] {
  if (status === 'paradas' || status === 'lento') return 'linea_freno'
  if (status === 'riesgo' || status === 'rapido') return 'ritmo_desnivel'
  if (seg.slopePct > -3) return 'postura_manos'
  if (Math.abs(seg.slopePct) >= 10) return 'ritmo_desnivel'
  return 'linea_freno'
}

function pickEvidenceNode(
  lens: RideSegmentCoachEntry['coaching_lens'],
  status: SegmentCoachStatus
): CoachKnowledgeNode {
  const tag = lens
  const pool = COACH_KNOWLEDGE_NODES.filter((n) => n.tags.includes(tag) || n.tags.includes('attempt_stats'))
  const preferIds: string[] =
    status === 'riesgo' || status === 'rapido'
      ? ['gdh.seguridad.margen', 'gdh.linea.freno_progresivo', 'gdh.ritmo.pendiente_velocidad']
      : status === 'lento' || status === 'paradas'
        ? ['gdh.linea.anticipacion_visual', 'gdh.linea.freno_progresivo', 'gdh.habitos.un_habito_por_sesion']
        : ['gdh.postura.manos_pies', 'gdh.linea.anticipacion_visual', 'gdh.ritmo.pendiente_velocidad']

  for (const id of preferIds) {
    const hit = pool.find((n) => n.id === id)
    if (hit) return hit
  }
  const leaf = pool.filter((n) => n.level >= 2)
  return leaf[0] ?? pool[0] ?? COACH_KNOWLEDGE_NODES[0]!
}

function toEvidenceRef(node: CoachKnowledgeNode): SegmentEvidenceRef {
  return {
    nodeId: node.id,
    title_es: node.title_es,
    citation_label_es: node.evidence.citation_label_es,
    strength: node.evidence.strength,
    practice_cue_es: node.practice_cues_es[0] ?? null,
  }
}

function diagnosisForSegment(
  seg: DetailedRideSegment,
  status: SegmentCoachStatus,
  stopCount: number
): string {
  const km = (seg.startDistanceM / 1000).toFixed(2)
  const kmEnd = (seg.endDistanceM / 1000).toFixed(2)
  const slope = seg.slopePct.toFixed(1)
  const base = `Tramo ${seg.index + 1} (${km}–${kmEnd} km, pendiente ${slope}%): media ${seg.avgSpeedKmh.toFixed(1)} km/h, pico ${seg.maxSpeedKmh.toFixed(1)} km/h.`
  switch (status) {
    case 'riesgo':
      return `${base} El pico supera el margen seguro estimado (${seg.safeMaxKmh} km/h) para esta pendiente.`
    case 'rapido':
      return `${base} Ritmo por encima del rango objetivo ${seg.targetMinKmh}–${seg.targetMaxKmh} km/h.`
    case 'lento':
      return `${base} Por debajo del rango objetivo; suele indicar freno de más, línea cerrada o tramo técnico.`
    case 'paradas':
      return `${base} ${stopCount} micro-parada(s); perdés inercia entre enlaces.`
    default:
      return `${base} Velocidad alineada al tramo.`
  }
}

function recommendationForSegment(
  seg: DetailedRideSegment,
  status: SegmentCoachStatus,
  evidence: SegmentEvidenceRef
): string {
  const cue = evidence.practice_cue_es ? ` ${evidence.practice_cue_es}` : ''
  switch (status) {
    case 'riesgo':
      return `Antes del próximo pliegue: un bloque de freno claro, entrada más ancha y salida mirando referencia lejana.${cue}`
    case 'rapido':
      return `Recalibrá entrada: objetivo ${seg.targetMinKmh}–${seg.targetMaxKmh} km/h en esta pendiente; priorizá lectura antes que acelerar.${cue}`
    case 'lento':
      return `Si hay grip y visibilidad, soltá freno en recto corto y mirá la salida de la curva; evitá frenar dentro del ápice.${cue}`
    case 'paradas':
      return `Enlazá curvas: un gesto de freno antes del pliegue y rodá entre nodos sin pinzar.${cue}`
    default:
      return `Mantené este ritmo; repetí la misma intención de línea en el tramo siguiente.${cue}`
  }
}

function narrationForReplay(entry: RideSegmentCoachEntry, segmentCount: number): string {
  const phase =
    entry.index === 0 ? 'Apertura' : entry.index >= segmentCount - 1 ? 'Cierre' : 'Tramo'
  return `${phase} ${entry.label}: ${entry.diagnosis_es.split('.')[0]}. ${entry.recommendation_es}`.slice(0, 220)
}

export function buildRideSegmentPlan(
  rows: RecordedTrackPointRow[],
  attemptId: string,
  segmentCount = DEFAULT_RIDE_SEGMENT_COUNT
): RideSegmentPlan | null {
  if (rows.length < 2) return null
  const detailed = buildDetailedRideSegments(rows, segmentCount)
  if (!detailed.length) return null

  const totalDistanceM = rows[rows.length - 1]!.cumDistanceM
  const lastTime = rows[rows.length - 1]!.timeOffsetSec ?? 0

  const segments: RideSegmentCoachEntry[] = detailed.map((seg) => {
    const { startSec, endSec } = segmentTimeBounds(rows, seg)
    const stops = countStopsInSegment(rows, seg)
    const status = classifySegment(seg, stops)
    const coaching_lens = lensForSegment(seg, status)
    const evidenceNode = pickEvidenceNode(coaching_lens, status)
    const evidence = toEvidenceRef(evidenceNode)
    const diagnosis_es = diagnosisForSegment(seg, status, stops)
    const recommendation_es = recommendationForSegment(seg, status, evidence)
    const entry: RideSegmentCoachEntry = {
      index: seg.index,
      label: `T${seg.index + 1}`,
      startDistanceM: seg.startDistanceM,
      endDistanceM: seg.endDistanceM,
      startSec,
      endSec: Math.max(endSec, startSec + 0.5),
      distanceM: seg.distanceM,
      slopePct: seg.slopePct,
      elevationDeltaM: seg.elevationDeltaM,
      avgSpeedKmh: seg.avgSpeedKmh,
      maxSpeedKmh: seg.maxSpeedKmh,
      targetMinKmh: seg.targetMinKmh,
      targetMaxKmh: seg.targetMaxKmh,
      safeMaxKmh: seg.safeMaxKmh,
      segmentTimeSec: seg.segmentTimeSec,
      status,
      diagnosis_es,
      recommendation_es,
      evidence,
      coaching_lens,
      narration_es: '',
    }
    entry.narration_es = narrationForReplay(entry, detailed.length)
    return entry
  })

  return {
    attemptId,
    segmentCount: segments.length,
    totalDistanceM,
    totalTimeSec: lastTime,
    segments,
  }
}

export function segmentIndexAtElapsed(plan: RideSegmentPlan, elapsedSec: number): number {
  for (const s of plan.segments) {
    if (elapsedSec >= s.startSec && elapsedSec < s.endSec) return s.index
  }
  const last = plan.segments[plan.segments.length - 1]
  return last?.index ?? 0
}

export function segmentEntryAtElapsed(
  plan: RideSegmentPlan,
  elapsedSec: number
): RideSegmentCoachEntry | null {
  const idx = segmentIndexAtElapsed(plan, elapsedSec)
  return plan.segments.find((s) => s.index === idx) ?? null
}

export function buildOrganizedRideRecommendations(plan: RideSegmentPlan): OrganizedRideRecommendations {
  const risky = plan.segments.filter((s) => s.status === 'riesgo' || s.status === 'rapido')
  const slow = plan.segments.filter((s) => s.status === 'lento' || s.status === 'paradas')
  const ok = plan.segments.filter((s) => s.status === 'en_rango')

  let globalSummary = 'Bajada equilibrada: la mayoría de tramos están en rango.'
  if (risky.length >= 2) {
    globalSummary = 'Hay varios tramos con exceso de velocidad; priorizá margen y un solo frenaje por curva.'
  } else if (slow.length >= 2) {
    globalSummary = 'Perdés tiempo en tramos lentos o con paradas; trabajá fluidez y anticipación visual.'
  } else if (risky.length === 1) {
    globalSummary = 'Un tramo concentró el riesgo de velocidad; el resto puede optimizarse con línea.'
  }

  const priorities: string[] = []
  for (const s of risky.slice(0, 2)) {
    priorities.push(`${s.label}: reducir pico (${s.maxSpeedKmh.toFixed(0)} km/h) con entrada ancha y freno previo al pliegue.`)
  }
  for (const s of slow.slice(0, 2)) {
    if (priorities.length >= 3) break
    priorities.push(`${s.label}: ganar fluidez (${s.avgSpeedKmh.toFixed(0)} km/h media) soltando microfrenos.`)
  }
  if (!priorities.length && ok.length) {
    priorities.push('Mantené el ritmo actual; el siguiente salto viene de repetir la misma línea con menos correcciones.')
  }

  const sessionPlan = [
    'Elegí un solo foco por salida (mirada, un dedo de freno o salida ancha).',
    risky.length
      ? `Repetí en bici los tramos ${risky.map((s) => s.label).join(', ')} a velocidad objetivo, no al pico.`
      : 'Grabá otra bajada comparando solo el tramo más lento vs esta referencia.',
    'Revisá neumáticos y presiones si el grip limitó velocidad en tramos técnicos.',
  ]

  return {
    globalSummary,
    priorities: priorities.slice(0, 4),
    sessionPlan: sessionPlan.slice(0, 3),
    bySegment: plan.segments.map((s) => ({
      index: s.index,
      label: s.label,
      status: s.status,
      diagnosis_es: s.diagnosis_es,
      recommendation_es: s.recommendation_es,
      evidence: s.evidence,
    })),
  }
}

/** Título corto para coach en replay al entrar a un tramo. */
export function replayCoachTitleForSegment(entry: RideSegmentCoachEntry): string {
  switch (entry.status) {
    case 'riesgo':
      return `${entry.label} · margen y freno`
    case 'rapido':
      return `${entry.label} · ritmo alto`
    case 'lento':
      return `${entry.label} · fluidez`
    case 'paradas':
      return `${entry.label} · sin parar`
    default:
      return `${entry.label} · en rango`
  }
}
