import { SupabaseRouteRepository } from '@/core/infrastructure/repositories/SupabaseRouteRepository'
import type { Route } from '@/core/domain/Route'
import type { MapPoint } from '@/hooks/useGPSRecorder'
import { buildRouteAttemptInsert } from '@/lib/routeAttemptInsert'
import {
  classifyPublishedRouteRecording,
  type PublishedRouteRecordingOutcome,
} from '@/lib/recordedRouteOutcome'
import { appendExtrapolatedFinishMetaGps, trimGpsPointsToStartCrossing } from '@/lib/routeAttemptGateTiming'
import type { RouteAttemptGateTiming } from '@/lib/routeAttemptGateTiming'
import { ROUTE_ATTEMPT_START_END_RADIUS_M } from '@/lib/routeAttemptConstants'
import { snapGpsPointsToPublishedRoute } from '@/lib/snapGpsToReferenceRoute'
import { RoutePerformanceService, type GPSPoint } from '@/services/RoutePerformanceService'
import { createClient } from '@/core/infrastructure/supabase/client'

export type SavePublishedRouteAttemptResult =
  | { kind: 'valid_attempt_saved'; routeId: string; routeName: string }
  | { kind: 'free_ride'; outcome: PublishedRouteRecordingOutcome & { kind: 'free_ride' } }

export async function savePublishedRouteAttempt(params: {
  routeId: string
  userId: string
  exportedPoints: MapPoint[]
  toGpsPoints: (pts: MapPoint[]) => GPSPoint[]
  routesInMemory: Route[]
  offRouteFlag: boolean
  startGateCrossed: boolean
  gateTiming: RouteAttemptGateTiming | null
}): Promise<SavePublishedRouteAttemptResult> {
  const {
    routeId,
    userId,
    exportedPoints,
    toGpsPoints,
    routesInMemory,
    offRouteFlag,
    startGateCrossed,
    gateTiming,
  } = params

  let routeForSnap = routesInMemory.find((r) => r.id === routeId)
  if (!routeForSnap || routeForSnap.trackPoints.length < 2) {
    const repo = new SupabaseRouteRepository()
    const fetched = await repo.getRouteById(routeId)
    if (fetched && fetched.trackPoints.length >= 2) {
      routeForSnap = fetched
    }
  }

  const refPath =
    routeForSnap && routeForSnap.trackPoints.length >= 2
      ? [...routeForSnap.trackPoints]
          .sort((a, b) => a.orderIndex - b.orderIndex)
          .map((p) => ({ latitude: p.latitude, longitude: p.longitude }))
      : []

  const outcome =
    refPath.length >= 2
      ? classifyPublishedRouteRecording(
          exportedPoints.map((p) => ({
            latitude: p.latitude,
            longitude: p.longitude,
          })),
          refPath,
          {
            offRouteFlag,
            neverCrossedStartGate: !startGateCrossed,
          }
        )
      : ({ kind: 'free_ride' as const, pathProgress: 0, reason: 'incomplete' as const })

  if (outcome.kind === 'free_ride') {
    return { kind: 'free_ride', outcome }
  }

  const perfSvc = new RoutePerformanceService()
  let gpsPoints = toGpsPoints(exportedPoints)
  if (gateTiming?.startCrossingEpochMs != null) {
    gpsPoints = trimGpsPointsToStartCrossing(gpsPoints, gateTiming.startCrossingEpochMs)
  }
  if (routeForSnap && routeForSnap.trackPoints.length >= 2) {
    gpsPoints = snapGpsPointsToPublishedRoute(gpsPoints, routeForSnap)
    gpsPoints = appendExtrapolatedFinishMetaGps(
      gpsPoints,
      routeForSnap.endCoord[0],
      routeForSnap.endCoord[1],
      ROUTE_ATTEMPT_START_END_RADIUS_M
    )
  }
  const performance = perfSvc.analyzePerformance(gpsPoints)
  const supabase = createClient()
  const { error } = await supabase
    .from('route_attempts')
    .insert(
      buildRouteAttemptInsert(performance, gpsPoints, routeId, userId, gateTiming, {
        isPublic: true,
      })
    )
  if (error) throw error

  return {
    kind: 'valid_attempt_saved',
    routeId,
    routeName: routeForSnap?.name ?? 'Ruta',
  }
}
