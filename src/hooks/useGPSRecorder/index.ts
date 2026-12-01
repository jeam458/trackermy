'use client'

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { GPSTrackingService } from '@/services/GPSTrackingService'
import {
  haversineMeters,
  impliedSpeedMps,
  initialBearingDegrees,
  mergeSpeedReadingsMps,
  type MapPointLike,
} from '@/lib/gpsRecordingMath'
import {
  evaluateGpsRecordingSample,
  type GpsRecordingAcceptanceOptions,
} from '@/lib/gpsSampleAcceptance'
import {
  pathTotalMeters,
  pointAtArclength,
  type MapPathNode,
  cumulativeMeters,
  snapToPath,
} from '@/lib/pathMapMatch'
import { GpsKalman2DLive } from '@/lib/gpsKalmanLive'
import { snapGpsToPolylineIfClose } from '@/lib/gpsPositionSnap'
import {
  referencePathToHmmSegments,
  snapWindowToReferenceHmm,
} from '@/lib/liveRouteHmmSnap'
import { logGpsSnapDiagnostic } from '@/lib/gpsSnapDiagnostics'
import { projectOntoTrackVector } from '@/lib/gpsVectorPathSmooth'
import type { HmmSegment } from '@/lib/mapMatchHmm'
import { DEFAULT_GPS_FILTER_CONFIG } from '@/core/domain/GPSTrack'
import {
  computeFinishApproachMs,
  computeStartGateOffsets,
  extrapolateStartCrossingFromInsideEpochMs,
  interpolateGateCrossingEpochMs,
  estimateFinishCrossingEpochMs,
  type GateTimingPoint,
  type RouteAttemptGateTiming,
} from '@/lib/routeAttemptGateTiming'
import {
  ROUTE_ATTEMPT_MIN_COVERAGE_FOR_FINISH,
  ROUTE_ATTEMPT_MIN_PATH_PROGRESS_FOR_FINISH,
} from '@/lib/routeAttemptConstants'
import {
  createRouteCheckpointTracker,
  type RouteCheckpointLiveStatus,
  type RouteCheckpointTracker,
} from '@/lib/routeCheckpoints'
import { createDistanceSmoother } from '@/lib/distanceToStartSmooth'
import {
  createFallDetectorState,
  pushFallSample,
  shouldPredictiveFinishAuto,
  type FallDetectorState,
} from '@/lib/rideVectorGateLogic'
import {
  createRideRouteVectorTracker,
  type RideRouteVectorTracker,
  type SerializedTrackerState,
} from '@/lib/rideRouteVectorTracker'
import {
  closeOpenPauseIntervals,
  endPauseInterval,
  startPauseInterval,
} from '@/lib/recordingPauseIntervals'
import { effectiveGateRadiusM } from '@/lib/routeAttemptValidation'
import {
  createStartGateMotionState,
  pushStartGateMotionSample,
  type StartGateMotionState,
} from '@/lib/startGateMotion'
import {
  computeSpeedDistribution,
  dynamicFallMinPeakSpeed,
  dynamicFallMaxSpeed,
} from '@/lib/routeValidationDynamic'
import type { MapPoint, RecordingOptions, RecordingState, StopRecordingOptions, UseGPSRecorderReturn, RouteAttemptGatesConfig, RecordingStopReason, RecordingPauseInterval } from './types'
import { DEFAULT_OPTIONS } from './defaults'
import { calculateSpeed, mergeClosingFix } from './utils'
import { decimateTrackForDisplay } from '@/lib/liveRide/decimateTrack'
import { liveRideJournal, peekLiveRide, type LiveRideSnapshot } from '@/lib/liveRide/liveRideJournal'
import {
  bindLiveGpsIngest,
  ensureLiveGps,
  getLiveGpsService,
  liveGpsIsRunning,
  stopLiveGps,
} from '@/lib/liveRide/liveGpsKeepAlive'
export { formatTime, formatRideDuration, formatDistance, formatSpeed } from './utils'
export type { MapPoint, RecordingOptions, RecordingState, StopRecordingOptions, UseGPSRecorderReturn, RouteAttemptGatesConfig, RecordingStopReason } from './types'

/**
 * Hook para grabación de track GPS en tiempo real
 * Optimizado para downhill con filtrado de ruido
 */
