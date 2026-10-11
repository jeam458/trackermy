import {
  ROUTE_ATTEMPT_MIN_COVERAGE_TO_SAVE,
  ROUTE_ATTEMPT_MIN_PATH_PROGRESS_TO_SAVE,
} from '@/lib/routeAttemptConstants'
import { maxPathProgressAlongReference } from '@/lib/routeAttemptValidation'
import { computeRouteCoverage01 } from '@/lib/rideRouteVectorTracker'
import type { MapPathNode } from '@/lib/pathMapMatch'

export type PublishedRouteRecordingOutcome =
  | {
      kind: 'valid_attempt'
      pathProgress: number
      coverage01: number
    }
  | {
      kind: 'free_ride'
      pathProgress: number
      coverage01: number
      reason: 'incomplete' | 'off_route' | 'never_started_gate' | 'fall'
    }

export function classifyPublishedRouteRecording(
  rawPoints: Array<{ latitude: number; longitude: number }>,
  referencePath: MapPathNode[],
  opts: {
    offRouteFlag: boolean
    neverCrossedStartGate: boolean
    /** Caída / DNF: solo actividad personal, nunca ranking ni medias. */
    fallAborted?: boolean
    minPathProgress?: number
    minCoverage?: number
  }
): PublishedRouteRecordingOutcome {
  const minPath = opts.minPathProgress ?? ROUTE_ATTEMPT_MIN_PATH_PROGRESS_TO_SAVE
  const minCoverage = opts.minCoverage ?? ROUTE_ATTEMPT_MIN_COVERAGE_TO_SAVE
  const pathProgress = maxPathProgressAlongReference(rawPoints, referencePath)
  const coverage01 = computeRouteCoverage01(rawPoints, referencePath)

  if (opts.neverCrossedStartGate) {
    return { kind: 'free_ride', pathProgress, coverage01, reason: 'never_started_gate' }
  }
  if (opts.fallAborted) {
    return { kind: 'free_ride', pathProgress, coverage01, reason: 'fall' }
  }
  if (opts.offRouteFlag) {
    return { kind: 'free_ride', pathProgress, coverage01, reason: 'off_route' }
  }
  if (pathProgress < minPath || coverage01 < minCoverage) {
    return { kind: 'free_ride', pathProgress, coverage01, reason: 'incomplete' }
  }
  return { kind: 'valid_attempt', pathProgress, coverage01 }
}

export function suggestFreeRideNameFromSource(
  sourceRouteName: string | undefined,
  now = new Date()
): string {
  const dd = String(now.getDate()).padStart(2, '0')
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const hh = String(now.getHours()).padStart(2, '0')
  const mi = String(now.getMinutes()).padStart(2, '0')
  const stamp = `${dd}/${mm} ${hh}:${mi}`
  if (sourceRouteName?.trim()) {
    return `Ruta libre · ${sourceRouteName.trim()} · ${stamp}`
  }
  return `Ruta libre ${stamp}`
}
