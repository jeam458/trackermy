import {
  ROUTE_ATTEMPT_MAX_AVG_ACCURACY_M,
  ROUTE_ATTEMPT_MAX_OFF_ROUTE_CEILING_M,
  ROUTE_ATTEMPT_MAX_OFF_ROUTE_M,
  ROUTE_ATTEMPT_MAX_PLAUSIBLE_SPEED_MPS,
  ROUTE_ATTEMPT_OFF_ROUTE_SPEED_FACTOR,
  ROUTE_ATTEMPT_OFF_ROUTE_CONSECUTIVE_FIXES,
  ROUTE_ATTEMPT_START_END_RADIUS_MAX_M,
  ROUTE_ATTEMPT_START_END_RADIUS_M,
} from '@/lib/routeAttemptConstants'
import {
  cumulativeMeters,
  pathTotalMeters,
  snapToPath,
  type MapPathNode,
} from '@/lib/pathMapMatch'
import { haversineMeters } from '@/lib/gpsRecordingMath'

/** Radio efectivo partida/meta: base + fracción de CE95 (accuracy), acotado. */
export function effectiveGateRadiusM(
  accuracyM: number | null | undefined,
  baseM: number = ROUTE_ATTEMPT_START_END_RADIUS_M
): number {
  const base = Math.max(8, baseM)
  if (accuracyM == null || !Number.isFinite(accuracyM) || accuracyM <= 0) {
    return base
  }
  // Más margen con CE95 malo (bosque / cañón) sin abrir de más el fotocélula virtual.
  const inflated = base + 0.75 * Math.min(accuracyM, 35)
  return Math.min(ROUTE_ATTEMPT_START_END_RADIUS_MAX_M, Math.max(base, inflated))
}

/** Umbral perpendicular “en ruta” según precisión del fix. */
export function effectiveOffRouteThresholdM(
  accuracyM: number | null | undefined,
  baseM: number = ROUTE_ATTEMPT_MAX_OFF_ROUTE_M
): number {
  const base = Math.max(25, baseM)
  if (accuracyM == null || !Number.isFinite(accuracyM) || accuracyM <= 0) {
    return base
  }
  const inflated = base + 0.35 * Math.max(0, accuracyM - 12)
  return Math.min(ROUTE_ATTEMPT_MAX_OFF_ROUTE_CEILING_M, Math.max(base, inflated))
}

export type OffRouteTracker = {
  reset: () => void
  /** Distancia perpendicular del fix crudo a la polilínea publicada. */
  push: (
    distanceToPathM: number,
    accuracyM: number | null | undefined,
    speedMps?: number | null
  ) => { offRoute: boolean; streak: number; thresholdM: number }
}

export function createOffRouteTracker(
  baseMaxM: number = ROUTE_ATTEMPT_MAX_OFF_ROUTE_M,
  consecutiveRequired: number = ROUTE_ATTEMPT_OFF_ROUTE_CONSECUTIVE_FIXES
): OffRouteTracker {
  let streak = 0
  return {
    reset() {
      streak = 0
    },
    push(distanceToPathM, accuracyM, speedMps) {
      const thresholdM = effectiveOffRouteThresholdM(accuracyM, baseMaxM) + ROUTE_ATTEMPT_OFF_ROUTE_SPEED_FACTOR * (speedMps ?? 0)
      if (distanceToPathM > thresholdM) {
        streak += 1
      } else {
        streak = 0
      }
      return {
        offRoute: streak >= consecutiveRequired,
        streak,
        thresholdM,
      }
    },
  }
}

/** Progreso 0–1: máximo arco alcanzado sobre la polilínea (fixes crudos). */
export function maxPathProgressAlongReference(
  points: Array<{ latitude: number; longitude: number }>,
  referencePath: MapPathNode[]
): number {
  if (referencePath.length < 2 || points.length === 0) return 0
  const cum = cumulativeMeters(referencePath)
  const total = pathTotalMeters(cum)
  if (total <= 0) return 0
  let maxArc = 0
  for (const p of points) {
    const snap = snapToPath(p.latitude, p.longitude, referencePath, cum)
    if (snap) maxArc = Math.max(maxArc, snap.arclengthM)
  }
  return Math.min(1, maxArc / total)
}

export type RouteAttemptSaveValidation = {
  ok: boolean
  message?: string
  pathProgress: number
}

/** Validación final sobre puntos crudos antes de snap/HMM al guardar. */
export function validateRouteAttemptRawTrack(
  rawPoints: Array<{ latitude: number; longitude: number }>,
  referencePath: MapPathNode[],
  opts: {
    minPathProgress: number
    offRouteFlag: boolean
    maxOffRouteM: number
  }
): RouteAttemptSaveValidation {
  const pathProgress = maxPathProgressAlongReference(rawPoints, referencePath)

  if (opts.offRouteFlag) {
    return {
      ok: false,
      pathProgress,
      message: `Intento no válido: te separaste más de ${opts.maxOffRouteM} m de la ruta trazada de forma sostenida.`,
    }
  }

  if (pathProgress < opts.minPathProgress) {
    const pct = Math.round(opts.minPathProgress * 100)
    const got = Math.round(pathProgress * 100)
    return {
      ok: false,
      pathProgress,
      message: `Recorrido incompleto: solo cubriste ~${got}% de la ruta (mínimo ~${pct}% para registrar el intento).`,
    }
  }

  return { ok: true, pathProgress }
}

