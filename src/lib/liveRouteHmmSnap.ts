import {
  matchGpsTraceToSegmentsHmm,
  type HmmSegment,
} from '@/lib/mapMatchHmm'
import type { MapPathNode } from '@/lib/pathMapMatch'

export function referencePathToHmmSegments(path: MapPathNode[]): HmmSegment[] {
  const segments: HmmSegment[] = []
  for (let i = 0; i < path.length - 1; i++) {
    segments.push({ a: path[i]!, b: path[i + 1]! })
  }
  return segments
}

export type LiveHmmSnapResult = {
  latitude: number
  longitude: number
  usedHmm: boolean
  offRoute: boolean
}

/**
 * HMM en ventana deslizante sobre la polilínea publicada (misma idea que OSM offline, sin red).
 */
export function snapWindowToReferenceHmm(
  windowPoints: Array<{ latitude: number; longitude: number }>,
  segments: HmmSegment[],
  maxSnapMeters: number
): LiveHmmSnapResult | null {
  if (windowPoints.length < 2 || segments.length < 1) return null

  const { snapped, offRouteFlags } = matchGpsTraceToSegmentsHmm(windowPoints, segments, {
    maxSnapMeters,
    maxCandidatesPerPoint: 6,
    sigmaEmissionM: 12,
    sigmaTransitionM: 22,
  })

  const last = snapped[snapped.length - 1]
  if (!last) return null

  return {
    latitude: last.latitude,
    longitude: last.longitude,
    usedHmm: true,
    offRoute: offRouteFlags[offRouteFlags.length - 1] ?? true,
  }
}
