'use client'

import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { MapPoint } from '@/components/routes/RouteMapEditor'
import { indexedDBService } from '@/services/IndexedDBService'
import { syncManager } from '@/services/SyncManager'
import { GPSTrackingService, GPSReading } from '@/services/GPSTrackingService'
import {
  DEFAULT_GPS_RECORDING_ACCEPTANCE_OPTIONS,
  evaluateGpsRecordingSample,
  type GpsSegmentState,
} from '@/lib/gpsSampleAcceptance'

export interface GPSTrackPoint extends MapPoint {
  timestamp: Date
  speed: number // m/s
  heading: number | null // degrees
}

export interface TrackingState {
  // Estados del flujo
  step: 'set-start' | 'set-end' | 'tracking' | 'paused' | 'completed'
  
  // Puntos GPS
  startPoint: GPSTrackPoint | null
  endPoint: GPSTrackPoint | null
  trackPoints: GPSTrackPoint[]
  
  // Estado de tracking
  isTracking: boolean
  isPaused: boolean
  accuracy: number | null
  currentSpeed: number // m/s
  averageSpeed: number // m/s
  maxSpeed: number // m/s
  
  // Métricas en tiempo real
  distanceTraveled: number // metros
  elapsedTime: number // segundos
  pointsCount: number
  
  // Control de velocidad para pausas automáticas
  isStopped: boolean // detectado por velocidad baja
  stopDuration: number // segundos detenido
  
  // Estado de conexión y sincronización
  isOnline: boolean
  isOfflineMode: boolean
  syncStatus: 'idle' | 'syncing' | 'success' | 'error' | 'waiting'
  pendingSync: boolean
  
  // Errores
  error: string | null
  gpsSignalLost: boolean
}

export interface TrackingConfig {
  // Velocidad mínima para considerar movimiento (m/s)
  minMovementSpeed?: number // default: 0.5 m/s (~1.8 km/h)
  
  // Tiempo mínimo de pausa para detener tracking (ms)
  minStopDuration?: number // default: 5000ms (5 segundos)
  
  // Intervalo de muestreo GPS (ms)
  samplingInterval?: number // default: 2000ms (2 segundos)
  
  // Precisión máxima aceptable (metros)
  maxAccuracyThreshold?: number // default: 30 metros
  
  // Distancia mínima entre puntos (metros) - para evitar duplicados
  minDistanceBetweenPoints?: number // default: 5 metros
  
  // Ventana de tiempo para promediar velocidad (ms)
  speedAveragingWindow?: number // default: 10000ms (10 segundos)
}

const DEFAULT_CONFIG: Required<TrackingConfig> = {
  minMovementSpeed: 0.5, // ~1.8 km/h (caminando lento)
  minStopDuration: 5000, // 5 segundos
  samplingInterval: 2000, // 2 segundos
  maxAccuracyThreshold: 30, // 30 metros
  minDistanceBetweenPoints: 5, // 5 metros
  speedAveragingWindow: 10000, // 10 segundos
}

