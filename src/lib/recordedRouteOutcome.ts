import {
  ROUTE_ATTEMPT_MIN_PATH_PROGRESS_TO_SAVE,
} from '@/lib/routeAttemptConstants'
import { maxPathProgressAlongReference } from '@/lib/routeAttemptValidation'
import type { MapPathNode } from '@/lib/pathMapMatch'

export type PublishedRouteRecordingOutcome =
  | {
      kind: 'valid_attempt'
      pathProgress: number
    }
  | {
      kind: 'free_ride'
      pathProgress: number
      reason: 'incomplete' | 'off_route' | 'never_started_gate'
    }

export function classifyPublishedRouteRecording(
  rawPoints: Array<{ latitude: number; longitude: number }>,
  referencePath: MapPathNode[],
  opts: {
    offRouteFlag: boolean
    neverCrossedStartGate: boolean
    minPathProgress?: number
  }
): PublishedRouteRecordingOutcome {
  const minPath = opts.minPathProgress ?? ROUTE_ATTEMPT_MIN_PATH_PROGRESS_TO_SAVE
  const pathProgress = maxPathProgressAlongReference(rawPoints, referencePath)

  if (opts.neverCrossedStartGate) {
    return { kind: 'free_ride', pathProgress, reason: 'never_started_gate' }
  }
  if (opts.offRouteFlag) {
    return { kind: 'free_ride', pathProgress, reason: 'off_route' }
  }
  if (pathProgress < minPath) {
    return { kind: 'free_ride', pathProgress, reason: 'incomplete' }
  }
  return { kind: 'valid_attempt', pathProgress }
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
