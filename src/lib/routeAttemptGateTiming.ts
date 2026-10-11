import { haversineMeters, impliedSpeedMps } from '@/lib/gpsRecordingMath'
import {
  ROUTE_ATTEMPT_FAIR_FINISH_LOOKAHEAD_MAX_SEC,
  ROUTE_ATTEMPT_FAIR_START_LOOKBACK_MAX_SEC,
} from '@/lib/routeAttemptConstants'
import {
  activeSegmentDurationSec,
  type RecordingPauseInterval,
} from '@/lib/recordingPauseIntervals'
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

/** Si el primer fix ya está dentro del radio: retrocede distancia/velocidad hasta el borde (acotado). */
export function extrapolateStartCrossingFromInsideEpochMs(
  sample: GateTimingPoint & { distM: number },
  radiusM: number
): number {
  const t = sample.timestamp?.getTime() ?? Date.now()
  if (sample.distM <= 0.35) return t
  const v = inferGateSpeedMps(null, sample)
  const backSec = Math.min(
    ROUTE_ATTEMPT_FAIR_START_LOOKBACK_MAX_SEC,
    Math.min(MAX_EXTRAP_SEC, sample.distM / v)
  )
  return t - backSec * 1000
}

/**
 * Offsets de salida justos para downhill:
 * - Si cruzas la línea después de armar → ese instante (ms).
 * - Si el GPS te “pone” dentro y extrapolá atrás → como mucho 2.5 s antes del armado;
 *   nunca un lookback largo que regale tiempo en el ranking.
 */
export function computeStartGateOffsets(
  armedWallMs: number,
  crossingEpochMs: number
): Pick<RouteAttemptGateTiming, 'startOffsetWallMs' | 'startOffsetGpsMs' | 'startCrossingEpochMs'> {
  const earliestFair = armedWallMs - ROUTE_ATTEMPT_FAIR_START_LOOKBACK_MAX_SEC * 1000
  let clamped = crossingEpochMs
  if (crossingEpochMs < earliestFair) {
    // Ruido / ya dentro del cajón: el cronómetro oficial arranca al armar.
    clamped = armedWallMs
  } else if (crossingEpochMs < armedWallMs) {
    // Lookback corto permitido (estabas entrando al radio al pulsar Play).
    clamped = crossingEpochMs
  }
  return {
    startOffsetWallMs: Math.max(0, clamped - armedWallMs),
    startOffsetGpsMs: Math.max(0, clamped - armedWallMs),
    startCrossingEpochMs: clamped,
  }
}

/**
 * Tiempo oficial de carrera (s) con precisión de milisegundos:
 * cruce estimado de salida → cruce estimado de meta, menos pausas manuales.
 */
export function computeOfficialRaceTimeSec(
  startCrossingEpochMs: number,
  finishCrossingEpochMs: number,
  pauseIntervals: RecordingPauseInterval[] = []
): number {
  if (
    !Number.isFinite(startCrossingEpochMs) ||
    !Number.isFinite(finishCrossingEpochMs) ||
    finishCrossingEpochMs <= startCrossingEpochMs
  ) {
    return 0
  }
  const sec = activeSegmentDurationSec(
    startCrossingEpochMs,
    finishCrossingEpochMs,
    pauseIntervals
  )
  return Math.round(sec * 1000) / 1000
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
    // Dentro del radio: no inventar más de FAIR_FINISH_LOOKAHEAD hacia el fotocélula.
    crossingEpochMs =
      lastTs +
      Math.min(ROUTE_ATTEMPT_FAIR_FINISH_LOOKAHEAD_MAX_SEC, Math.min(MAX_EXTRAP_SEC, dLast / v)) *
        1000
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
  const tLast = last.timestamp?.getTime() ?? Date.now()
  if (last.distM! > radiusM) {
    const v = inferGateSpeedMps(enriched.length >= 2 ? enriched[enriched.length - 2]! : null, last)
    // Aún fuera: anticipar el cruce como máximo FAIR_FINISH_LOOKAHEAD (no 14 s).
    return (
      tLast +
      Math.min(
        ROUTE_ATTEMPT_FAIR_FINISH_LOOKAHEAD_MAX_SEC,
        Math.min(MAX_EXTRAP_SEC, (last.distM! - radiusM) / v)
      ) *
        1000
    )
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
    // Ya dentro: retroceso acotado al borde (simétrico a la salida).
    const v = inferGateSpeedMps(enriched.length >= 2 ? enriched[enriched.length - 2]! : null, last)
    if (last.distM! <= 0.35) return tLast
    const backSec = Math.min(
      ROUTE_ATTEMPT_FAIR_FINISH_LOOKAHEAD_MAX_SEC,
      Math.min(MAX_EXTRAP_SEC, last.distM! / v)
    )
    return tLast - backSec * 1000
  }
  return tLast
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
      const extrapSec = Math.min(
        ROUTE_ATTEMPT_FAIR_FINISH_LOOKAHEAD_MAX_SEC,
        Math.min(MAX_EXTRAP_SEC, dLast / v)
      )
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

/** Recorta al cruce de meta estimado (tiempo oficial de carrera). */
export function trimGpsPointsToFinishCrossing(
  points: GPSPoint[],
  finishCrossingEpochMs: number | undefined
): GPSPoint[] {
  if (points.length < 2 || finishCrossingEpochMs == null) return points
  const lastTs = points[points.length - 1]!.timestamp.getTime()
  if (lastTs <= finishCrossingEpochMs + 500) {
    const out = [...points]
    out[out.length - 1] = { ...out[out.length - 1]!, timestamp: new Date(finishCrossingEpochMs) }
    return out
  }
  let endIdx = points.length - 1
  for (let i = points.length - 1; i >= 0; i--) {
    if (points[i]!.timestamp.getTime() <= finishCrossingEpochMs) {
      endIdx = i
      break
    }
  }
  const slice = points.slice(0, endIdx + 1)
  if (slice.length < 2) return points
  slice[slice.length - 1] = {
    ...slice[slice.length - 1]!,
    timestamp: new Date(finishCrossingEpochMs),
  }
  return slice
}
