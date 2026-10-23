import { SupabaseRouteRepository } from '@/core/infrastructure/repositories/SupabaseRouteRepository'
import type { Route } from '@/core/domain/Route'
import type { MapPoint } from '@/hooks/useGPSRecorder'
import { buildRouteAttemptInsert } from '@/lib/routeAttemptInsert'
import {
  classifyPublishedRouteRecording,
  type PublishedRouteRecordingOutcome,
} from '@/lib/recordedRouteOutcome'
import type { RouteAttemptGateTiming } from '@/lib/routeAttemptGateTiming'
import type { RecordingPauseInterval } from '@/lib/recordingPauseIntervals'
import { prepareAttemptGpsForSave } from '@/lib/prepareAttemptGpsForSave'
import type { GPSPoint } from '@/services/RoutePerformanceService'
import { createClient } from '@/core/infrastructure/supabase/client'
import { indexedDBService } from '@/services/IndexedDBService'
import { syncManager } from '@/services/SyncManager'
import { releaseSyncSession, tryClaimSyncSession } from '@/lib/syncSessionClaim'

export type SavePublishedRouteAttemptResult =
  | { kind: 'valid_attempt_saved'; routeId: string; routeName: string; attemptId: string }
  | { kind: 'queued_locally'; routeId: string; routeName: string }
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
  pauseIntervals?: RecordingPauseInterval[]
  /** Cancelación automática por salir de la ruta trazada. */
  offRouteAborted?: boolean
  /** Caída / colapso de velocidad: no entra a ranking ni medias. */
  fallAborted?: boolean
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
    pauseIntervals,
    offRouteAborted,
    fallAborted,
  } = params

  let routeForSnap = routesInMemory.find((r) => r.id === routeId)
  if (!routeForSnap || routeForSnap.trackPoints.length < 2) {
    try {
      const repo = new SupabaseRouteRepository()
      const fetched = await Promise.race([
        repo.getRouteById(routeId),
        new Promise<null>((resolve) => {
          setTimeout(() => resolve(null), 6_000)
        }),
      ])
      if (fetched && fetched.trackPoints.length >= 2) {
        routeForSnap = fetched
      }
    } catch {
      /* el trazo se guarda igual con la ruta que ya está en memoria */
    }
  }

  const refPath =
    routeForSnap && routeForSnap.trackPoints.length >= 2
      ? [...routeForSnap.trackPoints]
          .sort((a, b) => a.orderIndex - b.orderIndex)
          .map((p) => ({ latitude: p.latitude, longitude: p.longitude }))
      : []

  const effectiveOffRoute = offRouteFlag || Boolean(offRouteAborted)

  const outcome =
    refPath.length >= 2
      ? classifyPublishedRouteRecording(
          exportedPoints.map((p) => ({
            latitude: p.latitude,
            longitude: p.longitude,
          })),
          refPath,
          {
            offRouteFlag: effectiveOffRoute,
            neverCrossedStartGate: !startGateCrossed,
            fallAborted: Boolean(fallAborted),
          }
        )
      : ({
          kind: 'free_ride' as const,
          pathProgress: 0,
          coverage01: 0,
          reason: 'incomplete' as const,
        })

  if (outcome.kind === 'free_ride') {
    return { kind: 'free_ride', outcome }
  }

  // Snap O(n·m) en bajadas largas tumba el WebView: encolar crudo y subir después.
  const heavyTrack = exportedPoints.length > 900
  const { gpsPoints, performance } = prepareAttemptGpsForSave({
    exportedPoints,
    toGpsPoints,
    gateTiming,
    pauseIntervals,
    routeForSnap: routeForSnap ?? null,
    snapToPublishedRoute: !heavyTrack,
  })

  const routeName = routeForSnap?.name ?? 'Ruta'
  const localSessionId = await syncManager.queueRouteAttemptOffline({
    userId,
    routeId,
    routeName,
    performance,
    gpsPoints,
    deferSync: true,
  })

  const online = typeof navigator === 'undefined' || navigator.onLine !== false
  if (heavyTrack || !online || !tryClaimSyncSession(localSessionId)) {
    return { kind: 'queued_locally', routeId, routeName }
  }

  try {
    const supabase = createClient()
    const { data: attemptRow, error } = await Promise.race([
      supabase
        .from('route_attempts')
        .insert(
          buildRouteAttemptInsert(performance, gpsPoints, routeId, userId, gateTiming, {
            isPublic: true,
            pauseIntervals,
          })
        )
        .select('id')
        .single(),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('timeout')), 15_000)
      }),
    ])
    if (error) throw error

    await indexedDBService.updateSessionStatus(localSessionId, 'synced', new Date())
    await indexedDBService.markSessionPointsAsSynced(localSessionId)

    return {
      kind: 'valid_attempt_saved',
      routeId,
      routeName,
      attemptId: attemptRow.id as string,
    }
  } catch (err) {
    console.warn('Intento ya está en el teléfono; se sube cuando haya señal', err)
    return { kind: 'queued_locally', routeId, routeName }
  } finally {
    releaseSyncSession(localSessionId)
  }
}
