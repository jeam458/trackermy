/**
 * Validación vectorial de punta a punta sobre la polilínea publicada:
 * corredor lateral + avance along-track + cobertura por bins + saltos ilegales.
 */

import {
  ROUTE_ATTEMPT_ALONG_MISALIGN_CONSECUTIVE_FIXES,
  ROUTE_ATTEMPT_ALONG_MISALIGN_MIN_SPEED_MPS,
  ROUTE_ATTEMPT_COVERAGE_BIN_M,
  ROUTE_ATTEMPT_ILLEGAL_JUMP_CONSECUTIVE_FIXES,
  ROUTE_ATTEMPT_MAX_ARCLENGTH_JUMP_M,
  ROUTE_ATTEMPT_MAX_OFF_ROUTE_M,
  ROUTE_ATTEMPT_OFF_ROUTE_CONSECUTIVE_FIXES,
} from '@/lib/routeAttemptConstants'
import {
  haversineMeters,
  initialBearingDegrees,
  smallestBearingDiffDegrees,
} from '@/lib/gpsRecordingMath'
import {
  cumulativeMeters,
  pathTotalMeters,
  snapToPath,
  type MapPathNode,
} from '@/lib/pathMapMatch'
import { effectiveOffRouteThresholdM } from '@/lib/routeAttemptValidation'

export type RouteVectorPushResult = {
  offRoute: boolean
  illegalJump: boolean
  coverage01: number
  alongProgress01: number
  distanceToPathM: number
  arclengthM: number
  thresholdM: number
}

export type RideRouteVectorTracker = {
  reset: () => void
  /** Cobertura actual 0–1 (bins visitados / totales). */
  getCoverage01: () => number
  push: (sample: {
    latitude: number
    longitude: number
    accuracyM?: number | null
    speedMps?: number | null
    /** Solo tras cruzar salida se acumulan rachas de abort. */
    startGateCrossed: boolean
  }) => RouteVectorPushResult | null
}

function pathTangentBearingDeg(
  path: MapPathNode[],
  segmentIndex: number
): number | null {
  if (segmentIndex < 0 || segmentIndex >= path.length - 1) return null
  const a = path[segmentIndex]!
  const b = path[segmentIndex + 1]!
  return initialBearingDegrees(a.latitude, a.longitude, b.latitude, b.longitude)
}

function binCountForLength(totalM: number, binM: number): number {
  if (!(totalM > 0) || !(binM > 0)) return 1
  return Math.max(1, Math.ceil(totalM / binM))
}

/**
 * Crea un tracker ligado a una polilínea de referencia (ruta publicada).
 */
