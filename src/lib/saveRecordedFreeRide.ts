import { GPSTrackProcessingService } from '@/core/application/CreateRouteUseCase'
import { DEFAULT_GPS_FILTER_CONFIG } from '@/core/domain/GPSTrack'
import { SupabaseRouteRepository } from '@/core/infrastructure/repositories/SupabaseRouteRepository'
import type { RouteTrackType } from '@/core/domain/Route'
import type { MapPoint } from '@/hooks/useGPSRecorder'
import { buildRouteAttemptInsert } from '@/lib/routeAttemptInsert'
import { suggestFreeRideNameFromSource } from '@/lib/recordedRouteOutcome'
import {
  applyOsmSnapsToProcessedTrack,
} from '@/lib/trackSnapPipeline'
import { applyOfflineHmmSnapToProcessedTrackIfAvailable } from '@/lib/offlineHmmSnap'
import type { RouteAttemptGateTiming } from '@/lib/routeAttemptGateTiming'
import { trimGpsPointsToStartCrossing } from '@/lib/routeAttemptGateTiming'
import { RoutePerformanceService, type GPSPoint } from '@/services/RoutePerformanceService'
import { createClient } from '@/core/infrastructure/supabase/client'

export type SavePrivateFreeRideInput = {
  userId: string
  exportedPoints: MapPoint[]
  toGpsPoints: (pts: MapPoint[]) => GPSPoint[]
  pathLengthKm: number
  routeName?: string
  routeDescription?: string
  trackType: RouteTrackType
  useOsmRoadSnap: boolean
  useOsmTrailSnap: boolean
  sourceRouteName?: string
  gateTiming?: RouteAttemptGateTiming | null
}

export type SavePrivateFreeRideResult = {
  routeId: string
  attemptId?: string
  routeName: string
}

/**
 * Ruta libre privada: solo visible en actividades del rider (is_public=false en ruta e intento).
 */
export async function savePrivateFreeRide(
  input: SavePrivateFreeRideInput
): Promise<SavePrivateFreeRideResult> {
  const {
    userId,
    exportedPoints,
    toGpsPoints,
    pathLengthKm,
    routeDescription,
    trackType,
    useOsmRoadSnap,
    useOsmTrailSnap,
    sourceRouteName,
    gateTiming,
  } = input

  const resolvedRouteName =
    input.routeName?.trim() ||
    suggestFreeRideNameFromSource(sourceRouteName)

  const processingService = new GPSTrackProcessingService({
    ...DEFAULT_GPS_FILTER_CONFIG,
    skipKalmanInPostprocess: true,
  })

  const gpsPointsRaw = exportedPoints.map((p) => ({
    latitude: p.latitude,
    longitude: p.longitude,
    altitude: p.altitude,
    accuracy: p.accuracy,
    timestamp: p.timestamp ?? new Date(),
  }))

  const processed = processingService.processTrack(gpsPointsRaw)
  const snappedProcessed = await applyOsmSnapsToProcessedTrack(processingService, processed, {
    useOsmRoad: useOsmRoadSnap,
    useOsmTrail: useOsmTrailSnap,
  })
  const finalProcessed = await applyOfflineHmmSnapToProcessedTrackIfAvailable(
    processingService,
    snappedProcessed,
    { maxSnapMeters: 85, mode: 'both' }
  )

  const validation = processingService.validateRoute(
    [exportedPoints[0]!.latitude, exportedPoints[0]!.longitude],
    [
      exportedPoints[exportedPoints.length - 1]!.latitude,
      exportedPoints[exportedPoints.length - 1]!.longitude,
    ],
    finalProcessed.points,
    { recordedPathKm: pathLengthKm }
  )

  if (!validation.valid) {
    throw new Error(validation.errors.join(', '))
  }

  let gpsForAttempt = toGpsPoints(exportedPoints)
  if (gateTiming?.startCrossingEpochMs != null) {
    gpsForAttempt = trimGpsPointsToStartCrossing(
      gpsForAttempt,
      gateTiming.startCrossingEpochMs
    )
  }

  const perfSvc = new RoutePerformanceService()
  const performance = perfSvc.analyzePerformance(gpsForAttempt)

  const repository = new SupabaseRouteRepository()
  const created = await repository.createRoute(
    {
      name: resolvedRouteName,
      description:
        routeDescription?.trim() ||
        (sourceRouteName
          ? `Recorrido libre (no completó «${sourceRouteName}»). Solo en tu actividad.`
          : 'Recorrido libre. Solo visible en tu actividad.'),
      difficulty: 'Intermediate',
      trackType,
      startCoord: [exportedPoints[0]!.latitude, exportedPoints[0]!.longitude],
      endCoord: [
        exportedPoints[exportedPoints.length - 1]!.latitude,
        exportedPoints[exportedPoints.length - 1]!.longitude,
      ],
      trackPoints: finalProcessed.points.map((p) => ({
        latitude: p.latitude,
        longitude: p.longitude,
        altitude: p.altitude,
        accuracy: p.accuracy,
      })),
      isPublic: false,
    },
    userId
  )

  const supabase = createClient()
  const { data: attemptRow, error: attemptErr } = await supabase
    .from('route_attempts')
    .insert(
      buildRouteAttemptInsert(
        performance,
        gpsForAttempt,
        created.id,
        userId,
        gateTiming,
        { isPublic: false }
      )
    )
    .select('id')
    .single()

  if (attemptErr) throw attemptErr

  return {
    routeId: created.id,
    attemptId: attemptRow?.id as string | undefined,
    routeName: resolvedRouteName,
  }
}
