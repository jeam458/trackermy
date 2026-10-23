import { GPSTrackProcessingService } from '@/core/application/CreateRouteUseCase'
import { DEFAULT_GPS_FILTER_CONFIG } from '@/core/domain/GPSTrack'
import { SupabaseRouteRepository } from '@/core/infrastructure/repositories/SupabaseRouteRepository'
import type { RouteTrackType } from '@/core/domain/Route'
import type { MapPoint } from '@/hooks/useGPSRecorder'
import { buildRouteAttemptInsert } from '@/lib/routeAttemptInsert'
import { suggestFreeRideNameFromSource } from '@/lib/recordedRouteOutcome'
import type { RouteAttemptGateTiming } from '@/lib/routeAttemptGateTiming'
import type { RecordingPauseInterval } from '@/lib/recordingPauseIntervals'
import { RoutePerformanceService, type GPSPoint } from '@/services/RoutePerformanceService'
import { createClient } from '@/core/infrastructure/supabase/client'
import { indexedDBService, type OfflineSession } from '@/services/IndexedDBService'
import { releaseSyncSession, tryClaimSyncSession } from '@/lib/syncSessionClaim'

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
  pauseIntervals?: RecordingPauseInterval[]
}

export type SavePrivateFreeRideResult = {
  routeId: string
  attemptId?: string
  routeName: string
  /** True cuando el trazo ya está en el teléfono y Supabase aún no lo tiene. */
  pendingSync: boolean
  localSessionId: string
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('timeout')), ms)
    promise.then(
      (value) => {
        clearTimeout(id)
        resolve(value)
      },
      (error) => {
        clearTimeout(id)
        reject(error)
      }
    )
  })
}

