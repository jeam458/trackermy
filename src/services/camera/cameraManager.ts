import { Capacitor } from '@capacitor/core'
import { OpenGoPro } from '@/plugins/openGoPro'
import { getGoProBridge } from '../gopro/goproBridge'
import type { GoProBridge } from '../gopro/goproTypes'
import { importRideVideoFromGoPro } from '../gopro/importRideVideoFromGoPro'

export type CameraType = 'gopro' | 'insta360' | 'hero4session'

let cameraType: CameraType = 'gopro'

export function setCameraType(type: CameraType): void {
  cameraType = type
}

export function getCameraType(): CameraType {
  return cameraType
}

/**
 * Devuelve el bridge unificado de cámara (soporta GoPro HERO9+, GoPro HERO4 Session e Insta360
 * automáticamente desde un único escaneo y modal).
 */
export function getActiveCameraBridge(): GoProBridge {
  return getGoProBridge()
}

export function isCameraAvailable(): boolean {
  return getActiveCameraBridge().isAvailable()
}

export async function importRideVideoFromCamera(options: {
  rideSessionId: string
  attemptId?: string | null
  sinceEpochMs?: number
  untilEpochMs?: number
  videoGpsOffsetMs?: number
  onProgress?: (phase: 'download' | 'save', current: number, total: number) => void
}): Promise<import('../gopro/localRideVideoStore').LocalRideClip[]> {
  return importRideVideoFromGoPro(options)
}

export async function syncRidePhaseWithCamera(params: {
  gpsRecording: boolean
  gpsPaused: boolean
  startGateCrossed: boolean
  hasPublishedGates: boolean
  finishCrossed?: boolean
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    await OpenGoPro.syncRidePhase({
      gpsRecording: params.gpsRecording,
      gpsPaused: params.gpsPaused,
      startGateCrossed: params.startGateCrossed,
      hasPublishedGates: params.hasPublishedGates,
      finishCrossed: params.finishCrossed,
    })
  } catch {
    /* plugin viejo o no implementado */
  }
}

export async function requestCameraPermissions(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    await OpenGoPro.requestGoProPermissions()
  } catch {
    /* plugin viejo */
  }
}
