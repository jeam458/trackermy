import { haversineMeters, impliedSpeedMps } from '@/lib/gpsRecordingMath'
import type { GPSPoint } from '@/services/RoutePerformanceService'

/** Puntos con tiempo para medir aproximación a meta (compatible con MapPoint). */
export type GateTimingPoint = {
  latitude: number
  longitude: number
  timestamp?: Date
  speed?: number
  /** Distancia al punto de compuerta (m), si ya se calculó. */
  distM?: number
}

/** Metadatos de desfase salida / aproximación meta al grabar un intento. */
export type RouteAttemptGateTiming = {
  /** ms desde `startRecording()` hasta cruzar el radio de salida (reloj de pared). */
  startOffsetWallMs: number
  /** ms desde `startRecording()` hasta el cruce estimado de la línea de salida (GPS). */
  startOffsetGpsMs: number
  /** Epoch ms estimado del cruce de salida (para alinear tiempos). */
  startCrossingEpochMs?: number
  /**
   * ms desde el último fix fuera del radio de meta hasta el cruce estimado en la meta:
   * interpolación distancia + velocidad en el tramo.
   */
  finishApproachMs: number | null
  /** Epoch ms estimado del cruce de meta al detener. */
  finishCrossingEpochMs?: number
}

const MIN_SPEED_MPS = 0.45
const MAX_SPEED_MPS = 42
const MAX_EXTRAP_SEC = 14

export function inferGateSpeedMps(
  prev: GateTimingPoint | null,
  curr: GateTimingPoint
): number {
  if (prev?.timestamp && curr.timestamp) {
    const impl = impliedSpeedMps(
      {
        latitude: prev.latitude,
        longitude: prev.longitude,
        timestamp: prev.timestamp,
      },
      {
        latitude: curr.latitude,
        longitude: curr.longitude,
        timestamp: curr.timestamp,
      }
    )
    if (impl != null && Number.isFinite(impl) && impl >= MIN_SPEED_MPS && impl <= MAX_SPEED_MPS) {
      return impl
    }
  }
  if (typeof curr.speed === 'number' && Number.isFinite(curr.speed) && curr.speed >= MIN_SPEED_MPS) {
    return Math.min(MAX_SPEED_MPS, curr.speed)
  }
  return MIN_SPEED_MPS
}

/**
 * Estima el instante en que el rider cruza el radio de la compuerta entre dos fixes.
 * Interpolación lineal en distancia; si el tramo es muy corto, refina con distancia/velocidad.
 */
export function interpolateGateCrossingEpochMs(
  prev: GateTimingPoint & { distM: number },
  curr: GateTimingPoint & { distM: number },
  radiusM: number
): number {
  const t0 = prev.timestamp?.getTime()
  const t1 = curr.timestamp?.getTime()
  if (t0 == null || t1 == null || t1 <= t0) {
    return t1 ?? t0 ?? Date.now()
  }

  const d0 = prev.distM
  const d1 = curr.distM
  let frac = 0.5
  if (d0 > radiusM && d1 <= radiusM && Math.abs(d0 - d1) > 0.05) {
    frac = (d0 - radiusM) / (d0 - d1)
  } else if (d1 <= radiusM && d1 > 0.05) {
    const v = inferGateSpeedMps(prev, curr)
    const dtSec = Math.min(MAX_EXTRAP_SEC, d1 / v)
    return Math.max(t0, t1 - dtSec * 1000)
  }
  frac = Math.max(0, Math.min(1, frac))
  return t0 + frac * (t1 - t0)
}

/** Si el primer fix ya está dentro del radio: retrocede distancia/velocidad hasta el borde. */
export function extrapolateStartCrossingFromInsideEpochMs(
  sample: GateTimingPoint & { distM: number },
  radiusM: number
): number {
  const t = sample.timestamp?.getTime() ?? Date.now()
  if (sample.distM <= 0.35) return t
  const v = inferGateSpeedMps(null, sample)
  const backSec = Math.min(MAX_EXTRAP_SEC, sample.distM / v)
  return t - backSec * 1000
}

export function computeStartGateOffsets(
  armedWallMs: number,
  crossingEpochMs: number
): Pick<RouteAttemptGateTiming, 'startOffsetWallMs' | 'startOffsetGpsMs' | 'startCrossingEpochMs'> {
  return {
    startOffsetWallMs: Math.max(0, crossingEpochMs - armedWallMs),
    startOffsetGpsMs: Math.max(0, crossingEpochMs - armedWallMs),
    startCrossingEpochMs: crossingEpochMs,
  }
}