async function persistFreeRideLocally(input: {
  userId: string
  routeName: string
  description: string
  trackType: RouteTrackType
  pathLengthKm: number
  points: MapPoint[]
}): Promise<string> {
  const sessionId = `free-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const now = new Date().toISOString()
  const first = input.points[0]!
  const last = input.points[input.points.length - 1]!
  const session: OfflineSession = {
    id: sessionId,
    userId: input.userId,
    name: input.routeName,
    description: input.description,
    difficulty: 'Intermediate',
    isPublic: false,
    startPoint: JSON.stringify({ latitude: first.latitude, longitude: first.longitude }),
    endPoint: JSON.stringify({ latitude: last.latitude, longitude: last.longitude }),
    status: 'completed',
    syncAttempts: 0,
    lastSyncAttempt: null,
    createdAt: now,
    updatedAt: now,
    metadata: JSON.stringify({
      type: 'free-ride',
      trackType: input.trackType,
      pathLengthKm: input.pathLengthKm,
    }),
  }
  await indexedDBService.saveSession(session)
  await indexedDBService.savePointsBatch(
    input.points.map((p, index) => ({
      sessionId,
      latitude: p.latitude,
      longitude: p.longitude,
      altitude: p.altitude ?? null,
      accuracy: p.accuracy ?? null,
      speed: p.speed ?? 0,
      heading: null,
      timestamp: (p.timestamp ?? new Date()).toISOString(),
      orderIndex: index,
      synced: false,
    }))
  )
  return sessionId
}

/** Sube una ruta libre que ya está en IndexedDB. La llama el guardado y el sincronizador. */
export async function uploadStoredFreeRide(session: OfflineSession, userId: string): Promise<{
  routeId: string
  attemptId?: string
  routeName: string
}> {
  let meta: { type?: string; trackType?: RouteTrackType; serverRouteId?: string; pathLengthKm?: number } = {}
  try {
    if (session.metadata) meta = JSON.parse(session.metadata)
  } catch {
    meta = {}
  }

  const offlinePoints = await indexedDBService.getSessionPoints(session.id)
  if (offlinePoints.length < 2) {
    throw new Error('La bajada local no tiene puntos suficientes')
  }

  const gpsPointsRaw = offlinePoints.map((p) => ({
    latitude: p.latitude,
    longitude: p.longitude,
    altitude: p.altitude ?? undefined,
    accuracy: p.accuracy ?? undefined,
    timestamp: new Date(p.timestamp),
  }))

  const processingService = new GPSTrackProcessingService({
    ...DEFAULT_GPS_FILTER_CONFIG,
    skipKalmanInPostprocess: true,
  })
  const processed = processingService.processTrack(gpsPointsRaw)
  const start = JSON.parse(session.startPoint) as { latitude: number; longitude: number }
  const end = JSON.parse(session.endPoint || session.startPoint) as { latitude: number; longitude: number }

  let routeId = meta.serverRouteId
  if (!routeId) {
    const repository = new SupabaseRouteRepository()
    const created = await repository.createRoute(
      {
        name: session.name || 'Ruta libre',
        description: session.description || 'Recorrido libre. Solo visible en tu actividad.',
        difficulty: 'Intermediate',
        trackType: meta.trackType || 'trail',
        startCoord: [start.latitude, start.longitude],
        endCoord: [end.latitude, end.longitude],
        trackPoints: processed.points.map((p) => ({
          latitude: p.latitude,
          longitude: p.longitude,
          altitude: p.altitude,
          accuracy: p.accuracy,
        })),
        isPublic: false,
      },
      userId
    )
    routeId = created.id
    await indexedDBService.saveSession({
      ...session,
      metadata: JSON.stringify({ ...meta, type: 'free-ride', serverRouteId: routeId }),
    })
  }

  const gpsForAttempt: GPSPoint[] = offlinePoints.map((p) => ({
    latitude: p.latitude,
    longitude: p.longitude,
    altitude: p.altitude,
    speed: p.speed,
    timestamp: new Date(p.timestamp),
    accuracy: p.accuracy ?? undefined,
  }))
  const performance = new RoutePerformanceService().analyzePerformance(gpsForAttempt)
  const supabase = createClient()
  const { data: attemptRow, error: attemptErr } = await supabase
    .from('route_attempts')
    .insert(
      buildRouteAttemptInsert(performance, gpsForAttempt, routeId, userId, null, {
        isPublic: false,
      })
    )
    .select('id')
    .single()
  if (attemptErr) throw attemptErr

  await indexedDBService.updateSessionStatus(session.id, 'synced', new Date())
  await indexedDBService.markSessionPointsAsSynced(session.id)

  return {
    routeId,
    attemptId: attemptRow?.id as string | undefined,
    routeName: session.name || 'Ruta libre',
  }
}

function lightValidateFreeRide(points: MapPoint[], pathLengthKm: number): void {
  if (points.length < 2) {
    throw new Error('Se requieren al menos 2 puntos')
  }
  const first = points[0]!
  const last = points[points.length - 1]!
  if (
    !Number.isFinite(first.latitude) ||
    !Number.isFinite(first.longitude) ||
    !Number.isFinite(last.latitude) ||
    !Number.isFinite(last.longitude)
  ) {
    throw new Error('El trazo GPS no es válido')
  }
  if (pathLengthKm > 0 && pathLengthKm * 1000 < 8) {
    throw new Error('La ruta es demasiado corta')
  }
}

async function tryUploadFreeRideSession(
  localSessionId: string,
  userId: string,
  routeName: string
): Promise<SavePrivateFreeRideResult> {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false
  if (offline || !tryClaimSyncSession(localSessionId)) {
    return {
      routeId: localSessionId,
      routeName,
      pendingSync: true,
      localSessionId,
    }
  }

  try {
    const session = await indexedDBService.getSession(localSessionId)
    if (!session) {
      return {
        routeId: localSessionId,
        routeName,
        pendingSync: true,
        localSessionId,
      }
    }
    // La subida (filtros GPS, createRoute) es pesada: tope corto para no tumbar el WebView.
    const uploaded = await withTimeout(uploadStoredFreeRide(session, userId), 10_000)
    return {
      ...uploaded,
      pendingSync: false,
      localSessionId,
    }
  } catch (err) {
    console.warn('Ruta libre queda en el teléfono hasta que haya señal', err)
    return {
      routeId: localSessionId,
      routeName,
      pendingSync: true,
      localSessionId,
    }
  } finally {
    releaseSyncSession(localSessionId)
  }
}

/** Confirma una sesión free-ride ya sellada en IndexedDB (sin releer todo el trazo). */
export async function confirmSealedFreeRide(input: {
  localSessionId: string
  userId: string
  routeName: string
}): Promise<SavePrivateFreeRideResult> {
  const count = await indexedDBService.getSessionPointsCount(input.localSessionId)
  if (count < 2) {
    throw new Error('Se requieren al menos 2 puntos')
  }
  // Bajadas largas: confirmar en el teléfono y subir después (SyncManager).
  if (count > 900) {
    return {
      routeId: input.localSessionId,
      routeName: input.routeName,
      pendingSync: true,
      localSessionId: input.localSessionId,
    }
  }
  return tryUploadFreeRideSession(input.localSessionId, input.userId, input.routeName)
}

/**
 * Ruta libre privada. El trazo se escribe en el teléfono antes de hablar con Supabase.
 * Si no hay señal, queda pendiente y se sube cuando vuelva la conexión.
 * No reprocesa el GPS en el hilo de la UI: eso se hace al subir.
 */
export async function savePrivateFreeRide(
  input: SavePrivateFreeRideInput
): Promise<SavePrivateFreeRideResult> {
  const {
    userId,
    exportedPoints,
    pathLengthKm,
    routeDescription,
    trackType,
    sourceRouteName,
  } = input

  const resolvedRouteName =
    input.routeName?.trim() ||
    suggestFreeRideNameFromSource(sourceRouteName)

  const description =
    routeDescription?.trim() ||
    (sourceRouteName
      ? `Recorrido libre (no completó «${sourceRouteName}»). Solo en tu actividad.`
      : 'Recorrido libre. Solo visible en tu actividad.')

  lightValidateFreeRide(exportedPoints, pathLengthKm)

  const localSessionId = await persistFreeRideLocally({
    userId,
    routeName: resolvedRouteName,
    description,
    trackType,
    pathLengthKm,
    points: exportedPoints,
  })

  if (exportedPoints.length > 900) {
    return {
      routeId: localSessionId,
      routeName: resolvedRouteName,
      pendingSync: true,
      localSessionId,
    }
  }

  return tryUploadFreeRideSession(localSessionId, userId, resolvedRouteName)
}
