import type { LiveRideSnapshot } from '@/lib/liveRide/liveRideJournal'
import type { SerializedTrackerState } from '@/lib/rideRouteVectorTracker'
import type { RouteAttemptGateTiming } from '@/lib/routeAttemptGateTiming'
import type { MapPathNode } from '@/lib/pathMapMatch'
import type { RecordingPauseInterval } from '@/lib/recordingPauseIntervals'
import type { RouteCheckpointLiveStatus } from '@/lib/routeCheckpoints'

export type { RecordingPauseInterval } from '@/lib/recordingPauseIntervals'

export interface MapPoint {
  latitude: number
  longitude: number
  altitude?: number
  accuracy?: number
  timestamp?: Date
  speed?: number
  inferredFromPath?: boolean
}

export type RouteAttemptGatesConfig = {
  startLat: number
  startLng: number
  endLat: number
  endLng: number
  startEndRadiusM: number
  maxOffRouteM: number
  referencePath: MapPathNode[]
}

export interface RecordingOptions {
  recordingInterval: number
  minAccuracy: number
  minDistance: number
  maxSpeedMps: number
  stallResampleAfterMs: number
  speedChangeAcceptMps: number
  minBearingChangeForAcceptDeg: number
  motionEnvelopeEnabled: boolean
  maxAccelMps2: number
  motionEnvelopeGpsK: number
  motionEnvelopeBaseM: number
  mapMatchPath?: MapPathNode[] | null
  mapMatchGapTriggerMs: number
  mapMatchGapMaxDurationMs: number
  mapMatchInferredMinSpeedMps: number
  mapMatchInferredMaxSpeedMps: number
  mapMatchMaxSnapMeters: number
  enabled: boolean
  routeAttemptGates: RouteAttemptGatesConfig | null
  liveKalmanEnabled: boolean
  hardRejectAccuracyM: number
  /** Proyecta puntos grabados a la polilínea de la ruta publicada si el GPS está a ≤ N m (intento). */
  liveReferenceSnapMaxM: number
  /** HMM en vivo sobre segmentos de la ruta publicada (ventana deslizante). */
  liveReferenceHmmEnabled: boolean
  liveReferenceHmmWindow: number
  /** Kalman en vivo con R según `coords.accuracy`. */
  kalmanAccuracyWeighted: boolean
  /** Tras `stopRecording()` con puntos listos (manual, meta automática, etc.). */
  onRecordingStopped?: (
    points: MapPoint[],
    meta?: { gateTiming: RouteAttemptGateTiming | null }
  ) => void
  /** Auto-cancelación: rider fuera de la ruta publicada tras cruzar salida. */
  onOffRouteAbort?: () => void
  /** Auto-cancelación: colapso de velocidad interpretado como caída. */
  onFallAbort?: () => void
  /** Cruce de punto de control intermedio (ruta publicada). */
  onCheckpointCrossed?: (info: {
    label: string
    tipEs: string | null
    status: RouteCheckpointLiveStatus
  }) => void
}

export interface RecordingState {
  isRecording: boolean
  isPaused: boolean
  points: MapPoint[]
  startTime: Date | null
  elapsedTime: number
  currentAccuracy: number | null
  currentSpeed: number | null
  maxSessionSpeedMps: number | null
  error: string | null
  awaitingStartGate: boolean
  routeAttemptOffRoute: boolean
  distanceMetersToStart: number | null
  distanceMetersToEnd: number | null
  routeAttemptGateTiming: RouteAttemptGateTiming | null
  /** true tras cruzar la línea de salida en un intento sobre ruta publicada. */
  startGateCrossed: boolean
  /** true tras cruzar la línea de meta: cronómetro congelado, GPS/GoPro siguen grabando. */
  finishCrossed: boolean
  /** Intervalos de pausa manual (ciclocomputador). */
  recordingPauseIntervals: RecordingPauseInterval[]
  /** Motivo del último stop (manual, meta, fuera de ruta). */
  lastStopReason: RecordingStopReason | null
  /** Distancia del trazado completo (la base local), no solo la vista del mapa. */
  recordedDistanceM: number
  /** Progreso por puntos de control (solo rutas publicadas). */
  checkpointStatus: RouteCheckpointLiveStatus | null
}

export type RecordingStopReason =
  | 'manual'
  | 'finish_auto'
  | 'off_route_abort'
  /** Caída / colapso de velocidad: datos internos, sin ranking. */
  | 'fall_abort'

export interface StopRecordingOptions {
  flushLastFix?: boolean
  skipRouteAttemptValidation?: boolean
  stopReason?: RecordingStopReason
}

export interface UseGPSRecorderReturn extends RecordingState {
  startRecording: () => void
  stopRecording: (options?: StopRecordingOptions) => Promise<MapPoint[]>
  pauseRecording: () => void
  resumeRecording: () => void
  clearRecording: () => void
  exportPoints: () => MapPoint[]
  /** Sigue una bajada que ya está en la base local (tras bloquear o cerrar la app). */
  adoptLiveRide: (snapshot: LiveRideSnapshot) => void
  /** Serializa el estado del tracker de ruta (crash recovery). */
  getTrackerState: () => SerializedTrackerState | null
  /** Restaura el estado del tracker de ruta (crash recovery). */
  restoreTrackerState: (state: SerializedTrackerState | null) => void
  /** El aviso de bajada en curso no correspondía a una sesión válida. */
  abandonLiveResume: () => void
}
