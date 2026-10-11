import type { GoProRidePhase } from './goproTypes'

/**
 * El obturador de la GoPro sigue al GPS:
 * - Ruta publicada: REC al cruzar el start gate.
 * - Ruta libre: REC al arrancar el GPS (tras countdown).
 * - Pausa GPS: stop (nuevo clip al reanudar).
 */
export function shouldGoProShutterBeActive(phase: GoProRidePhase): boolean {
  if (!phase.gpsRecording || phase.gpsPaused) return false
  if (phase.hasPublishedGates) return phase.startGateCrossed
  return true
}
