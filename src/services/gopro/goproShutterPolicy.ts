import type { GoProRidePhase } from './goproTypes'

/**
 * El obturador de la GoPro sigue al GPS:
 * - Ruta publicada: REC al cruzar el start gate.
 * - Ruta libre: REC al arrancar el GPS (tras countdown).
 * - Pausa GPS: stop (nuevo clip al reanudar).
 */
export function shouldGoProShutterBeActive(phase: GoProRidePhase): boolean {
  if (phase.gpsPaused) return false
  // Tras cruzar la meta, la GoPro sigue grabando aunque el GPS se haya detenido.
  if (phase.finishCrossed) return phase.startGateCrossed
  if (!phase.gpsRecording) return false
  if (phase.hasPublishedGates) return phase.startGateCrossed
  return true
}
