/**
 * Validación vectorial de punta a punta sobre la polilínea publicada:
 * corredor lateral + avance along-track + cobertura por bins + saltos ilegales
 * + backtracking + bins saltados + umbral adaptativo por velocidad.
 */
import {
  ROUTE_ATTEMPT_ALONG_MISALIGN_CONSECUTIVE_FIXES,
  ROUTE_ATTEMPT_ALONG_MISALIGN_MIN_SPEED_MPS,
  ROUTE_ATTEMPT_BACKTRACK_MAX_M,
  ROUTE_ATTEMPT_COVERAGE_BIN_M,
  ROUTE_ATTEMPT_ILLEGAL_JUMP_CONSECUTIVE_FIXES,
  ROUTE_ATTEMPT_MAX_ARCLENGTH_JUMP_M,
  ROUTE_ATTEMPT_MAX_OFF_ROUTE_M,
  ROUTE_ATTEMPT_OFF_ROUTE_CONSECUTIVE_FIXES,
  ROUTE_ATTEMPT_OFF_ROUTE_SPEED_FACTOR,
  ROUTE_ATTEMPT_SHORTCUT_DISTANCE_RATIO,
  ROUTE_ATTEMPT_SKIPPED_BINS_CONSECUTIVE,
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
import {
  computeSpeedDistribution,
  dynamicMisalignMinSpeed,
  dynamicMisalignConsecutiveFixes,
} from '@/lib/routeValidationDynamic'

export type RouteVectorPushResult = {
  offRoute: boolean
  illegalJump: boolean
  backtrack: boolean
  skippedBins: boolean
  shortcut: boolean
  coverage01: number
  alongProgress01: number
  distanceToPathM: number
  arclengthM: number
  thresholdM: number
  maxArclengthM: number
}

export type SerializedTrackerState = {
  visitedBins: number[]
  visitedCount: number
  maxArclengthM: number
  traveledDistanceM: number
  hasBacktrack: boolean
  hasSkippedBins: boolean
  hasShortcut: boolean
  lastArclengthM: number | null
  lastLat: number | null
  lastLng: number | null
  lastBinIndex: number | null
  speedSamples: number[]
  nBins: number
  totalM: number
}

export type RideRouteVectorTracker = {
  reset: () => void
  /** Cobertura actual 0–1 (bins visitados / totales). */
  getCoverage01: () => number
  /** Arco máximo alcanzado (m). */
  getMaxArclengthM: () => number
  /** Distancia total recorrida (m). */
  getTraveledDistanceM: () => number
  /** Si se detectó backtracking. */
  hasBacktrack: () => boolean
  /** Si se detectaron bins saltados. */
  hasSkippedBins: () => boolean
  /** Si se detectó atajo por distancia. */
  hasShortcut: () => boolean
  /** Serializa el estado para persistencia (crash recovery). */
  serialize: () => SerializedTrackerState
  /** Restaura el estado desde datos serializados. */
  restore: (state: SerializedTrackerState) => void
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
  let lastBinIndex: number | null = null

  let maxArclengthM = 0
  let traveledDistanceM = 0
  let hasBacktrackFlag = false
  let hasSkippedBinsFlag = false
  let hasShortcutFlag = false
  let skippedBinsStreak = 0

  let offStreak = 0
  let jumpStreak = 0
  let misalignStreak = 0

  // Velocidades para umbrales dinámicos.
  const speedSamples: number[] = []

  // O(1) coverage counter
  let visitedCount = 0

  function coverage01(): number {
    if (nBins <= 0) return 0
    return visitedCount / nBins
  }

  function markBin(arclengthM: number) {
    if (totalM <= 0) return
    const idx = Math.min(nBins - 1, Math.max(0, Math.floor(arclengthM / binM)))
    if (!visited[idx]) {
      visited[idx] = 1
      visitedCount += 1
    }
    // Detectar bins saltados
    if (lastBinIndex != null && idx > lastBinIndex + 1) {
      const skipped = idx - lastBinIndex - 1
      if (skipped >= ROUTE_ATTEMPT_SKIPPED_BINS_CONSECUTIVE) {
        hasSkippedBinsFlag = true
        skippedBinsStreak += 1
      }
    } else {
      skippedBinsStreak = Math.max(0, skippedBinsStreak - 1)
    }
    lastBinIndex = idx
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
      lastBinIndex = null
      maxArclengthM = 0
      traveledDistanceM = 0
      hasBacktrackFlag = false
      hasSkippedBinsFlag = false
      hasShortcutFlag = false
      skippedBinsStreak = 0
      offStreak = 0
      jumpStreak = 0
      misalignStreak = 0
      visitedCount = 0
    },

    getCoverage01: coverage01,
    getMaxArclengthM: () => maxArclengthM,
    getTraveledDistanceM: () => traveledDistanceM,
    hasBacktrack: () => hasBacktrackFlag,
    hasSkippedBins: () => hasSkippedBinsFlag,
    hasShortcut: () => hasShortcutFlag,

    serialize: (): SerializedTrackerState => ({
      visitedBins: Array.from(visited),
      visitedCount,
      maxArclengthM,
      traveledDistanceM,
      hasBacktrack: hasBacktrackFlag,
      hasSkippedBins: hasSkippedBinsFlag,
      hasShortcut: hasShortcutFlag,
      lastArclengthM,
      lastLat,
      lastLng,
      lastBinIndex,
      speedSamples: [...speedSamples],
      nBins,
      totalM,
    }),

    restore: (state: SerializedTrackerState) => {
      if (state.nBins !== nBins || state.totalM !== totalM) {
        // Path changed; don't restore.
        return
      }
      visited = new Uint8Array(state.visitedBins)
      visitedCount = state.visitedCount
      maxArclengthM = state.maxArclengthM
      traveledDistanceM = state.traveledDistanceM
      hasBacktrackFlag = state.hasBacktrack
      hasSkippedBinsFlag = state.hasSkippedBins
      hasShortcutFlag = state.hasShortcut
      lastArclengthM = state.lastArclengthM
      lastLat = state.lastLat
      lastLng = state.lastLng
      lastBinIndex = state.lastBinIndex
      speedSamples.length = 0
      speedSamples.push(...state.speedSamples)
    },

    push(sample) {
      if (referencePath.length < 2 || cum.length !== referencePath.length) return null

      const snap = snapToPath(sample.latitude, sample.longitude, referencePath, cum)
      if (!snap) return null

      // Acumular velocidad para umbrales dinámicos.
      if (sample.speedMps != null && Number.isFinite(sample.speedMps) && sample.speedMps >= 0) {
        speedSamples.push(sample.speedMps)
        if (speedSamples.length > 100) speedSamples.shift()
      }

      // Umbral off-route adaptativo por velocidad.
      const speedFactor = ROUTE_ATTEMPT_OFF_ROUTE_SPEED_FACTOR * (sample.speedMps ?? 0)
      const thresholdM = effectiveOffRouteThresholdM(sample.accuracyM, baseOffRouteM) + speedFactor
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
        if (dArc > maxJumpM) {
          illegalJumpNow = true
          jumpStreak += 1
        } else {
          jumpStreak = 0
        }
      }

      // Detección de backtracking: si el arco actual es significativamente
      // menor que el máximo alcanzado.
      if (sample.startGateCrossed && snap.arclengthM < maxArclengthM - ROUTE_ATTEMPT_BACKTRACK_MAX_M) {
        hasBacktrackFlag = true
      }
      if (snap.arclengthM > maxArclengthM) {
        maxArclengthM = snap.arclengthM
      }

      // Detección de atajo por distancia: si la distancia recorrida es
      // significativamente menor que la ruta publicada.
      if (lastLat != null && lastLng != null) {
        traveledDistanceM += haversineMeters(lastLat, lastLng, sample.latitude, sample.longitude)
      }
      if (sample.startGateCrossed && totalM > 0 && traveledDistanceM > 50) {
        const ratio = traveledDistanceM / totalM
        if (ratio < ROUTE_ATTEMPT_SHORTCUT_DISTANCE_RATIO && maxArclengthM > totalM * 0.5) {
          hasShortcutFlag = true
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
        const dist = computeSpeedDistribution(speedSamples)
        const misalignMinSpeed = dynamicMisalignMinSpeed(dist)
        const fastEnough =
          (speed != null && speed >= misalignMinSpeed) ||
          moveM >= misalignMinSpeed * 0.85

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
          misalignStreak >= ROUTE_ATTEMPT_ALONG_MISALIGN_CONSECUTIVE_FIXES ||
          hasBacktrackFlag ||
          hasSkippedBinsFlag ||
          hasShortcutFlag)

      const alongProgress01 = totalM > 0 ? Math.min(1, snap.arclengthM / totalM) : 0

      return {
        offRoute,
        illegalJump: illegalJumpNow,
        backtrack: hasBacktrackFlag,
        skippedBins: hasSkippedBinsFlag,
        shortcut: hasShortcutFlag,
        coverage01: coverage01(),
        alongProgress01,
        distanceToPathM: snap.distanceToPathM,
        arclengthM: snap.arclengthM,
        thresholdM,
        maxArclengthM,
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
  let visitedCount = 0

  for (const p of points) {
    const snap = snapToPath(p.latitude, p.longitude, referencePath, cum)
    if (!snap || snap.distanceToPathM > thresholdM) continue
    const idx = Math.min(nBins - 1, Math.max(0, Math.floor(snap.arclengthM / binM)))
    if (!visited[idx]) {
      visited[idx] = 1
      visitedCount += 1
    }
  }

  return visitedCount / nBins
}