'use client'

import { useCallback, useEffect, useRef } from 'react'

/**
 * Hook de auto-pausa por inactividad GPS.
 *
 * Detecta cuando el rider se detiene (velocidad ≈ 0 por N segundos)
 * y pausa automáticamente la grabación. Cuando el rider se mueve de nuevo,
 * reanuda automáticamente.
 *
 * Funciona 100% offline (usa GPS local). No requiere Bluetooth ni servidor.
 *
 * El GoPro sigue automáticamente porque el shutter policy depende de gpsPaused.
 */
export function useGpsInactivityPause(options: {
  /** Si está grabando (no pausado, no detenido). */
  isRecording: boolean
  /** Si está pausado. */
  isPaused: boolean
  /** Velocidad actual en m/s (o null). */
  currentSpeed: number | null
  /** Si está esperando el start gate (no pausar durante armado). */
  awaitingStartGate: boolean
  /** Callback para pausar. */
  onPause: () => void
  /** Callback para reanudar. */
  onResume: () => {
    // Verificar que haya velocidad real antes de reanudar (umbral: 0.5 m/s ≈ 1.8 km/h)
    // Esto evita reanuados falsos por pequeños movimientos o balanceo de la bicicleta
    const hasRealSpeed = currentSpeed != null && currentSpeed > motionSpeedMps
    if (hasRealSpeed) {
      inactivityAutoPausedRef.current = false
      resumeRecording()
      if (squadSession.isInSquad && squadSession.isHost) {
        void squadSession.resumeSession()
      }
    }
  /** Si está en squad (para no auto-pausar si el líder pausó manualmente). */
  isInSquad: boolean
  /** Si el rider fue auto-pausado (para distinguir de pausa manual). */
  autoPausedRef: React.MutableRefObject<boolean>
  /** Umbral de inactividad en ms (default 5000). */
  inactivityThresholdMs?: number
  /** Velocidad mínima para considerar "movimiento" (default 0.5 m/s). */
  motionSpeedMps?: number
  /** Velocidad máxima para considerar "detenido" (default 0.3 m/s). */
  stoppedSpeedMps?: number
}) {
  const {
    isRecording,
    isPaused,
    currentSpeed,
    awaitingStartGate,
    onPause,
    onResume,
    isInSquad,
    autoPausedRef,
    inactivityThresholdMs = 5000,
    motionSpeedMps = 0.5,
    stoppedSpeedMps = 0.3,
  } = options

  const lastMotionMsRef = useRef<number>(Date.now())
  const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearInactivityTimer = useCallback(() => {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current)
      inactivityTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    // Solo actuar cuando está grabando (no pausado, no detenido, no esperando gate).
    if (!isRecording || isPaused || awaitingStartGate) {
      clearInactivityTimer()
      return
    }

    const speed = currentSpeed ?? 0

    if (speed >= motionSpeedMps) {
      // Rider se mueve → actualizar último movimiento.
      lastMotionMsRef.current = Date.now()

      // Si estaba auto-pausado, reanudar.
      if (autoPausedRef.current) {
        autoPausedRef.current = false
        onResume()
      }
      clearInactivityTimer()
    } else if (speed <= stoppedSpeedMps) {
      // Rider detenido → programar auto-pause si no se mueve en N segundos.
      if (!inactivityTimerRef.current) {
        inactivityTimerRef.current = setTimeout(() => {
          // Verificar que sigue detenido antes de pausar.
          // (El efecto se re-ejecutará con el nuevo currentSpeed.)
          if (isRecording && !isPaused && !awaitingStartGate) {
            autoPausedRef.current = true
            onPause()
          }
          inactivityTimerRef.current = null
        }, inactivityThresholdMs)
      }
    }

    return () => {
      clearInactivityTimer()
    }
  }, [
    isRecording,
    isPaused,
    currentSpeed,
    awaitingStartGate,
    onPause,
    onResume,
    autoPausedRef,
    inactivityThresholdMs,
    motionSpeedMps,
    stoppedSpeedMps,
    clearInactivityTimer,
  ])

  // Limpiar al desmontar.
  useEffect(() => {
    return () => clearInactivityTimer()
  }, [clearInactivityTimer])
}