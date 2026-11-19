/**
 * Puntos de control a lo largo de una ruta publicada:
 * progreso ordenado, ETA al siguiente CP / meta y tip de estrategia por tramo.
 */

import {
  ROUTE_CHECKPOINT_INTERMEDIATE_COUNT,
  ROUTE_CHECKPOINT_MIN_FRACTION_FOR_FINISH,
  ROUTE_CHECKPOINT_RADIUS_M,
  ROUTE_CHECKPOINT_RADIUS_MAX_M,
  ROUTE_ATTEMPT_CP_MIN_TIME_MS,
} from '@/lib/routeAttemptConstants'
import { haversineMeters } from '@/lib/gpsRecordingMath'
import {
  cumulativeMeters,
  pathTotalMeters,
  pointAtArclength,
  snapToPath,
  type MapPathNode,
} from '@/lib/pathMapMatch'

export type RouteCheckpoint = {
  index: number
  /** 1-based para UI (CP1…CPn). */
  label: string
  fraction: number
  arclengthM: number
  latitude: number
  longitude: number
}

export type RouteCheckpointLiveStatus = {
  total: number
  crossedCount: number
  nextIndex: number | null
  nextLabel: string | null
  distanceToNextM: number | null
  etaNextSec: number | null
  etaFinishSec: number | null
  lastCrossedLabel: string | null
  tipEs: string | null
  /** true si ya se cruzó la fracción mínima de CPs para cerrar en meta. */
  readyForFinish: boolean
}

export type RouteCheckpointPushResult = {
  status: RouteCheckpointLiveStatus
  justCrossed: RouteCheckpoint | null
}

export function effectiveCheckpointRadiusM(accuracyM?: number | null): number {
  const base = ROUTE_CHECKPOINT_RADIUS_M
  if (accuracyM == null || !Number.isFinite(accuracyM) || accuracyM <= 0) return base
  const inflated = base + 0.9 * Math.min(accuracyM, 35)
  return Math.min(ROUTE_CHECKPOINT_RADIUS_MAX_M, Math.max(base, inflated))
}

/**
 * Genera CPs intermedios a lo largo de la polilínea (sin partida ni meta).
 */
export function buildRouteCheckpoints(
  path: MapPathNode[],
  intermediateCount: number = ROUTE_CHECKPOINT_INTERMEDIATE_COUNT
): RouteCheckpoint[] {
  if (path.length < 2 || intermediateCount < 1) return []
  const cum = cumulativeMeters(path)
  const total = pathTotalMeters(cum)
  if (!(total > 30)) return []

  const out: RouteCheckpoint[] = []
  for (let i = 1; i <= intermediateCount; i++) {
    const fraction = i / (intermediateCount + 1)
    const arclengthM = total * fraction
    const pt = pointAtArclength(arclengthM, path, cum)
    if (!pt) continue
    out.push({
      index: out.length,
      label: `CP${out.length + 1}`,
      fraction,
      arclengthM,
      latitude: pt.latitude,
      longitude: pt.longitude,
    })
  }
  return out
}

export function strategyTipForCheckpoint(cp: RouteCheckpoint, total: number): string {
  const band = total <= 1 ? 0.5 : cp.index / (total - 1)
  if (band < 0.34) {
    return `${cp.label}: arranque limpio — mirada lejos, freno suave y línea abierta.`
  }
  if (band < 0.67) {
    return `${cp.label}: tramo medio — mantén ritmo; anticipá la siguiente curva antes de apretar.`
  }
  return `${cp.label}: tramo final — gestiona velocidad hacia meta; no cortes el trazado.`
}

function etaSec(distanceM: number, speedMps: number | null | undefined): number | null {
  if (!(distanceM > 0)) return 0
  if (speedMps == null || !(speedMps >= 0.8)) return null
  return distanceM / speedMps
}

export type RouteCheckpointTracker = {
  reset: () => void
  getStatus: () => RouteCheckpointLiveStatus
  /** true si la fracción mínima de CPs ya se cruzó (anti-atajo a meta). */
  hasMinCheckpointsForFinish: () => boolean
  push: (sample: {
    latitude: number
    longitude: number
    accuracyM?: number | null
    speedMps?: number | null
    startGateCrossed: boolean
    /** Timestamp del fix (para validación de tiempo mínimo entre CPs). */
    timestamp?: Date
  }) => RouteCheckpointPushResult
}

