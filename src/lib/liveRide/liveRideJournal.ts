import type { MapPoint } from '@/hooks/useGPSRecorder'
import type { RecordingPauseInterval } from '@/lib/recordingPauseIntervals'
import type { RouteAttemptGateTiming } from '@/lib/routeAttemptGateTiming'
import type { SerializedTrackerState } from '@/lib/rideRouteVectorTracker'
import { haversineMeters } from '@/lib/gpsRecordingMath'
import { indexedDBService, type OfflineTrackPoint } from '@/services/IndexedDBService'
import { decimateTrackForDisplay } from './decimateTrack'

const POINTER_KEY = 'blu3.liveRide.v1'
const DISPLAY_MAX = 280

export type LiveRideTarget = 'new' | { routeId: string }

export type LiveRideMeta = {
  sessionId: string
  userId: string | null
  recordingTarget: LiveRideTarget
  startedAtMs: number
  distanceM: number
  elapsedSec: number
  startGateCrossed: boolean
  finishCrossed: boolean
  awaitingStartGate: boolean
  /** Ventanas de clips GoPro (startedAtMs, endedAtMs). Para recuperación tras crash. */
  clipWindows: Array<{ startedAtMs: number; endedAtMs: number | null }>
  /** Timestamp del primer shutter GoPro (epoch ms). */
  shutterStartedAtMs: number
  /** Timestamp del último shutter GoPro (epoch ms). */
  shutterEndedAtMs: number | null
  /** Estado serializado del tracker de ruta (crash recovery). */
  trackerState: SerializedTrackerState | null
  offRoute: boolean
  gateTiming: RouteAttemptGateTiming | null
  pauses: RecordingPauseInterval[]
  lastStopReason: string | null
}

export type LiveRideSnapshot = LiveRideMeta & {
  display: MapPoint[]
  pointCount: number
}

type Pointer = LiveRideMeta

function emptyMeta(sessionId: string, userId: string | null, target: LiveRideTarget): LiveRideMeta {
  return {
    sessionId,
    userId,
    recordingTarget: target,
    startedAtMs: Date.now(),
    distanceM: 0,
    elapsedSec: 0,
    startGateCrossed: false,
    finishCrossed: false,
    awaitingStartGate: target !== 'new',
    clipWindows: [],
    shutterStartedAtMs: 0,
    shutterEndedAtMs: null,
    trackerState: null,
    offRoute: false,
    gateTiming: null,
    pauses: [],
    lastStopReason: null,
  }
}

function readPointer(): Pointer | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(POINTER_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Pointer
    if (!parsed?.sessionId) return null
    return parsed
  } catch {
    return null
  }
}

function writePointer(meta: Pointer) {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(POINTER_KEY, JSON.stringify(meta))
  } catch {
    /* el teléfono puede rechazar la cuota; los puntos siguen yendo a IndexedDB */
  }
}

function clearPointer() {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.removeItem(POINTER_KEY)
  } catch {
    /* ignore */
  }
}

export function peekLiveRide(): boolean {
  return readPointer() != null
}

function pausedMs(pauses: LiveRideMeta['pauses'], now = Date.now()) {
  let total = 0
  for (const pause of pauses) {
    const end = pause.endedAtMs ?? now
    total += Math.max(0, end - pause.startedAtMs)
  }
  return total
}

function toMapPoint(row: OfflineTrackPoint): MapPoint {
  return {
    latitude: row.latitude,
    longitude: row.longitude,
    altitude: row.altitude ?? undefined,
    accuracy: row.accuracy ?? undefined,
    speed: row.speed,
    timestamp: row.timestamp ? new Date(row.timestamp) : undefined,
  }
}

class LiveRideJournal {
  private active = false
  private sessionId: string | null = null
  private meta: LiveRideMeta | null = null
  private buffer: MapPoint[] = []
  private order = 0
  private chain: Promise<void> = Promise.resolve()
  private sessionReady: Promise<void> = Promise.resolve()
  private lastLat: number | null = null
  private lastLng: number | null = null
  private timer: ReturnType<typeof setInterval> | null = null