export function useGPSRecorder(
  options: Partial<RecordingOptions> = {}
): UseGPSRecorderReturn {
  const opts = { ...DEFAULT_OPTIONS, ...options }

  const [isRecording, setIsRecording] = useState(false)
  const [isPaused, setIsPaused] = useState(false)
  const [points, setPoints] = useState<MapPoint[]>([])
  const [recordedDistanceM, setRecordedDistanceM] = useState(0)
  const [startTime, setStartTime] = useState<Date | null>(null)
  const [elapsedTime, setElapsedTime] = useState(0)
  const [currentAccuracy, setCurrentAccuracy] = useState<number | null>(null)
  const [currentSpeed, setCurrentSpeed] = useState<number | null>(null)
  const [maxSessionSpeedMps, setMaxSessionSpeedMps] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [awaitingStartGate, setAwaitingStartGate] = useState(false)
  const [checkpointStatus, setCheckpointStatus] = useState<RouteCheckpointLiveStatus | null>(null)
  const [routeAttemptOffRoute, setRouteAttemptOffRoute] = useState(false)
  const [distanceMetersToStart, setDistanceMetersToStart] = useState<number | null>(null)
  const [distanceMetersToEnd, setDistanceMetersToEnd] = useState<number | null>(null)
  const [routeAttemptGateTiming, setRouteAttemptGateTiming] =
    useState<RouteAttemptGateTiming | null>(null)
  const [startGateCrossed, setStartGateCrossed] = useState(false)
  const [finishCrossed, setFinishCrossed] = useState(false)
  const [recordingPauseIntervals, setRecordingPauseIntervals] = useState<RecordingPauseInterval[]>([])
  const [lastStopReason, setLastStopReason] = useState<RecordingStopReason | null>(null)

  const watchIdRef = useRef<number | null>(null)
  const timerRef = useRef<NodeJS.Timeout | null>(null)
  const lastPointRef = useRef<MapPoint | null>(null)
  /** Última muestra GPS aceptada en crudo (cadena cinemática / aceptación) */
  const lastRawAcceptedRef = useRef<MapPoint | null>(null)
  const liveKalmanRef = useRef(
    new GpsKalman2DLive(
      DEFAULT_GPS_FILTER_CONFIG.kalmanQ,
      DEFAULT_GPS_FILTER_CONFIG.kalmanR
    )
  )
  /** Velocidad implícita (m/s) del último segmento aceptado; para aceptar por cambio de ritmo */
  const lastSegmentSpeedMpsRef = useRef<number | null>(null)
  const speedSamplesRef = useRef<number[]>([])
  /** Rumbo (°) del tramo que llega al último punto aceptado; para aceptar por curva */
  const lastSegmentBearingRef = useRef<number | null>(null)
  const pointsRef = useRef<MapPoint[]>([])
  const nativeGpsRef = useRef<GPSTrackingService | null>(null)
  const isRecordingRef = useRef(false)
  const recordedDistanceMRef = useRef(0)
  const isPausedRef = useRef(false)
  const stoppingRef = useRef(false)

  const mapMatchPathRef = useRef<MapPathNode[]>([])
  const mapMatchCumRef = useRef<number[]>([])
  /** Progreso monótono (m) en la polilínea de referencia */
  const arclengthAlongRefMRef = useRef(0)
  const pathSnapValidRef = useRef(false)
  const lastRealGpsAtMsRef = useRef<number>(0)
  const inGapFillingRef = useRef(false)
  const gapStartMsRef = useRef(0)
  const mapMatchTickRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const routeGatesRef = useRef<RouteAttemptGatesConfig | null>(null)
  const awaitingStartGateRef = useRef(false)
  /** Reloj de pared al llamar `startRecording()` (intento con ruta). */
  const recordingArmedWallMsRef = useRef<number | null>(null)
  /**
   * Epoch ms del instante en que el cronómetro empezó (o se reanudó tras pausa).
   * `elapsed = (now - anchor) / 1000` con ms; evita quedarse atrás si el OS congela setInterval.
   */
  const elapsedAnchorEpochMsRef = useRef<number | null>(null)
  /** Último tiempo mostrado en segundos fraccionarios (pausa / sync). */
  const elapsedWallDisplayRef = useRef(0)
  const routeAttemptGateTimingRef = useRef<RouteAttemptGateTiming | null>(null)
  const routeGateCumRef = useRef<number[]>([])
  const routeGatePathRef = useRef<MapPathNode[]>([])
  const routeGateSegmentsRef = useRef<HmmSegment[]>([])
  const liveHmmBufferRef = useRef<Array<{ latitude: number; longitude: number }>>([])
  const offRouteTrackerRef = useRef<RideRouteVectorTracker | null>(null)

  const getTrackerState = useCallback((): SerializedTrackerState | null => {
    return offRouteTrackerRef.current?.serialize() ?? null
  }, [])

  const restoreTrackerState = useCallback((state: SerializedTrackerState | null) => {
    if (state && offRouteTrackerRef.current) {
      offRouteTrackerRef.current.restore(state)
    }
  }, [])
  const checkpointTrackerRef = useRef<RouteCheckpointTracker | null>(null)
  const onCheckpointCrossedRef = useRef(opts.onCheckpointCrossed)
  onCheckpointCrossedRef.current = opts.onCheckpointCrossed
  const offRouteAbortTriggeredRef = useRef(false)
  const startGateCrossedRef = useRef(false)
  const finishCrossedRef = useRef(false)
  const startGateMotionStateRef = useRef<StartGateMotionState>(createStartGateMotionState(null))
  const gatePhaseDataRef = useRef<{
    radiusM: number
    dS: number
    speedEarly: number | null
    motionResult: ReturnType<typeof pushStartGateMotionSample>
    prev: { latitude: number; longitude: number; timestamp: Date; distM: number; speed?: number } | null
  } | null>(null)
  const recordingPauseIntervalsRef = useRef<RecordingPauseInterval[]>([])
  const prevStartGateSampleRef = useRef<
    (GateTimingPoint & { distM: number; timestamp: Date }) | null
  >(null)
  /** Distancia a la meta en el fix anterior (suavizada; solo intento con ruta). */
  const prevDistanceToEndMRef = useRef<number | null>(null)
  /** Suavizado distancia→meta (misma lógica que partidor; evita false triggers). */
  const distanceToEndSmoothRef = useRef(createDistanceSmoother({ windowSize: 5, alpha: 0.42 }))
  /** Evita disparar dos veces el auto-stop al cruzar el radio de meta. */
  const finishAutoStopDoneRef = useRef(false)
  /** Detector de caída por colapso de velocidad (vector). */
  const fallDetectorRef = useRef<FallDetectorState>(createFallDetectorState())
  const fallAbortTriggeredRef = useRef(false)
  const stopRecordingRef = useRef<
    ((options?: StopRecordingOptions) => Promise<MapPoint[]>) | null
  >(null)

  useEffect(() => {
    routeGatesRef.current = opts.routeAttemptGates
    const g = opts.routeAttemptGates
    if (g && g.referencePath.length >= 2) {
      const norm: MapPathNode[] = g.referencePath.map((x) => ({
        latitude: x.latitude,
        longitude: x.longitude,
      }))
      routeGatePathRef.current = norm
      routeGateCumRef.current = cumulativeMeters(norm)
      routeGateSegmentsRef.current = referencePathToHmmSegments(norm)
      offRouteTrackerRef.current = createRideRouteVectorTracker(norm, {
        baseOffRouteM: g.maxOffRouteM,
      })
      checkpointTrackerRef.current = createRouteCheckpointTracker(norm)
      setCheckpointStatus(checkpointTrackerRef.current?.getStatus() ?? null)
    } else {
      routeGatePathRef.current = []
      routeGateCumRef.current = []
      routeGateSegmentsRef.current = []
      offRouteTrackerRef.current = null
      checkpointTrackerRef.current = null
      setCheckpointStatus(null)
    }
    liveHmmBufferRef.current = []
  }, [opts.routeAttemptGates])

  useEffect(() => {
    isRecordingRef.current = isRecording
  }, [isRecording])
  useEffect(() => {
    isPausedRef.current = isPaused
  }, [isPaused])
  useEffect(() => {
    startGateCrossedRef.current = startGateCrossed
  }, [startGateCrossed])
  useEffect(() => {
    finishCrossedRef.current = finishCrossed
  }, [finishCrossed])
  useEffect(() => {
    recordingPauseIntervalsRef.current = recordingPauseIntervals
  }, [recordingPauseIntervals])
  const commitAcceptedPoint = useCallback((point: MapPoint) => {
    const last = lastPointRef.current
    if (last) {
      recordedDistanceMRef.current += haversineMeters(
        last.latitude,
        last.longitude,
        point.latitude,
        point.longitude
      )
      setRecordedDistanceM(recordedDistanceMRef.current)
    }
    const buf = pointsRef.current
    buf.push(point)
    if (buf.length > 420) {
      pointsRef.current = decimateTrackForDisplay(buf, 280)
    }
    setPoints(pointsRef.current.slice())
    lastPointRef.current = point
    liveRideJournal.append(point)
  }, [])

  useEffect(() => {
    const p = opts.mapMatchPath
    if (p && p.length >= 2) {
      const norm: MapPathNode[] = p.map((x) => ({
        latitude: x.latitude,
        longitude: x.longitude,
      }))
      mapMatchPathRef.current = norm
      mapMatchCumRef.current = cumulativeMeters(norm)
    } else {
      mapMatchPathRef.current = []
      mapMatchCumRef.current = []
    }
  }, [opts.mapMatchPath])

  const acceptanceOpts: GpsRecordingAcceptanceOptions = useMemo(
    () => ({
      minAccuracy: opts.minAccuracy,
      minDistance: opts.minDistance,
      maxSpeedMps: opts.maxSpeedMps,
      stallResampleAfterMs: opts.stallResampleAfterMs,
      speedChangeAcceptMps: opts.speedChangeAcceptMps,
      minBearingChangeForAcceptDeg: opts.minBearingChangeForAcceptDeg,
      motionEnvelopeEnabled: opts.motionEnvelopeEnabled,
      maxAccelMps2: opts.maxAccelMps2,
      motionEnvelopeGpsK: opts.motionEnvelopeGpsK,
      motionEnvelopeBaseM: opts.motionEnvelopeBaseM,
    }),
    [
      opts.minAccuracy,
      opts.minDistance,
      opts.maxSpeedMps,
      opts.stallResampleAfterMs,
      opts.speedChangeAcceptMps,
      opts.minBearingChangeForAcceptDeg,
      opts.motionEnvelopeEnabled,
      opts.maxAccelMps2,
      opts.motionEnvelopeGpsK,
      opts.motionEnvelopeBaseM,
    ]
  )

  const applyElapsedFromWallClock = useCallback(() => {
    if (isPausedRef.current) return
    const anchor = elapsedAnchorEpochMsRef.current
    if (anchor == null) return
    // Precisión de carrera: segundos con milisegundos (no redondear a 1 s).
    const next = Math.max(0, (Date.now() - anchor) / 1000)
    elapsedWallDisplayRef.current = next
    setElapsedTime(next)
  }, [])

  const startElapseTimer = useCallback(() => {
    if (timerRef.current !== null) return
    applyElapsedFromWallClock()
    timerRef.current = setInterval(() => {
      applyElapsedFromWallClock()
    }, 100)
  }, [applyElapsedFromWallClock])

  const fetchOneShotFix = useCallback((): Promise<MapPoint | null> => {
    if (nativeGpsRef.current) {
      return nativeGpsRef.current.getCurrentPosition().then((r) =>
        r
          ? {
              latitude: r.latitude,
              longitude: r.longitude,
              altitude: r.altitude ?? undefined,
              accuracy: r.accuracy ?? undefined,
              timestamp: r.timestamp,
            }
          : null
      )
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return Promise.resolve(null)
    }
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            altitude: pos.coords.altitude ?? undefined,
            accuracy: pos.coords.accuracy ?? undefined,
            timestamp: new Date(pos.timestamp),
          })
        },
        () => resolve(null),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
      )
    })
  }, [])

  const ingestPosition = useCallback(
    (
      latitude: number,
      longitude: number,
      altitude: number | null | undefined,
      accuracy: number | null | undefined,
      timestamp: Date,
      deviceSpeedMps: number | null | undefined = undefined
    ) => {
      if (stoppingRef.current || isPausedRef.current) return
      if (!isRecordingRef.current && !liveRideJournal.isActive()) return

      const gates = routeGatesRef.current
      if (gates && awaitingStartGateRef.current) {
        const radiusM = effectiveGateRadiusM(accuracy, gates.startEndRadiusM)
        const dS = haversineMeters(
          latitude,
          longitude,
          gates.startLat,
          gates.startLng
        )
        setDistanceMetersToStart(dS)
        setDistanceMetersToEnd(
          distanceToEndSmoothRef.current.push(
            haversineMeters(latitude, longitude, gates.endLat, gates.endLng),
            accuracy
          )
        )
        setCurrentAccuracy(accuracy ?? null)

        const derivedMpsEarly =
          lastRawAcceptedRef.current && timestamp
            ? calculateSpeed(lastRawAcceptedRef.current, {
                latitude,
                longitude,
                timestamp,
              })
            : null
        const speedEarly = mergeSpeedReadingsMps(derivedMpsEarly, deviceSpeedMps ?? null)

        // Detector dinámico de movimiento: se alimenta con cada fix (incluso
        // los que luego el filtro de aceptación rechace) para estimar el
        // ruido GPS real y el umbral de movimiento.
        const motionResult = pushStartGateMotionSample(
          startGateMotionStateRef.current,
          { latitude, longitude, timestamp, deviceSpeedMps: deviceSpeedMps ?? null },
          Date.now()
        )
        startGateMotionStateRef.current = motionResult.state

        if (process.env.NODE_ENV === 'development') {
          // eslint-disable-next-line no-console
          console.debug('[startGateMotion]', {
            noiseFloorMps: motionResult.noiseFloorMps?.toFixed(2),
            thresholdMps: motionResult.thresholdMps.toFixed(2),
            speedMps: motionResult.speedMps?.toFixed(2),
            confirmed: motionResult.confirmed,
            streak: motionResult.state.streak,
            dS: dS.toFixed(1),
            radiusM: radiusM.toFixed(1),
          })
        }

        const sample: GateTimingPoint & { distM: number } = {
          latitude,
          longitude,
          timestamp,
          distM: dS,
          speed: speedEarly ?? undefined,
        }
        const prev = prevStartGateSampleRef.current

        // Guardar datos de fase para evaluar el gate DESPUÉS del filtro de
        // aceptación (así un fix rechazado no puede arrancar el cronómetro).
        gatePhaseDataRef.current = {
          radiusM,
          dS,
          speedEarly,
          motionResult,
          prev: prev ? { ...prev } : null,
        }

        prevStartGateSampleRef.current = { ...sample, timestamp }

        // Si el movimiento aún no se ha confirmado, no hay gate: esperar.
        // (El punto no se commitea mientras se espera el gate.)
        if (!motionResult.confirmed) {
          return
        }

        // El gate se evalúa después del filtro de aceptación (ver abajo).
        // Aquí solo nos aseguramos de que el movimiento está confirmado.
      } else if (gates) {
        setDistanceMetersToStart(
          haversineMeters(
            latitude,
            longitude,
            gates.startLat,
            gates.startLng
          )
        )
        // Distancia a meta se actualiza abajo (bloque finish) con el mismo suavizado.
      }

      const point: MapPoint = {
        latitude,
        longitude,
        altitude: altitude ?? undefined,
        accuracy: accuracy ?? undefined,
        timestamp,
        ...(deviceSpeedMps != null &&
        Number.isFinite(deviceSpeedMps) &&
        deviceSpeedMps >= 0
          ? { speed: deviceSpeedMps }
          : {}),
      }

      setCurrentAccuracy(accuracy ?? null)

      const derivedMps =
        lastRawAcceptedRef.current && point.timestamp
          ? calculateSpeed(lastRawAcceptedRef.current, point)
          : null
      const displayMps = mergeSpeedReadingsMps(derivedMps, deviceSpeedMps ?? null)
      setCurrentSpeed(displayMps)
      if (displayMps != null) {
        setMaxSessionSpeedMps((prev) =>
          prev == null ? displayMps : Math.max(prev, displayMps)
        )
        // Acumular para umbrales dinámicos de validación.
        speedSamplesRef.current.push(displayMps)
        if (speedSamplesRef.current.length > 200) speedSamplesRef.current.shift()
      }

      const { accept, reason, nextSegment } = evaluateGpsRecordingSample(
        lastRawAcceptedRef.current,
        point,
        {
          lastSegmentSpeedMps: lastSegmentSpeedMpsRef.current,
          lastSegmentBearingDeg: lastSegmentBearingRef.current,
        },
        acceptanceOpts
      )

      if (!accept) {
        console.log(`Punto rechazado: ${reason}`)
        return
      }

      // Evaluar el gate de salida DESPUÉS del filtro de aceptación, para que
      // un fix rechazado (spike, baja precisión) no pueda arrancar el cronómetro.
      if (gates && awaitingStartGateRef.current && gatePhaseDataRef.current) {
        const phase = gatePhaseDataRef.current
        gatePhaseDataRef.current = null
        const { radiusM, dS, motionResult } = phase
        const prev = phase.prev

        if (motionResult.confirmed) {
          let crossingEpochMs: number | null = null
          if (prev && prev.distM > radiusM && dS <= radiusM) {
            // Caso A: venía de fuera → entra. Interpolación geométrica.
            crossingEpochMs = interpolateGateCrossingEpochMs(
              {
                latitude: prev.latitude,
                longitude: prev.longitude,
                timestamp: prev.timestamp,
                distM: prev.distM,
                speed: prev.speed ?? undefined,
              },
              {
                latitude,
                longitude,
                timestamp,
                distM: dS,
                speed: phase.speedEarly ?? undefined,
              },
              radiusM
            )
          } else if (!prev && dS <= radiusM) {
            // Caso B: ya dentro al armar.
            if (
              motionResult.speedMps != null &&
              motionResult.speedMps >= motionResult.thresholdMps
            ) {
              // Rider venía rodando → extrapolación con velocidad real.
              crossingEpochMs = extrapolateStartCrossingFromInsideEpochMs(
                {
                  latitude,
                  longitude,
                  timestamp,
                  distM: dS,
                  speed: phase.speedEarly ?? undefined,
                },
                radiusM
              )
            } else {
              // Rider estaba parado → sin retro-dateo.
              crossingEpochMs =
                motionResult.state.motionDetectedAtMs ?? timestamp.getTime()
            }
          } else if (prev && prev.distM <= radiusM && dS <= radiusM) {
            // Ambos dentro → arranque en el momento del movimiento confirmado.
            crossingEpochMs =
              motionResult.state.motionDetectedAtMs ?? timestamp.getTime()
          }

          if (crossingEpochMs != null) {
            awaitingStartGateRef.current = false
            setAwaitingStartGate(false)
            const armed = recordingArmedWallMsRef.current ?? crossingEpochMs
            const offsets = computeStartGateOffsets(armed, crossingEpochMs)
            const startTiming: RouteAttemptGateTiming = {
              ...offsets,
              finishApproachMs: null,
            }
            routeAttemptGateTimingRef.current = startTiming
            setRouteAttemptGateTiming(startTiming)
            startGateCrossedRef.current = true
            setStartGateCrossed(true)
            elapsedAnchorEpochMsRef.current = crossingEpochMs
            elapsedWallDisplayRef.current = 0
            setStartTime(new Date(crossingEpochMs))
            setElapsedTime(0)
            startElapseTimer()
          }
        }
      }

      // Si seguimos esperando el gate (no disparó), no commitear punto.
      if (gates && awaitingStartGateRef.current) {
        return
      }

      if (
        lastRawAcceptedRef.current != null &&
        accuracy != null &&
        accuracy > opts.hardRejectAccuracyM
      ) {
        console.log(
          `Punto rechazado: precisión ${Math.round(accuracy)} m > ${opts.hardRejectAccuracyM} m con tramo previo`
        )
        return
      }

      const rawLat = point.latitude
      const rawLng = point.longitude

      let outPoint: MapPoint =
        opts.liveKalmanEnabled
          ? {
              ...point,
              ...liveKalmanRef.current.step(
                point.latitude,
                point.longitude,
                opts.kalmanAccuracyWeighted ? accuracy : undefined
              ),
            }
          : point

      // Ruta libre / sin polilínea publicada: proyección vectorial sobre el rumbo
      // (mata ruido lateral sin acumular zigzag). Con ruta publicada el HMM/snap manda.
      if (!routeGatesRef.current) {
        const lastVec = lastPointRef.current
        const br = lastSegmentBearingRef.current
        if (lastVec && br != null) {
          const projected = projectOntoTrackVector(lastVec, outPoint, br)
          if (projected.applied) {
            outPoint = {
              ...outPoint,
              latitude: projected.latitude,
              longitude: projected.longitude,
            }
          }
        }
      }

      let snapMethod: 'none' | 'polyline' | 'hmm' = 'none'
      const gPathSnap = routeGatePathRef.current
      const liveSnapMax = opts.liveReferenceSnapMaxM
      const segments = routeGateSegmentsRef.current

      if (
        routeGatesRef.current &&
        opts.liveReferenceHmmEnabled &&
        segments.length >= 1
      ) {
        const buf = liveHmmBufferRef.current
        buf.push({ latitude: outPoint.latitude, longitude: outPoint.longitude })
        const win = Math.max(3, opts.liveReferenceHmmWindow)
        while (buf.length > win) buf.shift()
        if (buf.length >= 3) {
          const hmm = snapWindowToReferenceHmm(buf, segments, liveSnapMax)
          if (hmm && !hmm.offRoute) {
            outPoint = {
              ...outPoint,
              latitude: hmm.latitude,
              longitude: hmm.longitude,
            }
            snapMethod = 'hmm'
          }
        }
      }

      if (snapMethod === 'none' && routeGatesRef.current && gPathSnap.length >= 2 && liveSnapMax > 0) {
        const snapped = snapGpsToPolylineIfClose(
          outPoint.latitude,
          outPoint.longitude,
          gPathSnap,
          liveSnapMax
        )
        if (snapped.snapped) {
          outPoint = {
            ...outPoint,
            latitude: snapped.latitude,
            longitude: snapped.longitude,
          }
          snapMethod = 'polyline'
        }
      }

      if (routeGatesRef.current && process.env.NODE_ENV === 'development') {
        logGpsSnapDiagnostic({
          phase: 'live-record',
          rawLat,
          rawLng,
          outLat: outPoint.latitude,
          outLng: outPoint.longitude,
          snapped: snapMethod !== 'none',
          method: snapMethod,
          accuracyM: accuracy,
        })
      }

      lastRawAcceptedRef.current = { ...point }

      lastRealGpsAtMsRef.current = Date.now()
      inGapFillingRef.current = false

      const pathM = mapMatchPathRef.current
      const cumM = mapMatchCumRef.current
      if (pathM.length >= 2 && cumM.length === pathM.length) {
        const snap = snapToPath(point.latitude, point.longitude, pathM, cumM)
        if (snap && snap.distanceToPathM <= opts.mapMatchMaxSnapMeters) {
          pathSnapValidRef.current = true
          arclengthAlongRefMRef.current = Math.max(
            arclengthAlongRefMRef.current,
            snap.arclengthM
          )
        }
      }

      const gPath = routeGatePathRef.current
      const gCum = routeGateCumRef.current
      if (
        routeGatesRef.current &&
        gPath.length >= 2 &&
        gCum.length === gPath.length &&
        offRouteTrackerRef.current
      ) {
        const speedForVector =
          outPoint.speed ?? nextSegment.lastSegmentSpeedMps ?? null
        const vectorHit = offRouteTrackerRef.current.push({
          latitude: point.latitude,
          longitude: point.longitude,
          accuracyM: accuracy,
          speedMps: speedForVector,
          startGateCrossed: startGateCrossedRef.current,
        })
        if (vectorHit?.offRoute) {
          setRouteAttemptOffRoute(true)
          if (
            startGateCrossedRef.current &&
            !offRouteAbortTriggeredRef.current &&
            routeGatesRef.current
          ) {
            offRouteAbortTriggeredRef.current = true
            setLastStopReason('off_route_abort')
            opts.onOffRouteAbort?.()
            queueMicrotask(() => {
              void stopRecordingRef.current?.({
                flushLastFix: false,
                stopReason: 'off_route_abort',
              })
            })
          }
        }
      }

      lastSegmentSpeedMpsRef.current = nextSegment.lastSegmentSpeedMps
      lastSegmentBearingRef.current = nextSegment.lastSegmentBearingDeg

      commitAcceptedPoint(outPoint)

      const gActive = routeGatesRef.current
      if (!gActive) {
        prevDistanceToEndMRef.current = null
        distanceToEndSmoothRef.current.reset()
      } else if (
        !awaitingStartGateRef.current &&
        !finishAutoStopDoneRef.current &&
        !stoppingRef.current
      ) {
        const dEndRaw = haversineMeters(latitude, longitude, gActive.endLat, gActive.endLng)
        const dEnd = distanceToEndSmoothRef.current.push(dEndRaw, accuracy)
        const prevD = prevDistanceToEndMRef.current
        prevDistanceToEndMRef.current = dEnd
        setDistanceMetersToEnd(dEnd)

        let pathProgress = 0
        const gP = routeGatePathRef.current
        const gCu = routeGateCumRef.current
        if (gP.length >= 2 && gCu.length === gP.length) {
          const sn = snapToPath(latitude, longitude, gP, gCu)
          if (sn) {
            const tot = pathTotalMeters(gCu)
            pathProgress = tot > 0 ? sn.arclengthM / tot : 0
          }
        }

        const coverage01 = offRouteTrackerRef.current?.getCoverage01() ?? 0

        const speedNow =
          outPoint.speed ??
          lastSegmentSpeedMpsRef.current ??
          null

        const cpTracker = checkpointTrackerRef.current
        if (cpTracker) {
          const cpHit = cpTracker.push({
            latitude,
            longitude,
            accuracyM: accuracy,
            speedMps: speedNow,
            startGateCrossed: startGateCrossedRef.current,
          })
          setCheckpointStatus(cpHit.status)
          if (cpHit.justCrossed) {
            onCheckpointCrossedRef.current?.({
              label: cpHit.justCrossed.label,
              tipEs: cpHit.status.tipEs,
              status: cpHit.status,
            })
          }
        }

        const finishRadius = effectiveGateRadiusM(accuracy, gActive.startEndRadiusM)
        // Cruce con distancia suavizada: menos falsos positivos por spike GPS.
        const enteredFinish =
          prevD != null &&
          prevD > finishRadius &&
          dEnd <= finishRadius

        const predictiveFinish = shouldPredictiveFinishAuto({
          distanceToEndM: dEnd,
          prevDistanceToEndM: prevD,
          radiusM: finishRadius,
          speedMps: speedNow,
          pathProgress,
        })

        const routeCoveredEnough =
          coverage01 >= ROUTE_ATTEMPT_MIN_COVERAGE_FOR_FINISH
        const checkpointsOk =
          !cpTracker || cpTracker.hasMinCheckpointsForFinish()

        if (
          (enteredFinish || predictiveFinish) &&
          pathProgress >= ROUTE_ATTEMPT_MIN_PATH_PROGRESS_FOR_FINISH &&
          routeCoveredEnough &&
          checkpointsOk
        ) {
          finishAutoStopDoneRef.current = true
          setLastStopReason('finish_auto')

          // Terminar el recorrido automáticamente en la meta, con precisión.
          // GPS y cronómetro se detienen; la GoPro puede seguir grabando.
          setFinishCrossed(true)
          fallAbortTriggeredRef.current = true
          offRouteAbortTriggeredRef.current = true
          queueMicrotask(() => {
            void stopRecordingRef.current?.({ flushLastFix: false, stopReason: 'finish_auto' })
          })
        } else if (
          !fallAbortTriggeredRef.current &&
          startGateCrossedRef.current
        ) {
          // Umbrales dinámicos basados en la distribución de velocidad del rider.
          const speedDist = computeSpeedDistribution(speedSamplesRef.current)
          const fallPush = pushFallSample(fallDetectorRef.current, {
            speedMps: speedNow,
            distanceToEndM: dEnd,
            radiusM: finishRadius,
            startGateCrossed: true,
            dynamicMinPeakSpeedMps: dynamicFallMinPeakSpeed(speedDist),
            dynamicMaxSpeedMps: dynamicFallMaxSpeed(speedDist),
          })
          fallDetectorRef.current = fallPush.state
          if (fallPush.fell) {
            fallAbortTriggeredRef.current = true
            setLastStopReason('fall_abort')
            opts.onFallAbort?.()
            queueMicrotask(() => {
              void stopRecordingRef.current?.({
                flushLastFix: false,
                stopReason: 'fall_abort',
              })
            })
          }
        }
      }
    },
    [
      calculateSpeed,
      acceptanceOpts,
      opts.mapMatchMaxSnapMeters,
      opts.hardRejectAccuracyM,
      opts.liveKalmanEnabled,
      opts.onFallAbort,
      startElapseTimer,
      commitAcceptedPoint,
    ]
  )

  const addInferredPathPoint = useCallback(() => {
    if (!isRecordingRef.current || isPausedRef.current || stoppingRef.current) return
    if (awaitingStartGateRef.current) return
    const path = mapMatchPathRef.current
    const cum = mapMatchCumRef.current
    if (path.length < 2 || cum.length !== path.length) return
    if (!pathSnapValidRef.current) return
    const now = Date.now()
    if (now - lastRealGpsAtMsRef.current < opts.mapMatchGapTriggerMs) {
      inGapFillingRef.current = false
      return
    }
    if (inGapFillingRef.current) {
      if (now - gapStartMsRef.current > opts.mapMatchGapMaxDurationMs) return
    } else {
      inGapFillingRef.current = true
      gapStartMsRef.current = now
    }
    const totalM = pathTotalMeters(cum)
    if (arclengthAlongRefMRef.current >= totalM - 0.3) return
    const sm = lastSegmentSpeedMpsRef.current
    const sp =
      sm != null && sm > 0.4
        ? Math.min(
            opts.mapMatchInferredMaxSpeedMps,
            Math.max(opts.mapMatchInferredMinSpeedMps, sm)
          )
        : 4
    const newS = Math.min(totalM, arclengthAlongRefMRef.current + sp * 1.0)
    if (newS - arclengthAlongRefMRef.current < 0.15) return
    const pos = pointAtArclength(newS, path, cum)
    if (!pos) return
    arclengthAlongRefMRef.current = newS
    const last = lastPointRef.current
    const t = new Date()
    const p: MapPoint = {
      latitude: pos.latitude,
      longitude: pos.longitude,
      timestamp: t,
      accuracy: 45,
      inferredFromPath: true,
    }
    if (last) {
      const vSeg = impliedSpeedMps(last as MapPointLike, p as MapPointLike)
      if (vSeg != null) lastSegmentSpeedMpsRef.current = vSeg
      lastSegmentBearingRef.current = initialBearingDegrees(
        last.latitude,
        last.longitude,
        p.latitude,
        p.longitude
      )
    }
    commitAcceptedPoint(p)
  }, [
    commitAcceptedPoint,
    opts.mapMatchGapTriggerMs,
    opts.mapMatchGapMaxDurationMs,
    opts.mapMatchInferredMaxSpeedMps,
    opts.mapMatchInferredMinSpeedMps,
  ])

  useEffect(() => {
    if (!isRecording || isPaused || awaitingStartGate) {
      if (mapMatchTickRef.current) {
        clearInterval(mapMatchTickRef.current)
        mapMatchTickRef.current = null
      }
      return
    }
    if (mapMatchPathRef.current.length < 2) {
      if (mapMatchTickRef.current) {
        clearInterval(mapMatchTickRef.current)
        mapMatchTickRef.current = null
      }
      return
    }
    mapMatchTickRef.current = setInterval(() => {
      addInferredPathPoint()
    }, 1000)
    return () => {
      if (mapMatchTickRef.current) {
        clearInterval(mapMatchTickRef.current)
        mapMatchTickRef.current = null
      }
    }
  }, [isRecording, isPaused, awaitingStartGate, addInferredPathPoint])

  const firstFixRef = useRef(true)

  const handlePosition = useCallback(
    (position: GeolocationPosition) => {
      const s = position.coords.speed
      ingestPosition(
        position.coords.latitude,
        position.coords.longitude,
        position.coords.altitude ?? null,
        position.coords.accuracy ?? null,
        new Date(position.timestamp),
        s != null && !Number.isNaN(s) ? s : null
      )
      // Después del primer fix, reiniciar el watcher con maximumAge 1000 para economía.
      if (firstFixRef.current) {
        firstFixRef.current = false
        if (watchIdRef.current !== null) {
          navigator.geolocation.clearWatch(watchIdRef.current)
        }
        watchIdRef.current = navigator.geolocation.watchPosition(
          handlePosition,
          handleError,
          {
            enableHighAccuracy: true,
            maximumAge: 1000,
            timeout: 10000,
          }
        )
      }
    },
    [ingestPosition]
  )

  // Manejar error de GPS
  const handleError = useCallback((err: GeolocationPositionError) => {
    let errorMsg = 'Error de GPS'
    
    switch (err.code) {
      case err.PERMISSION_DENIED:
        errorMsg = 'Permiso de ubicación denegado'
        break
      case err.POSITION_UNAVAILABLE:
        errorMsg = 'Ubicación no disponible'
        break
      case err.TIMEOUT:
        errorMsg = 'Tiempo de espera agotado'
        break
    }

    setError(errorMsg)
    console.error('GPS Error:', errorMsg)
  }, [])

  const startRecording = useCallback(() => {
    if (!Capacitor.isNativePlatform() && !navigator.geolocation) {
      setError('Geolocalización no soportada por este dispositivo')
      return
    }

    setError(null)
    setIsRecording(true)
    setIsPaused(false)
    recordingArmedWallMsRef.current = Date.now()
    const gates = routeGatesRef.current
    if (gates) {
      awaitingStartGateRef.current = true
      setAwaitingStartGate(true)
      setRouteAttemptOffRoute(false)
      setStartGateCrossed(false)
      setFinishCrossed(false)
      finishCrossedRef.current = false
      offRouteTrackerRef.current?.reset()
      checkpointTrackerRef.current?.reset()
      setCheckpointStatus(checkpointTrackerRef.current?.getStatus() ?? null)
      offRouteAbortTriggeredRef.current = false
      prevStartGateSampleRef.current = null
      setDistanceMetersToStart(null)
      setDistanceMetersToEnd(null)
      setStartTime(null)
      elapsedAnchorEpochMsRef.current = null
      routeAttemptGateTimingRef.current = null
      setRouteAttemptGateTiming(null)
      // Inicializar detector dinámico de movimiento con el baseline del rider.
      startGateMotionStateRef.current = createStartGateMotionState(
        lastSegmentSpeedMpsRef.current ?? maxSessionSpeedMps ?? null
      )
      gatePhaseDataRef.current = null
    } else {
      const nowMs = Date.now()
      elapsedAnchorEpochMsRef.current = nowMs
      elapsedWallDisplayRef.current = 0
      setStartTime(new Date(nowMs))
      routeAttemptGateTimingRef.current = null
      setRouteAttemptGateTiming(null)
    }
    setElapsedTime(0)
    setPoints([])
    pointsRef.current = []
    recordedDistanceMRef.current = 0
    setRecordedDistanceM(0)
    lastPointRef.current = null
    lastRawAcceptedRef.current = null
    liveKalmanRef.current.reset()
    liveHmmBufferRef.current = []
    offRouteTrackerRef.current?.reset()
    prevStartGateSampleRef.current = null
    startGateMotionStateRef.current = createStartGateMotionState(null)
    gatePhaseDataRef.current = null
    lastSegmentSpeedMpsRef.current = null
    lastSegmentBearingRef.current = null
    speedSamplesRef.current = []
    arclengthAlongRefMRef.current = 0
    pathSnapValidRef.current = false
    lastRealGpsAtMsRef.current = Date.now()
    inGapFillingRef.current = false
    gapStartMsRef.current = 0
    stoppingRef.current = false
    setMaxSessionSpeedMps(null)
    prevDistanceToEndMRef.current = null
    distanceToEndSmoothRef.current.reset()
    finishAutoStopDoneRef.current = false
    fallDetectorRef.current = createFallDetectorState()
    fallAbortTriggeredRef.current = false
    setStartGateCrossed(false)

    if (Capacitor.isNativePlatform()) {
      bindLiveGpsIngest(ingestPosition)
      void (async () => {
        const ok = await ensureLiveGps((msg) => setError(msg))
        nativeGpsRef.current = getLiveGpsService()
        if (!ok) {
          setIsRecording(false)
          setStartTime(null)
          setElapsedTime(0)
          setAwaitingStartGate(false)
          awaitingStartGateRef.current = false
          recordingArmedWallMsRef.current = null
          elapsedAnchorEpochMsRef.current = null
          startGateMotionStateRef.current = createStartGateMotionState(null)
          gatePhaseDataRef.current = null
          return
        }
        if (!routeGatesRef.current) {
          startElapseTimer()
        }
      })()
    } else {
      // Solicitar la primera posición con maximumAge: 0 para garantizar que sea la ubicación real,
      // no un caché antiguo. El propio handlePosition reiniciará el watcher con maximumAge 1000
      // después de procesar el primer fix entrante.
      watchIdRef.current = navigator.geolocation.watchPosition(
        handlePosition,
        handleError,
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 10000,
        }
      )
      if (!gates) {
        startElapseTimer()
      }
    }
  }, [handlePosition, handleError, ingestPosition, startElapseTimer])

  const stopRecording = useCallback(
    (options?: StopRecordingOptions): Promise<MapPoint[]> => {
      const flushLastFix = options?.flushLastFix !== false
      const skipRouteAttemptValidation = options?.skipRouteAttemptValidation === true
      const stopReason = options?.stopReason ?? 'manual'

      stoppingRef.current = true
      setIsPaused(false)
      setLastStopReason(stopReason)

      const closedPauses = closeOpenPauseIntervals(recordingPauseIntervalsRef.current)
      recordingPauseIntervalsRef.current = closedPauses
      setRecordingPauseIntervals(closedPauses)

      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current)
        watchIdRef.current = null
      }
      stopLiveGps()
      nativeGpsRef.current = null
      if (timerRef.current !== null) {
        clearInterval(timerRef.current)
        timerRef.current = null
      }
      elapsedAnchorEpochMsRef.current = null

      const applyFinishGateTiming = (pts: MapPoint[]): RouteAttemptGateTiming | null => {
        const g = routeGatesRef.current
        const prevTiming = routeAttemptGateTimingRef.current
        if (!g || pts.length < 1) return prevTiming
        const finishRadius = effectiveGateRadiusM(
          pts[pts.length - 1]!.accuracy,
          g.startEndRadiusM
        )
        const gatePts = pts.map((p) => ({
          latitude: p.latitude,
          longitude: p.longitude,
          timestamp: p.timestamp,
          speed: p.speed,
          distM: haversineMeters(p.latitude, p.longitude, g.endLat, g.endLng),
        }))
        const fa = computeFinishApproachMs(gatePts, g.endLat, g.endLng, finishRadius)
        const finishCrossingEpochMs =
          estimateFinishCrossingEpochMs(gatePts, g.endLat, g.endLng, finishRadius) ??
          undefined
        const nextTiming: RouteAttemptGateTiming = prevTiming
          ? { ...prevTiming, finishApproachMs: fa, finishCrossingEpochMs }
          : {
              startOffsetWallMs: 0,
              startOffsetGpsMs: 0,
              finishApproachMs: fa,
              finishCrossingEpochMs,
            }
        routeAttemptGateTimingRef.current = nextTiming
        setRouteAttemptGateTiming(nextTiming)
        return nextTiming
      }

      const deliverStopped = async (fallback: MapPoint[]) => {
        let full = fallback
        try {
          await liveRideJournal.flush()
          const stored = await liveRideJournal.readMapPoints()
          if (stored.length >= 2) full = stored
        } catch (err) {
          console.warn('No se pudo leer la bajada local', err)
        }
        setIsRecording(false)
        setIsPaused(false)
        stoppingRef.current = false
        setAwaitingStartGate(false)
        awaitingStartGateRef.current = false
        let timing = routeAttemptGateTimingRef.current
        // Si ya se cruzó la meta, el gate timing ya está calculado; no recalcular
        // (evita que los puntos post-meta distorsionen el tiempo oficial).
        if (!finishCrossedRef.current && !skipRouteAttemptValidation && full.length > 0) {
          timing = applyFinishGateTiming(full)
        }
        if (!skipRouteAttemptValidation && full.length > 0) {
          opts.onRecordingStopped?.(full, { gateTiming: timing })
        }
        return full
      }

      if (!flushLastFix) {
        return deliverStopped(pointsRef.current.slice())
      }

      return fetchOneShotFix().then((fix) => {
        const base = pointsRef.current
        const next = mergeClosingFix(base, fix)
        if (next.length > base.length) {
          commitAcceptedPoint(next[next.length - 1]!)
        }
        return deliverStopped(next)
      })
    },
    [fetchOneShotFix, mergeClosingFix, opts.onRecordingStopped, commitAcceptedPoint]
  )

  useEffect(() => {
    stopRecordingRef.current = stopRecording
  }, [stopRecording])

  const pauseRecording = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    const anchor = elapsedAnchorEpochMsRef.current
    if (anchor != null) {
      const next = Math.max(0, (Date.now() - anchor) / 1000)
      elapsedWallDisplayRef.current = next
      setElapsedTime(next)
      elapsedAnchorEpochMsRef.current = null
    }

    setIsPaused(true)
    setRecordingPauseIntervals((prev) => {
      const next = startPauseInterval(prev)
      recordingPauseIntervalsRef.current = next
      return next
    })

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current)
      watchIdRef.current = null
    }
    if (!Capacitor.isNativePlatform()) {
      nativeGpsRef.current?.stopSession()
    }
  }, [])

  const resumeRecording = useCallback(() => {
    setIsPaused(false)
    setRecordingPauseIntervals((prev) => {
      const next = endPauseInterval(prev)
      recordingPauseIntervalsRef.current = next
      return next
    })

    if (!awaitingStartGateRef.current) {
      const carry = elapsedWallDisplayRef.current
      elapsedAnchorEpochMsRef.current = Date.now() - carry * 1000
      startElapseTimer()
    } else {
      elapsedAnchorEpochMsRef.current = null
    }

    if (Capacitor.isNativePlatform()) {
      return
    }

    watchIdRef.current = navigator.geolocation.watchPosition(
      handlePosition,
      handleError,
      {
        enableHighAccuracy: true,
        maximumAge: 1000,
        timeout: 10000,
      }
    )
  }, [handlePosition, handleError, startElapseTimer])

  // Limpiar grabación
  const clearRecording = useCallback(() => {
    liveRideJournal.discard()
    stopLiveGps()
    nativeGpsRef.current = null
    setPoints([])
    pointsRef.current = []
    recordedDistanceMRef.current = 0
    setRecordedDistanceM(0)
    setElapsedTime(0)
    setStartTime(null)
    setAwaitingStartGate(false)
    awaitingStartGateRef.current = false
    setRouteAttemptOffRoute(false)
    setDistanceMetersToStart(null)
    setDistanceMetersToEnd(null)
    routeAttemptGateTimingRef.current = null
    setRouteAttemptGateTiming(null)
    recordingArmedWallMsRef.current = null
    elapsedAnchorEpochMsRef.current = null
    elapsedWallDisplayRef.current = 0
    prevDistanceToEndMRef.current = null
    distanceToEndSmoothRef.current.reset()
    finishAutoStopDoneRef.current = false
    fallDetectorRef.current = createFallDetectorState()
    fallAbortTriggeredRef.current = false
    lastPointRef.current = null
    lastRawAcceptedRef.current = null
    liveKalmanRef.current.reset()
    liveHmmBufferRef.current = []
    offRouteTrackerRef.current?.reset()
    checkpointTrackerRef.current?.reset()
    setCheckpointStatus(checkpointTrackerRef.current?.getStatus() ?? null)
    offRouteAbortTriggeredRef.current = false
    startGateCrossedRef.current = false
    finishCrossedRef.current = false
    setFinishCrossed(false)
    setRecordingPauseIntervals([])
    recordingPauseIntervalsRef.current = []
    setLastStopReason(null)
    lastSegmentSpeedMpsRef.current = null
    lastSegmentBearingRef.current = null
    speedSamplesRef.current = []
    arclengthAlongRefMRef.current = 0
    pathSnapValidRef.current = false
    lastRealGpsAtMsRef.current = 0
    inGapFillingRef.current = false
    gapStartMsRef.current = 0
    setMaxSessionSpeedMps(null)
  }, [])

  const adoptLiveRide = useCallback(
    (snapshot: LiveRideSnapshot) => {
      const openPause = snapshot.pauses.some((p) => p.endedAtMs == null)
      pointsRef.current = snapshot.display.slice()
      setPoints(snapshot.display)
      recordedDistanceMRef.current = snapshot.distanceM
      setRecordedDistanceM(snapshot.distanceM)
      lastPointRef.current = snapshot.display[snapshot.display.length - 1] ?? null
      setIsRecording(true)
      isRecordingRef.current = true
      setIsPaused(openPause)
      isPausedRef.current = openPause
      stoppingRef.current = false
      setAwaitingStartGate(snapshot.awaitingStartGate)
      awaitingStartGateRef.current = snapshot.awaitingStartGate
      startGateMotionStateRef.current = createStartGateMotionState(null)
      gatePhaseDataRef.current = null
      setStartGateCrossed(snapshot.startGateCrossed)
      startGateCrossedRef.current = snapshot.startGateCrossed
      setFinishCrossed(snapshot.finishCrossed ?? false)
      finishCrossedRef.current = snapshot.finishCrossed ?? false
      setRouteAttemptOffRoute(snapshot.offRoute)
      routeAttemptGateTimingRef.current = snapshot.gateTiming
      setRouteAttemptGateTiming(snapshot.gateTiming)
      recordingPauseIntervalsRef.current = snapshot.pauses
      setRecordingPauseIntervals(snapshot.pauses)
      recordingArmedWallMsRef.current = snapshot.startedAtMs
      elapsedWallDisplayRef.current = snapshot.elapsedSec
      elapsedAnchorEpochMsRef.current =
        openPause || snapshot.finishCrossed ? null : Date.now() - snapshot.elapsedSec * 1000
      setElapsedTime(snapshot.elapsedSec)
      setStartTime(new Date(snapshot.startedAtMs))
      if (timerRef.current !== null) {
        clearInterval(timerRef.current)
        timerRef.current = null
      }
      if (!openPause && !snapshot.awaitingStartGate && !snapshot.finishCrossed) startElapseTimer()
      if (Capacitor.isNativePlatform()) {
        bindLiveGpsIngest(ingestPosition)
        void ensureLiveGps((msg) => setError(msg)).then(() => {
          nativeGpsRef.current = getLiveGpsService()
        })
      }
    },
    [ingestPosition, startElapseTimer]
  )

  const abandonLiveResume = useCallback(() => {
    liveRideJournal.discard()
    stopLiveGps()
    nativeGpsRef.current = null
    setIsRecording(false)
    isRecordingRef.current = false
    setPoints([])
    pointsRef.current = []
  }, [])

  // Exportar puntos (vista del mapa). El guardado lee la base local.
  const exportPoints = useCallback(() => {
    return points
  }, [points])

  useEffect(() => {
    const syncOnForeground = () => {
      if (document.visibilityState !== 'visible') return
      if (!isRecordingRef.current || isPausedRef.current) return
      if (elapsedAnchorEpochMsRef.current == null) return
      applyElapsedFromWallClock()
      const gapMs = Date.now() - lastRealGpsAtMsRef.current
      if (gapMs > 12_000 && nativeGpsRef.current) {
        void fetchOneShotFix().then((fix) => {
          if (!fix || !isRecordingRef.current || isPausedRef.current) return
          ingestPosition(
            fix.latitude,
            fix.longitude,
            fix.altitude,
            fix.accuracy,
            fix.timestamp ?? new Date(),
            fix.speed
          )
        })
      } else {
        lastRealGpsAtMsRef.current = Date.now()
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void liveRideJournal.flush()
      syncOnForeground()
    }
    document.addEventListener('visibilitychange', onVisibility)
    let removeAppResume: (() => void) | undefined
    let removeAppPause: (() => void) | undefined
    if (Capacitor.isNativePlatform()) {
      void App.addListener('resume', syncOnForeground).then((h) => {
        removeAppResume = () => {
          void h.remove()
        }
      })
      void App.addListener('pause', () => {
        void liveRideJournal.flush()
      }).then((h) => {
        removeAppPause = () => {
          void h.remove()
        }
      })
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      removeAppResume?.()
      removeAppPause?.()
    }
  }, [applyElapsedFromWallClock, fetchOneShotFix, ingestPosition])

  useEffect(() => {
    if (!isRecording && !liveRideJournal.isActive()) return
    bindLiveGpsIngest(ingestPosition)
    if (!Capacitor.isNativePlatform()) return
    if (!liveGpsIsRunning()) {
      void ensureLiveGps((msg) => setError(msg)).then(() => {
        nativeGpsRef.current = getLiveGpsService()
      })
      return
    }
    nativeGpsRef.current = getLiveGpsService()
  }, [ingestPosition, isRecording])

  useEffect(() => {
    return () => {
      if (liveRideJournal.isActive() || peekLiveRide()) return
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current)
      }
      stopLiveGps()
      nativeGpsRef.current = null
      if (timerRef.current !== null) {
        clearInterval(timerRef.current)
      }
    }
  }, [])

  return {
    isRecording,
    isPaused,
    points,
    startTime,
    elapsedTime,
    currentAccuracy,
    currentSpeed,
    maxSessionSpeedMps,
    error,
    awaitingStartGate,
    routeAttemptOffRoute,
    distanceMetersToStart,
    distanceMetersToEnd,
    routeAttemptGateTiming,
    startGateCrossed,
    finishCrossed,
    recordingPauseIntervals,
    lastStopReason,
    recordedDistanceM,
    checkpointStatus,
    startRecording,
    stopRecording,
    pauseRecording,
    resumeRecording,
    clearRecording,
    exportPoints,
    adoptLiveRide,
    abandonLiveResume,
    getTrackerState,
    restoreTrackerState,
  }
}