export function createRouteCheckpointTracker(
  path: MapPathNode[],
  opts?: { intermediateCount?: number }
): RouteCheckpointTracker | null {
  const checkpoints = buildRouteCheckpoints(path, opts?.intermediateCount)
  if (checkpoints.length === 0) return null

  const cum = cumulativeMeters(path)
  const totalM = pathTotalMeters(cum)
  let nextIndex = 0
  let lastCrossed: RouteCheckpoint | null = null
  let tipEs: string | null = null
  let lastArclengthM = 0
  let lastSpeedMps: number | null = null
  let lastCpCrossingMs: number | null = null

  const minRequired = Math.max(
    1,
    Math.ceil(checkpoints.length * ROUTE_CHECKPOINT_MIN_FRACTION_FOR_FINISH)
  )

  const buildStatus = (): RouteCheckpointLiveStatus => {
    const next = nextIndex < checkpoints.length ? checkpoints[nextIndex]! : null
    const remToNext =
      next != null ? Math.max(0, next.arclengthM - lastArclengthM) : null
    const remToFinish = Math.max(0, totalM - lastArclengthM)
    return {
      total: checkpoints.length,
      crossedCount: nextIndex,
      nextIndex: next ? next.index : null,
      nextLabel: next?.label ?? null,
      distanceToNextM: remToNext,
      etaNextSec: remToNext != null ? etaSec(remToNext, lastSpeedMps) : null,
      etaFinishSec: etaSec(remToFinish, lastSpeedMps),
      lastCrossedLabel: lastCrossed?.label ?? null,
      tipEs,
      readyForFinish: nextIndex >= minRequired,
    }
  }

  return {
    reset() {
      nextIndex = 0
      lastCrossed = null
      tipEs = null
      lastArclengthM = 0
      lastSpeedMps = null
    },
    getStatus: buildStatus,
    hasMinCheckpointsForFinish() {
      return nextIndex >= minRequired
    },
    push(sample) {
      let justCrossed: RouteCheckpoint | null = null
      if (!sample.startGateCrossed) {
        return { status: buildStatus(), justCrossed: null }
      }

      if (sample.speedMps != null && Number.isFinite(sample.speedMps)) {
        lastSpeedMps = Math.max(0, sample.speedMps)
      }

      const snap = snapToPath(sample.latitude, sample.longitude, path, cum)
      if (snap) {
        lastArclengthM = Math.max(lastArclengthM, snap.arclengthM)
      }

      const radius = effectiveCheckpointRadiusM(sample.accuracyM)
      const nowMs = sample.timestamp ? sample.timestamp.getTime() : Date.now()
      while (nextIndex < checkpoints.length) {
        const cp = checkpoints[nextIndex]!
        const alongReached =
          snap != null &&
          snap.arclengthM + radius >= cp.arclengthM &&
          snap.distanceToPathM <= radius * 1.4
        const nearCp =
          haversineMeters(sample.latitude, sample.longitude, cp.latitude, cp.longitude) <=
          radius
        // Requerir que el rider esté en el corredor (no solo cerca en línea recta).
        const inCorridor = snap != null && snap.distanceToPathM <= radius * 1.4

        // Tiempo mínimo entre CPs: evita trampas de velocidad.
        const timeOk =
          lastCpCrossingMs == null ||
          nowMs - lastCpCrossingMs >= ROUTE_ATTEMPT_CP_MIN_TIME_MS

        // Orden: solo el siguiente CP. No se puede “saltar” a uno posterior.
        if ((!alongReached || !inCorridor) && !nearCp) break
        if (!timeOk) break

        lastCrossed = cp
        tipEs = strategyTipForCheckpoint(cp, checkpoints.length)
        justCrossed = cp
        lastCpCrossingMs = nowMs
        nextIndex += 1
      }

      return { status: buildStatus(), justCrossed }
    },
  }
}