  constructor() {
    const boot = readPointer()
    if (!boot) return
    this.active = true
    this.sessionId = boot.sessionId
    this.meta = boot
    this.order = 1_000_000_000
    this.ensureTimer()
  }

  isActive() {
    return this.active && this.sessionId != null
  }

  currentMeta(): LiveRideMeta | null {
    return this.meta
  }

  discard() {
    const id = this.sessionId
    this.clearLocalState()
    if (id) {
      void indexedDBService.deleteSession(id).catch(() => {})
    }
  }

  /** Cierra el puntero de bajada en curso sin borrar los puntos del teléfono. */
  releasePointer() {
    this.clearLocalState()
  }

  private clearLocalState() {
    this.active = false
    this.sessionId = null
    this.meta = null
    this.buffer = []
    this.order = 0
    this.lastLat = null
    this.lastLng = null
    clearPointer()
    this.stopTimer()
  }

  /**
   * Confirma la bajada en el teléfono: deja la sesión lista para subir
   * sin volver a copiar ni reprocesar todos los puntos en memoria.
   */
  async sealAsFreeRide(input: {
    userId: string
    routeName: string
    description: string
    trackType: string
    pathLengthKm: number
  }): Promise<{ sessionId: string; pointCount: number } | null> {
    await this.flush()
    const sessionId = this.sessionId
    if (!sessionId) return null

    let startPoint: { latitude: number; longitude: number } | null = null
    let endPoint: { latitude: number; longitude: number } | null =
      this.lastLat != null && this.lastLng != null
        ? { latitude: this.lastLat, longitude: this.lastLng }
        : null
    let pointCount = 0

    try {
      const ends = await indexedDBService.getSessionEndpoints(sessionId)
      if (ends) {
        startPoint = { latitude: ends.first.latitude, longitude: ends.first.longitude }
        endPoint = { latitude: ends.last.latitude, longitude: ends.last.longitude }
        pointCount = ends.count
      }
    } catch {
      pointCount = 0
    }

    if ((!startPoint || !endPoint || pointCount < 2) && this.buffer.length >= 2) {
      const first = this.buffer[0]!
      const last = this.buffer[this.buffer.length - 1]!
      startPoint = { latitude: first.latitude, longitude: first.longitude }
      endPoint = { latitude: last.latitude, longitude: last.longitude }
      pointCount = Math.max(pointCount, this.buffer.length)
    }

    if (!startPoint || !endPoint || pointCount < 2) return null

    const now = new Date().toISOString()
    await indexedDBService.saveSession({
      id: sessionId,
      userId: input.userId,
      name: input.routeName,
      description: input.description,
      difficulty: 'Intermediate',
      isPublic: false,
      startPoint: JSON.stringify(startPoint),
      endPoint: JSON.stringify(endPoint),
      status: 'completed',
      syncAttempts: 0,
      lastSyncAttempt: null,
      createdAt: this.meta ? new Date(this.meta.startedAtMs).toISOString() : now,
      updatedAt: now,
      metadata: JSON.stringify({
        type: 'free-ride',
        trackType: input.trackType,
        pathLengthKm: input.pathLengthKm,
      }),
    })

    this.clearLocalState()
    return { sessionId, pointCount }
  }

  begin(input: { sessionId: string; userId: string | null; recordingTarget: LiveRideTarget }) {
    this.active = true
    this.sessionId = input.sessionId
    this.meta = emptyMeta(input.sessionId, input.userId, input.recordingTarget)
    this.buffer = []
    this.order = 0
    this.lastLat = null
    this.lastLng = null
    writePointer(this.meta)
    this.sessionReady = this.persistSession().catch((err) => {
      console.warn('No se pudo abrir la bajada en el teléfono', err)
    })
    this.ensureTimer()
  }

  note(patch: Partial<Omit<LiveRideMeta, 'sessionId' | 'userId'>>) {
    if (!this.meta) return
    this.meta = { ...this.meta, ...patch }
    writePointer(this.meta)
  }

