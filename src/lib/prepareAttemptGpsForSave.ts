import type { MapPoint } from '@/hooks/useGPSRecorder'
import type { RouteAttemptGateTiming } from '@/lib/routeAttemptGateTiming'
import type { RecordingPauseInterval } from '@/lib/recordingPauseIntervals'
import {
  appendExtrapolatedFinishMetaGps,
  computeOfficialRaceTimeSec,
  trimGpsPointsToFinishCrossing,
  trimGpsPointsToStartCrossing,
} from '@/lib/routeAttemptGateTiming'
import { ROUTE_ATTEMPT_START_END_RADIUS_M } from '@/lib/routeAttemptConstants'
import type { Route } from '@/core/domain/Route'
import {
  RoutePerformanceService,
  type AnalyzePerformanceOptions,
  type GPSPoint,
  type PerformanceMetrics,
} from '@/services/RoutePerformanceService'
import { snapGpsPointsToPublishedRoute } from '@/lib/snapGpsToReferenceRoute'

export type PrepareAttemptGpsInput = {
  exportedPoints: MapPoint[]
  toGpsPoints: (pts: MapPoint[]) => GPSPoint[]
  gateTiming: RouteAttemptGateTiming | null
  pauseIntervals?: RecordingPauseInterval[]
  routeForSnap?: Route | null
  snapToPublishedRoute?: boolean
}

export type PreparedAttemptGps = {
  gpsPoints: GPSPoint[]
  performance: PerformanceMetrics
  gateTiming: RouteAttemptGateTiming | null
}

/** Pipeline común: trim gates, snap a ruta, análisis con pausas excluidas. */
export function prepareAttemptGpsForSave(input: PrepareAttemptGpsInput): PreparedAttemptGps {
  let gpsPoints = input.toGpsPoints(input.exportedPoints)
  let gateTiming = input.gateTiming

  if (gateTiming?.startCrossingEpochMs != null) {
    gpsPoints = trimGpsPointsToStartCrossing(gpsPoints, gateTiming.startCrossingEpochMs)
  }

  if (input.snapToPublishedRoute && input.routeForSnap && input.routeForSnap.trackPoints.length >= 2) {
    gpsPoints = snapGpsPointsToPublishedRoute(gpsPoints, input.routeForSnap)
    gpsPoints = appendExtrapolatedFinishMetaGps(
      gpsPoints,
      input.routeForSnap.endCoord[0],
      input.routeForSnap.endCoord[1],
      ROUTE_ATTEMPT_START_END_RADIUS_M
    )
  }

  if (gateTiming?.finishCrossingEpochMs != null) {
    gpsPoints = trimGpsPointsToFinishCrossing(gpsPoints, gateTiming.finishCrossingEpochMs)
  }

  const analyzeOpts: AnalyzePerformanceOptions = {
    pauseIntervals: input.pauseIntervals,
    endEpochMs: gateTiming?.finishCrossingEpochMs ?? gpsPoints[gpsPoints.length - 1]?.timestamp.getTime(),
  }

  const perfSvc = new RoutePerformanceService()
  let performance = perfSvc.analyzePerformance(gpsPoints, analyzeOpts)

  // Tiempo oficial downhill: milisegundos entre cruce de salida y meta (no reloj de UI).
  if (
    gateTiming?.startCrossingEpochMs != null &&
    gateTiming?.finishCrossingEpochMs != null
  ) {
    const official = computeOfficialRaceTimeSec(
      gateTiming.startCrossingEpochMs,
      gateTiming.finishCrossingEpochMs,
      input.pauseIntervals ?? []
    )
    if (official > 0) {
      performance = {
        ...performance,
        totalTime: official,
        stoppedTime: Math.max(0, official - performance.movingTime),
        avgSpeed:
          official > 0 ? performance.totalDistance / official : performance.avgSpeed,
      }
    }
  }

  return { gpsPoints, performance, gateTiming }
}