// Calcular distancia Haversine entre dos puntos (en metros)
function calculateDistance(point1: MapPoint, point2: MapPoint): number {
  const R = 6371000 // Radio de la Tierra en metros
  const dLat = ((point2.latitude - point1.latitude) * Math.PI) / 180
  const dLng = ((point2.longitude - point1.longitude) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((point1.latitude * Math.PI) / 180) *
      Math.cos((point2.latitude * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

export function useMobileGPSTracker(config?: TrackingConfig) {
  const cfg = { ...DEFAULT_CONFIG, ...config }
  
  const [state, setState] = useState<TrackingState>({
    step: 'set-start',
    startPoint: null,
    endPoint: null,
    trackPoints: [],
    isTracking: false,
    isPaused: false,
    accuracy: null,
    currentSpeed: 0,
    averageSpeed: 0,
    maxSpeed: 0,
    distanceTraveled: 0,
    elapsedTime: 0,
    pointsCount: 0,
    isStopped: false,
    stopDuration: 0,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    isOfflineMode: false,
    syncStatus: 'idle',
    pendingSync: false,
    error: null,
    gpsSignalLost: false,
  })

  useEffect(() => {
    stepRef.current = state.step
  }, [state.step])

  // Refs para tracking
  const watchIdRef = useRef<number | null>(null)
  const startTimeRef = useRef<Date | null>(null)
  const lastPointRef = useRef<GPSTrackPoint | null>(null)
  const lastValidPointRef = useRef<GPSTrackPoint | null>(null)
  const segmentStateRef = useRef<GpsSegmentState>({
    lastSegmentSpeedMps: null,
    lastSegmentBearingDeg: null,
  })
  const stepRef = useRef<TrackingState['step']>('set-start')
  const speedHistoryRef = useRef<number[]>([])
  const stopStartTimeRef = useRef<Date | null>(null)
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null)
  const isTrackingRef = useRef(false)
  const gpsServiceRef = useRef<GPSTrackingService>(new GPSTrackingService())

  // Calcular velocidad entre dos puntos
  const calculateSpeed = useCallback((point1: GPSTrackPoint, point2: GPSTrackPoint): number => {
    const distance = calculateDistance(point1, point2)
    const timeDiff = (point2.timestamp.getTime() - point1.timestamp.getTime()) / 1000 // segundos
    if (timeDiff === 0) return 0
    return distance / timeDiff // m/s
  }, [])

  // Muestreo y filtrado: mismo criterio que /routes/record (evaluateGpsRecordingSample)

  // Actualizar métricas en tiempo real
  const updateMetrics = useCallback(() => {
    if (!startTimeRef.current) return

    const elapsed = (Date.now() - startTimeRef.current.getTime()) / 1000
    const distance = state.distanceTraveled
    
    // Calcular velocidad promedio
    const avgSpeed = elapsed > 0 ? distance / elapsed : 0
    
    setState(prev => ({
      ...prev,
      elapsedTime: elapsed,
      averageSpeed: avgSpeed,
    }))
  }, [state.distanceTraveled])

  // Iniciar timer de métricas
  const startMetricsTimer = useCallback(() => {
    if (timerIntervalRef.current) return
    
    timerIntervalRef.current = setInterval(() => {
      updateMetrics()
    }, 1000)
  }, [updateMetrics])

  // Detener timer de métricas
  const stopMetricsTimer = useCallback(() => {
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current)
      timerIntervalRef.current = null
    }
  }, [])

  // Procesar nueva ubicación GPS (mismo filtrado que useGPSRecorder)
  const processLocationUpdate = useCallback(
    (reading: GPSReading) => {
      const { latitude, longitude, altitude, accuracy, speed, heading, timestamp } = reading
      if (stepRef.current !== 'tracking' && stepRef.current !== 'paused') return

      const newPoint: GPSTrackPoint = {
        latitude,
        longitude,
        altitude: altitude ?? undefined,
        accuracy: accuracy ?? undefined,
        timestamp,
        speed: speed ?? 0,
        heading,
      }

      const last = lastValidPointRef.current
      const evalIn = last
        ? {
            latitude: last.latitude,
            longitude: last.longitude,
            altitude: last.altitude,
            accuracy: last.accuracy,
            timestamp: last.timestamp,
          }
        : null
      const evalOut = evaluateGpsRecordingSample(
        evalIn,
        {
          latitude: newPoint.latitude,
          longitude: newPoint.longitude,
          altitude: newPoint.altitude,
          accuracy: newPoint.accuracy,
          timestamp: newPoint.timestamp,
        },
        segmentStateRef.current,
        DEFAULT_GPS_RECORDING_ACCEPTANCE_OPTIONS
      )

      const timeDiffS =
        last && newPoint.timestamp && last.timestamp
          ? (newPoint.timestamp.getTime() - last.timestamp.getTime()) / 1000
          : 0.001
      const distS =
        last != null
          ? calculateDistance(last, newPoint)
          : 0
      const calculatedSpeed = timeDiffS > 0 ? distS / timeDiffS : 0

      if (!evalOut.accept) {
        if (last) {
          setState((prev) => {
            if (prev.step !== 'tracking' && prev.step !== 'paused') return prev
            return { ...prev, accuracy: newPoint.accuracy ?? null, currentSpeed: calculatedSpeed }
          })
        }
        return
      }

      setState((prev) => {
        if (prev.step !== 'tracking' && prev.step !== 'paused') return prev

        if (last) {
          if (calculatedSpeed < cfg.minMovementSpeed) {
            if (!prev.isStopped) {
              stopStartTimeRef.current = new Date()
              return {
                ...prev,
                isStopped: true,
                stopDuration: 0,
                currentSpeed: calculatedSpeed,
                accuracy: newPoint.accuracy ?? null,
              }
            }
            const stopDuration = stopStartTimeRef.current
              ? new Date().getTime() - stopStartTimeRef.current.getTime()
              : 0
            if (stopDuration >= cfg.minStopDuration && !prev.isPaused) {
              return {
                ...prev,
                isPaused: true,
                step: 'paused' as const,
                stopDuration,
                currentSpeed: calculatedSpeed,
                accuracy: newPoint.accuracy ?? null,
              }
            }
            return {
              ...prev,
              stopDuration,
              currentSpeed: calculatedSpeed,
              accuracy: newPoint.accuracy ?? null,
            }
          }

          let newState = {
            ...prev,
            isStopped: false,
            stopDuration: 0,
            currentSpeed: calculatedSpeed,
            accuracy: newPoint.accuracy ?? null,
          }
          if (prev.isPaused) {
            stopStartTimeRef.current = null
            newState = { ...newState, isPaused: false, step: 'tracking' as const }
          }

          if (calculatedSpeed >= cfg.minMovementSpeed) {
            const distance = distS
            speedHistoryRef.current.push(calculatedSpeed)
            speedHistoryRef.current = speedHistoryRef.current.filter(
              (_, idx) => idx > speedHistoryRef.current.length - 10
            )
            const maxSpeedN = Math.max(prev.maxSpeed, calculatedSpeed)
            lastValidPointRef.current = newPoint
            segmentStateRef.current = evalOut.nextSegment
            return {
              ...newState,
              trackPoints: [...prev.trackPoints, newPoint],
              distanceTraveled: prev.distanceTraveled + distance,
              pointsCount: prev.pointsCount + 1,
              maxSpeed: maxSpeedN,
            }
          }

          return newState
        }

        // Primer punto aceptado del tramo
        lastValidPointRef.current = newPoint
        segmentStateRef.current = evalOut.nextSegment
        return {
          ...prev,
          trackPoints: [newPoint],
          pointsCount: 1,
          accuracy: newPoint.accuracy ?? null,
          currentSpeed: newPoint.speed ?? 0,
        }
      })
    },
    [cfg]
  )

  // Iniciar watch de posición GPS
  const startGPSWatch = useCallback(() => {
    gpsServiceRef.current.startSession(
      processLocationUpdate,
      (errorMsg) => {
        console.error('Error de GPSTrackingService:', errorMsg)
        setState(prev => ({
          ...prev,
          error: errorMsg,
          gpsSignalLost: true,
        }))
      },
      true, // enableHighAccuracy
      0, // maximumAge
      15000 // timeout
    )
    isTrackingRef.current = true
  }, [processLocationUpdate])

  // Detener watch de posición GPS
  const stopGPSWatch = useCallback(() => {
    gpsServiceRef.current.stopSession()
    isTrackingRef.current = false
  }, [])

  // Establecer punto de partida
  const setStartPoint = useCallback(() => {
    if (!navigator.geolocation) {
      setState(prev => ({
        ...prev,
        error: 'Geolocalización no soportada',
      }))
      return
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, altitude, accuracy, speed, heading } = position.coords
        const point: GPSTrackPoint = {
          latitude,
          longitude,
          altitude: altitude ?? undefined,
          accuracy: accuracy ?? undefined,
          timestamp: new Date(position.timestamp),
          speed: speed ?? 0,
          heading,
        }

        setState(prev => ({
          ...prev,
          startPoint: point,
          step: 'set-end',
          error: null,
        }))
      },
      (error) => {
        let errorMsg = 'No se pudo obtener la ubicación: '
        switch (error.code) {
          case error.PERMISSION_DENIED:
            errorMsg += 'Permite el acceso a ubicación'
            break
          case error.POSITION_UNAVAILABLE:
            errorMsg += 'Ubicación no disponible'
            break
          case error.TIMEOUT:
            errorMsg += 'Timeout. Intenta de nuevo'
            break
          default:
            errorMsg += 'Error desconocido'
        }
        setState(prev => ({
          ...prev,
          error: errorMsg,
        }))
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    )
  }, [])

  // Establecer punto de llegada
  const setEndPoint = useCallback(() => {
    if (!navigator.geolocation) {
      setState(prev => ({
        ...prev,
        error: 'Geolocalización no soportada',
      }))
      return
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, altitude, accuracy, speed, heading } = position.coords
        const point: GPSTrackPoint = {
          latitude,
          longitude,
          altitude: altitude ?? undefined,
          accuracy: accuracy ?? undefined,
          timestamp: new Date(position.timestamp),
          speed: speed ?? 0,
          heading,
        }

        setState(prev => ({
          ...prev,
          endPoint: point,
          step: 'tracking',
          error: null,
        }))

        // Iniciar tracking automáticamente (track en blanco, mismo filtrado que record)
        lastValidPointRef.current = null
        segmentStateRef.current = { lastSegmentSpeedMps: null, lastSegmentBearingDeg: null }
        startTimeRef.current = new Date()
        startGPSWatch()
        startMetricsTimer()
      },
      (error) => {
        let errorMsg = 'No se pudo obtener la ubicación: '
        switch (error.code) {
          case error.PERMISSION_DENIED:
            errorMsg += 'Permite el acceso a ubicación'
            break
          case error.POSITION_UNAVAILABLE:
            errorMsg += 'Ubicación no disponible'
            break
          case error.TIMEOUT:
            errorMsg += 'Timeout. Intenta de nuevo'
            break
          default:
            errorMsg += 'Error desconocido'
        }
        setState(prev => ({
          ...prev,
          error: errorMsg,
        }))
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    )
  }, [startGPSWatch, startMetricsTimer])

  // Pausar tracking
  const pauseTracking = useCallback(() => {
    stopGPSWatch()
    stopMetricsTimer()
    setState(prev => ({
      ...prev,
      isPaused: true,
      step: 'paused',
    }))
  }, [stopGPSWatch, stopMetricsTimer])

  // Reanudar tracking
  const resumeTracking = useCallback(() => {
    setState(prev => ({
      ...prev,
      isPaused: false,
      step: 'tracking',
    }))
    startGPSWatch()
    startMetricsTimer()
  }, [startGPSWatch, startMetricsTimer])

  // Detener tracking y completar
  const completeTracking = useCallback(async () => {
    stopGPSWatch()
    stopMetricsTimer()

    // Guardar en IndexedDB para modo offline
    const isOnline = navigator.onLine
    
    setState(prev => ({
      ...prev,
      step: 'completed',
      isTracking: false,
      isPaused: false,
      isOnline,
      isOfflineMode: !isOnline,
      pendingSync: !isOnline,
    }))

    if (state.startPoint && state.endPoint && state.trackPoints.length >= 2) {
      const sessionId = `draft-${Date.now()}`
      try {
        await indexedDBService.saveSession({
          id: sessionId,
          userId: null,
          name: null,
          description: null,
          difficulty: null,
          isPublic: false,
          startPoint: JSON.stringify({
            latitude: state.startPoint.latitude,
            longitude: state.startPoint.longitude,
          }),
          endPoint: JSON.stringify({
            latitude: state.endPoint.latitude,
            longitude: state.endPoint.longitude,
          }),
          status: 'in-progress',
          syncAttempts: 0,
          lastSyncAttempt: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          metadata: JSON.stringify({ type: 'capture-draft' }),
        })
        await indexedDBService.savePointsBatch(
          state.trackPoints.map((point, index) => ({
            sessionId,
            latitude: point.latitude,
            longitude: point.longitude,
            altitude: point.altitude ?? null,
            accuracy: point.accuracy ?? null,
            speed: point.speed,
            heading: point.heading,
            timestamp: point.timestamp.toISOString(),
            orderIndex: index,
            synced: false,
          }))
        )
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem('patt:capture-draft-id', sessionId)
        }
      } catch (error) {
        console.error('Error guardando el trazado en el teléfono', error)
      }
    }
  }, [stopGPSWatch, stopMetricsTimer, state.startPoint, state.endPoint, state.trackPoints])

  // Cancelar y reiniciar todo
  const cancelTracking = useCallback(() => {
    stopGPSWatch()
    stopMetricsTimer()
    
    // Limpiar refs
    startTimeRef.current = null
    lastPointRef.current = null
    lastValidPointRef.current = null
    segmentStateRef.current = { lastSegmentSpeedMps: null, lastSegmentBearingDeg: null }
    speedHistoryRef.current = []
    stopStartTimeRef.current = null
    
    setState({
      step: 'set-start',
      startPoint: null,
      endPoint: null,
      trackPoints: [],
      isTracking: false,
      isPaused: false,
      accuracy: null,
      currentSpeed: 0,
      averageSpeed: 0,
      maxSpeed: 0,
      distanceTraveled: 0,
      elapsedTime: 0,
      pointsCount: 0,
      isStopped: false,
      stopDuration: 0,
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      isOfflineMode: false,
      syncStatus: 'idle',
      pendingSync: false,
      error: null,
      gpsSignalLost: false,
    })
  }, [stopGPSWatch, stopMetricsTimer])

  // Limpiar al desmontar
  useEffect(() => {
    return () => {
      stopGPSWatch()
      stopMetricsTimer()
    }
  }, [stopGPSWatch, stopMetricsTimer])

  // Inicializar sync manager y escuchar cambios
  useEffect(() => {
    // Inicializar sync manager
    syncManager.init({
      onStateChange: (syncState) => {
        setState(prev => ({
          ...prev,
          isOnline: syncState.isOnline,
          syncStatus: syncState.syncStatus,
          pendingSync: syncState.pendingSessions > 0,
          isOfflineMode: !syncState.isOnline,
        }))
      },
      onSyncComplete: (syncedCount) => {
        console.log(`✅ ${syncedCount} sesiones sincronizadas`)
        setState(prev => ({
          ...prev,
          pendingSync: false,
        }))
      },
    })

    // Actualizar estado inicial de conexión
    const handleOnline = () => {
      setState(prev => ({
        ...prev,
        isOnline: true,
        isOfflineMode: false,
        error: null,
      }))
    }

    const handleOffline = () => {
      setState(prev => ({
        ...prev,
        isOnline: false,
        isOfflineMode: true,
        error: 'Sin conexión. Los datos se guardan localmente.',
      }))
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  return {
    state,
    actions: {
      setStartPoint,
      setEndPoint,
      pauseTracking,
      resumeTracking,
      completeTracking,
      cancelTracking,
    },
  }
}