  append(point: MapPoint) {
    if (!this.active || !this.sessionId || !this.meta) return
    if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) return
    if (this.lastLat != null && this.lastLng != null) {
      this.meta.distanceM += haversineMeters(this.lastLat, this.lastLng, point.latitude, point.longitude)
    }
    this.lastLat = point.latitude
    this.lastLng = point.longitude
    this.buffer.push(point)
    if (this.buffer.length >= 4) void this.flush()
  }

  flush(): Promise<void> {
    const job = this.chain.then(() => this.flushNow())
    this.chain = job.catch(() => {})
    return job
  }

  async readMapPoints(): Promise<MapPoint[]> {
    await this.flush()
    if (!this.sessionId) return this.buffer.slice()
    try {
      const rows = await indexedDBService.getSessionPoints(this.sessionId)
      const stored = rows.map(toMapPoint)
      if (this.buffer.length === 0) return stored
      return stored.concat(this.buffer)
    } catch {
      return this.buffer.slice()
    }
  }

  async attachExisting(): Promise<LiveRideSnapshot | null> {
    const pointer = readPointer()
    if (!pointer) {
      this.discard()
      return null
    }
    this.active = true
    this.sessionId = pointer.sessionId
    this.meta = pointer
    this.ensureTimer()
    try {
      await this.flush()
      const session = await indexedDBService.getSession(pointer.sessionId)
      if (!session || session.status === 'synced') {
        this.discard()
        return null
      }
      const rows = await indexedDBService.getSessionPoints(pointer.sessionId)
      const maxOrder = rows.reduce((m, row) => Math.max(m, row.orderIndex), -1)
      this.order = Math.max(this.order, maxOrder + 1)
      const points = rows.map(toMapPoint)
      if (points.length > 0) {
        const last = points[points.length - 1]!
        this.lastLat = last.latitude
        this.lastLng = last.longitude
      }
      const elapsedSec =
        pointer.finishCrossed && pointer.gateTiming?.finishCrossingEpochMs != null
          ? Math.max(
              0,
              (pointer.gateTiming.finishCrossingEpochMs - pointer.startedAtMs) / 1000
            )
          : Math.max(0, (Date.now() - pointer.startedAtMs - pausedMs(pointer.pauses)) / 1000)
      return {
        ...pointer,
        elapsedSec,
        display: decimateTrackForDisplay(points, DISPLAY_MAX),
        pointCount: points.length,
      }
    } catch {
      return {
        ...pointer,
        display: [],
        pointCount: 0,
      }
    }
  }

  private async flushNow() {
    if (!this.sessionId || this.buffer.length === 0) return
    await this.sessionReady
    const batch = this.buffer.splice(0)
    const sessionId = this.sessionId
    const startOrder = this.order
    this.order += batch.length
    try {
      await indexedDBService.savePointsBatch(
        batch.map((point, index) => ({
          sessionId,
          latitude: point.latitude,
          longitude: point.longitude,
          altitude: point.altitude ?? null,
          accuracy: point.accuracy ?? null,
          speed: point.speed ?? 0,
          heading: null,
          timestamp: (point.timestamp ?? new Date()).toISOString(),
          orderIndex: startOrder + index,
          synced: false,
        }))
      )
      if (this.meta) writePointer(this.meta)
    } catch (err) {
      this.buffer = batch.concat(this.buffer)
      this.order = startOrder
      console.warn('No se pudo escribir el punto de la bajada', err)
    }
  }

  private async persistSession() {
    if (!this.sessionId || !this.meta) return
    const now = new Date().toISOString()
    await indexedDBService.saveSession({
      id: this.sessionId,
      userId: this.meta.userId,
      name: 'Bajada en curso',
      description: null,
      difficulty: null,
      isPublic: false,
      startPoint: JSON.stringify({ latitude: 0, longitude: 0 }),
      endPoint: null,
      status: 'in-progress',
      syncAttempts: 0,
      lastSyncAttempt: null,
      createdAt: now,
      updatedAt: now,
      metadata: JSON.stringify({ kind: 'live-ride', ...this.meta }),
    })
  }

  private ensureTimer() {
    if (this.timer != null || typeof window === 'undefined') return
    this.timer = setInterval(() => {
      if (this.active) void this.flush()
    }, 2000)
  }

  private stopTimer() {
    if (this.timer != null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }
}

export const liveRideJournal = new LiveRideJournal()

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    void liveRideJournal.flush()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void liveRideJournal.flush()
  })
}