export function computeFinishApproachMs(
  points: GateTimingPoint[],
  endLat: number,
  endLng: number,
  radiusM: number
): number | null {
  if (points.length < 2) return null
  let lastOutsideIdx = -1
  const dists: number[] = []
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!
    const d =
      p.distM ??
      haversineMeters(p.latitude, p.longitude, endLat, endLng)
    dists.push(d)
    if (d > radiusM) lastOutsideIdx = i
  }
  if (lastOutsideIdx < 0) return null

  const last = points[points.length - 1]!
  const out = points[lastOutsideIdx]!
  const outTs = out.timestamp?.getTime()
  const lastTs = last.timestamp?.getTime()
  if (lastTs == null || outTs == null) return null

  const dLast = dists[dists.length - 1]!
  const dPrev =
    lastOutsideIdx === points.length - 2
      ? dists[lastOutsideIdx]!
      : dists[points.length - 2]!

  let crossingEpochMs = lastTs
  if (dPrev > radiusM && dLast <= radiusM && lastOutsideIdx < points.length - 1) {
    const prev = points[points.length - 2]!
    crossingEpochMs = interpolateGateCrossingEpochMs(
      { ...prev, distM: dPrev },
      { ...last, distM: dLast },
      radiusM
    )
  } else if (dLast > 0.35 && dLast <= radiusM) {
    const v = inferGateSpeedMps(
      points.length >= 2 ? points[points.length - 2]! : null,
      last
    )
    crossingEpochMs = lastTs + Math.min(MAX_EXTRAP_SEC, dLast / v) * 1000
  }

  const span = crossingEpochMs - outTs
  return span >= 0 ? span : null
}

export function estimateFinishCrossingEpochMs(
  points: GateTimingPoint[],
  endLat: number,
  endLng: number,
  radiusM: number
): number | null {
  if (points.length < 1) return null
  const enriched = points.map((p) => ({
    ...p,
    distM:
      p.distM ?? haversineMeters(p.latitude, p.longitude, endLat, endLng),
  }))
  const last = enriched[enriched.length - 1]!
  if (last.distM! > radiusM) {
    const v = inferGateSpeedMps(enriched.length >= 2 ? enriched[enriched.length - 2]! : null, last)
    const t = last.timestamp?.getTime() ?? Date.now()
    return t + Math.min(MAX_EXTRAP_SEC, (last.distM! - radiusM) / v) * 1000
  }
  if (enriched.length >= 2) {
    const prev = enriched[enriched.length - 2]!
    if (prev.distM! > radiusM && last.distM! <= radiusM) {
      return interpolateGateCrossingEpochMs(
        { ...prev, distM: prev.distM! },
        { ...last, distM: last.distM! },
        radiusM
      )
    }
  }
  if (last.distM! <= radiusM) {
    return extrapolateStartCrossingFromInsideEpochMs(
      { ...last, distM: last.distM! },
      radiusM
    )
  }
  return last.timestamp?.getTime() ?? null
}

/**
 * Añade un punto sintético en la meta publicada con timestamp extrapolado (distancia/v)
 * para que `total_time` y velocidades medias reflejen el cierre hasta la meta exacta.
 */
export function appendExtrapolatedFinishMetaGps(
  points: GPSPoint[],
  endLat: number,
  endLng: number,
  radiusM: number
): GPSPoint[] {
  if (points.length < 1) return points
  const last = points[points.length - 1]!
  const dLast = haversineMeters(last.latitude, last.longitude, endLat, endLng)
  if (dLast <= 0.35 || dLast > radiusM * 1.35) return points

  const gatePts: GateTimingPoint[] = points.map((p) => ({
    latitude: p.latitude,
    longitude: p.longitude,
    timestamp: p.timestamp,
    speed: p.speed ?? undefined,
  }))
  const crossingMs =
    estimateFinishCrossingEpochMs(gatePts, endLat, endLng, radiusM) ??
    (() => {
      const v = inferGateSpeedMps(
        gatePts.length >= 2 ? gatePts[gatePts.length - 2]! : null,
        gatePts[gatePts.length - 1]!
      )
      const extrapSec = Math.min(MAX_EXTRAP_SEC, dLast / v)
      return last.timestamp.getTime() + extrapSec * 1000
    })()

  const nextTs = new Date(crossingMs)
  const v = inferGateSpeedMps(
    gatePts.length >= 2 ? gatePts[gatePts.length - 2]! : null,
    gatePts[gatePts.length - 1]!
  )

  return [
    ...points,
    {
      latitude: endLat,
      longitude: endLng,
      altitude: last.altitude,
      speed: v,
      timestamp: nextTs,
      accuracy: last.accuracy,
    },
  ]
}

/** Recorta el trazo al cruce de salida y alinea el primer timestamp al cruce estimado. */
export function trimGpsPointsToStartCrossing(
  points: GPSPoint[],
  crossingEpochMs: number | undefined
): GPSPoint[] {
  if (points.length < 2 || crossingEpochMs == null) return points
  const firstTs = points[0]!.timestamp.getTime()
  if (firstTs >= crossingEpochMs - 500) {
    if (Math.abs(firstTs - crossingEpochMs) < 2000) {
      const out = [...points]
      out[0] = { ...out[0]!, timestamp: new Date(crossingEpochMs) }
      return out
    }
    return points
  }
  let startIdx = 0
  for (let i = 0; i < points.length; i++) {
    if (points[i]!.timestamp.getTime() >= crossingEpochMs) {
      startIdx = i
      break
    }
  }
  const slice = points.slice(startIdx)
  if (slice.length < 2) return points
  slice[0] = { ...slice[0]!, timestamp: new Date(crossingEpochMs) }
  return slice
}
