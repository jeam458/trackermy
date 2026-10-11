import {
  ROUTE_ATTEMPT_MAX_OFF_ROUTE_CEILING_M,
  ROUTE_ATTEMPT_MAX_OFF_ROUTE_M,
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
    accuracyM: number | null | undefined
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
    push(distanceToPathM, accuracyM) {
      const thresholdM = effectiveOffRouteThresholdM(accuracyM, baseMaxM)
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
