import type { RecordedTrackPointRow } from '@/lib/recordedTrackOverviewRows'
import {
  buildOrganizedRideRecommendations,
  buildRideSegmentPlan,
  DEFAULT_RIDE_SEGMENT_COUNT,
} from '@/lib/rideSegmentCoach'

export interface RideMentorSegmentInsight {
  segment: number
  slopePct: number
  avgSpeedKmh: number
  recommendedMinKmh: number
  recommendedMaxKmh: number
  message: string
  priority: 'high' | 'medium' | 'low'
}

export interface RideMentorReport {
  stopRatio: number
  stopEvents: number
  avgDownhillSpeedKmh: number
  consistencyScore: number
  insights: RideMentorSegmentInsight[]
  summary: string
}

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v))
}

export function buildRideMentorReport(
  rows: RecordedTrackPointRow[],
  segmentsCount = DEFAULT_RIDE_SEGMENT_COUNT
): RideMentorReport {
  if (rows.length < 2) {
    return {
      stopRatio: 0,
      stopEvents: 0,
      avgDownhillSpeedKmh: 0,
      consistencyScore: 0,
      insights: [],
      summary: 'No hay suficientes puntos para analizar la bajada.',
    }
  }

  let stoppedMs = 0
  let movingMs = 0
  let stopEvents = 0
  let wasStopped = false
  let downhillSpeedSum = 0
  let downhillCount = 0

  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1]!
    const curr = rows[i]!
    const dt = curr.segmentDtMs ?? 0
    const speed = curr.speedKmh ?? 0
    if (dt <= 0) continue
    if (speed < 3) {
      stoppedMs += dt
      if (!wasStopped) stopEvents += 1
      wasStopped = true
    } else {
      movingMs += dt
      wasStopped = false
    }
    const segDist = Math.max(0, curr.segmentM)
    const prevAlt = prev.altitudeM
    const currAlt = curr.altitudeM
    const dAlt =
      prevAlt != null && currAlt != null && Number.isFinite(prevAlt) && Number.isFinite(currAlt)
        ? currAlt - prevAlt
        : 0
    const slopePct = segDist > 0 ? (dAlt / segDist) * 100 : 0
    if (slopePct < -2 && curr.speedKmh != null) {
      downhillSpeedSum += curr.speedKmh
      downhillCount += 1
    }
  }

  const plan = buildRideSegmentPlan(rows, 'mentor', segmentsCount)
  const organized = plan ? buildOrganizedRideRecommendations(plan) : null

  const insights: RideMentorSegmentInsight[] = []
  if (plan) {
    for (const s of plan.segments) {
      if (s.status === 'en_rango') continue
      insights.push({
        segment: s.index + 1,
        slopePct: s.slopePct,
        avgSpeedKmh: s.avgSpeedKmh,
        recommendedMinKmh: s.targetMinKmh,
        recommendedMaxKmh: s.targetMaxKmh,
        priority:
          s.status === 'riesgo' || s.status === 'paradas'
            ? 'high'
            : s.status === 'rapido' || s.status === 'lento'
              ? 'medium'
              : 'low',
        message: `${s.label}: ${s.recommendation_es}`,
      })
    }
  }

  if (stopEvents >= 3 || stoppedMs > 12000) {
    insights.unshift({
      segment: 0,
      slopePct: 0,
      avgSpeedKmh: 0,
      recommendedMinKmh: 0,
      recommendedMaxKmh: 0,
      priority: 'high',
      message: `Detecté ${stopEvents} paradas. Reduce microfrenadas, anticipa trazada y mantén inercia entre enlaces.`,
    })
  }

  const segmentAverages = plan?.segments.map((s) => s.avgSpeedKmh) ?? []
  const stopRatio = stoppedMs / Math.max(1, stoppedMs + movingMs)
  const avg = segmentAverages.length
    ? segmentAverages.reduce((a, b) => a + b, 0) / segmentAverages.length
    : 0
  const variance = segmentAverages.length
    ? segmentAverages.reduce((acc, s) => acc + (s - avg) * (s - avg), 0) / segmentAverages.length
    : 0
  const stdev = Math.sqrt(variance)
  const consistencyScore = Math.round(
    100 * clamp01(1 - stdev / 18) * clamp01(1 - stopRatio * 1.6)
  )
  const avgDownhillSpeedKmh = downhillCount ? downhillSpeedSum / downhillCount : 0

  return {
    stopRatio,
    stopEvents,
    avgDownhillSpeedKmh,
    consistencyScore,
    insights: insights.slice(0, 8),
    summary: organized?.globalSummary ?? 'Bajada estable.',
  }
}