export type RouteAttemptPlausibility = {
  ok: boolean
  message?: string
  avgAccuracyM: number
  maxSpeedMps: number
  totalTimeSec: number
  distanceM: number
}

/**
 * Validación de plausibilidad temporal y de calidad GPS del intento.
 * Detecta tiempos imposibles, velocidades excesivas y GPS de baja calidad.
 */
export function validateRouteAttemptPlausibility(
  gpsPoints: Array<{ latitude: number; longitude: number; speed?: number | null; accuracy?: number | null; timestamp: Date }>,
  referenceDistanceM: number,
  opts: {
    maxPlausibleSpeedMps?: number
    maxAvgAccuracyM?: number
  } = {}
): RouteAttemptPlausibility {
  const maxSpeed = opts.maxPlausibleSpeedMps ?? ROUTE_ATTEMPT_MAX_PLAUSIBLE_SPEED_MPS
  const maxAcc = opts.maxAvgAccuracyM ?? ROUTE_ATTEMPT_MAX_AVG_ACCURACY_M

  if (gpsPoints.length < 2) {
    return { ok: false, message: 'Se requieren al menos 2 puntos GPS.', avgAccuracyM: 0, maxSpeedMps: 0, totalTimeSec: 0, distanceM: 0 }
  }

  // Distancia recorrida
  let distanceM = 0
  for (let i = 1; i < gpsPoints.length; i++) {
    distanceM += haversineMeters(
      gpsPoints[i - 1]!.latitude,
      gpsPoints[i - 1]!.longitude,
      gpsPoints[i]!.latitude,
      gpsPoints[i]!.longitude
    )
  }

  // Tiempo total
  const totalTimeSec =
    (gpsPoints[gpsPoints.length - 1]!.timestamp.getTime() - gpsPoints[0]!.timestamp.getTime()) / 1000

  // Velocidad máxima por tramo
  let maxSpeedMps = 0
  for (let i = 1; i < gpsPoints.length; i++) {
    const dt = (gpsPoints[i]!.timestamp.getTime() - gpsPoints[i - 1]!.timestamp.getTime()) / 1000
    if (dt > 0) {
      const d = haversineMeters(
        gpsPoints[i - 1]!.latitude,
        gpsPoints[i - 1]!.longitude,
        gpsPoints[i]!.latitude,
        gpsPoints[i]!.longitude
      )
      const v = d / dt
      if (v > maxSpeedMps) maxSpeedMps = v
    }
    if (gpsPoints[i]!.speed != null && gpsPoints[i]!.speed! > maxSpeedMps) {
      maxSpeedMps = gpsPoints[i]!.speed!
    }
  }

  // Precisión media
  const accuracies = gpsPoints.map((p) => p.accuracy).filter((a): a is number => a != null && Number.isFinite(a))
  const avgAccuracyM = accuracies.length > 0 ? accuracies.reduce((a, b) => a + b, 0) / accuracies.length : 0

  // Checks
  if (maxSpeedMps > maxSpeed) {
    return {
      ok: false,
      message: `Velocidad imposible: ${maxSpeedMps.toFixed(1)} m/s (máximo razonable ${maxSpeed} m/s).`,
      avgAccuracyM,
      maxSpeedMps,
      totalTimeSec,
      distanceM: distanceM,
    }
  }

  if (avgAccuracyM > maxAcc && accuracies.length > 0) {
    return {
      ok: false,
      message: `Calidad GPS insuficiente: precisión media ${avgAccuracyM.toFixed(0)} m (máximo ${maxAcc} m).`,
      avgAccuracyM,
      maxSpeedMps,
      totalTimeSec,
      distanceM: distanceM,
    }
  }

  // Tiempo mínimo: distancia / velocidad máxima razonable
  if (referenceDistanceM > 0 && totalTimeSec > 0) {
    const minTimeSec = referenceDistanceM / maxSpeed
    if (totalTimeSec < minTimeSec * 0.5) {
      return {
        ok: false,
        message: `Tiempo imposible: ${totalTimeSec.toFixed(0)} s para ${referenceDistanceM.toFixed(0)} m (mínimo ${minTimeSec.toFixed(0)} s).`,
        avgAccuracyM,
        maxSpeedMps,
        totalTimeSec,
        distanceM: distanceM,
      }
    }
  }

  return { ok: true, avgAccuracyM, maxSpeedMps, totalTimeSec, distanceM: distanceM }
}