export function createRideRouteVectorTracker(
  referencePath: MapPathNode[],
  opts?: {
    binM?: number
    maxJumpM?: number
    baseOffRouteM?: number
  }
): RideRouteVectorTracker {
  const binM = opts?.binM ?? ROUTE_ATTEMPT_COVERAGE_BIN_M
  const maxJumpM = opts?.maxJumpM ?? ROUTE_ATTEMPT_MAX_ARCLENGTH_JUMP_M
  const baseOffRouteM = opts?.baseOffRouteM ?? ROUTE_ATTEMPT_MAX_OFF_ROUTE_M

  let cum = cumulativeMeters(referencePath)
  let totalM = pathTotalMeters(cum)
  let nBins = binCountForLength(totalM, binM)
  let visited = new Uint8Array(nBins)

  let lastArclengthM: number | null = null
  let lastLat: number | null = null
  let lastLng: number | null = null

  let offStreak = 0
  let jumpStreak = 0
  let misalignStreak = 0

  function rebindIfNeeded(path: MapPathNode[]) {
    // path is fixed at construction; kept for clarity if reset re-inits
    void path
  }

  function coverage01(): number {
    if (nBins <= 0) return 0
    let hit = 0
    for (let i = 0; i < nBins; i++) if (visited[i]) hit += 1
    return hit / nBins
  }

  function markBin(arclengthM: number) {
    if (totalM <= 0) return
    const idx = Math.min(nBins - 1, Math.max(0, Math.floor(arclengthM / binM)))
    visited[idx] = 1
  }

  return {
    reset() {
      cum = cumulativeMeters(referencePath)
      totalM = pathTotalMeters(cum)
      nBins = binCountForLength(totalM, binM)
      visited = new Uint8Array(nBins)
      lastArclengthM = null
      lastLat = null
      lastLng = null
      offStreak = 0
      jumpStreak = 0
      misalignStreak = 0
      rebindIfNeeded(referencePath)
    },

    getCoverage01: coverage01,

    push(sample) {
      if (referencePath.length < 2 || cum.length !== referencePath.length) return null

      const snap = snapToPath(sample.latitude, sample.longitude, referencePath, cum)
      if (!snap) return null

      const thresholdM = effectiveOffRouteThresholdM(sample.accuracyM, baseOffRouteM)
      const inCorridor = snap.distanceToPathM <= thresholdM

      if (inCorridor) {
        markBin(snap.arclengthM)
        offStreak = 0
      } else if (sample.startGateCrossed) {
        offStreak += 1
      }

      let illegalJumpNow = false
      if (lastArclengthM != null && sample.startGateCrossed) {
        const dArc = snap.arclengthM - lastArclengthM
        // Solo saltos hacia adelante enormes (atajo); retrocesos cortos de trail OK.
        if (dArc > maxJumpM) {
          illegalJumpNow = true
          jumpStreak += 1
        } else {
          jumpStreak = 0
        }
      }

      // Alineación along-track (suave): movimiento vs tangente de pista.
      if (
        sample.startGateCrossed &&
        lastLat != null &&
        lastLng != null &&
        inCorridor
      ) {
        const moveM = haversineMeters(lastLat, lastLng, sample.latitude, sample.longitude)
        const speed =
          sample.speedMps != null && Number.isFinite(sample.speedMps)
            ? sample.speedMps
            : null
        const fastEnough =
          (speed != null && speed >= ROUTE_ATTEMPT_ALONG_MISALIGN_MIN_SPEED_MPS) ||
          moveM >= ROUTE_ATTEMPT_ALONG_MISALIGN_MIN_SPEED_MPS * 0.85

        if (fastEnough && moveM >= 1.2) {
          const moveBr = initialBearingDegrees(
            lastLat,
            lastLng,
            sample.latitude,
            sample.longitude
          )
          const pathBr = pathTangentBearingDeg(referencePath, snap.segmentIndex)
          if (pathBr != null) {
            const diff = smallestBearingDiffDegrees(moveBr, pathBr)
            // > ~100° = claramente en contra / perpendicular fuerte
            if (diff > 100) {
              misalignStreak += 1
            } else {
              misalignStreak = Math.max(0, misalignStreak - 1)
            }
          }
        } else {
          misalignStreak = Math.max(0, misalignStreak - 1)
        }
      }

      lastArclengthM = snap.arclengthM
      lastLat = sample.latitude
      lastLng = sample.longitude

      const offRoute =
        sample.startGateCrossed &&
        (offStreak >= ROUTE_ATTEMPT_OFF_ROUTE_CONSECUTIVE_FIXES ||
          jumpStreak >= ROUTE_ATTEMPT_ILLEGAL_JUMP_CONSECUTIVE_FIXES ||
          misalignStreak >= ROUTE_ATTEMPT_ALONG_MISALIGN_CONSECUTIVE_FIXES)

      const alongProgress01 = totalM > 0 ? Math.min(1, snap.arclengthM / totalM) : 0

      return {
        offRoute,
        illegalJump: illegalJumpNow,
        coverage01: coverage01(),
        alongProgress01,
        distanceToPathM: snap.distanceToPathM,
        arclengthM: snap.arclengthM,
        thresholdM,
      }
    },
  }
}

/**
 * Cobertura offline (bins) sobre puntos crudos — misma métrica que el tracker en vivo.
 */
export function computeRouteCoverage01(
  points: Array<{ latitude: number; longitude: number }>,
  referencePath: MapPathNode[],
  opts?: {
    binM?: number
    baseOffRouteM?: number
    accuracyM?: number | null
  }
): number {
  if (referencePath.length < 2 || points.length === 0) return 0
  const binM = opts?.binM ?? ROUTE_ATTEMPT_COVERAGE_BIN_M
  const baseOffRouteM = opts?.baseOffRouteM ?? ROUTE_ATTEMPT_MAX_OFF_ROUTE_M
  const cum = cumulativeMeters(referencePath)
  const totalM = pathTotalMeters(cum)
  if (totalM <= 0) return 0
  const nBins = binCountForLength(totalM, binM)
  const visited = new Uint8Array(nBins)
  const thresholdM = effectiveOffRouteThresholdM(opts?.accuracyM ?? null, baseOffRouteM)

  for (const p of points) {
    const snap = snapToPath(p.latitude, p.longitude, referencePath, cum)
    if (!snap || snap.distanceToPathM > thresholdM) continue
    const idx = Math.min(nBins - 1, Math.max(0, Math.floor(snap.arclengthM / binM)))
    visited[idx] = 1
  }

  let hit = 0
  for (let i = 0; i < nBins; i++) if (visited[i]) hit += 1
  return hit / nBins
}
