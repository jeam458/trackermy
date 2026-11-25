import { Capacitor } from '@capacitor/core'
import { OpenGoPro } from '@/plugins/openGoPro'
import { OpenInsta360 } from '@/plugins/openInsta360'
import { getGoProBridge } from '../gopro/goproBridge'
import type { GoProBridge } from '../gopro/goproTypes'
import { importRideVideoFromGoPro } from '../gopro/importRideVideoFromGoPro'
import { getInsta360Bridge } from '../insta360/insta360Bridge'
import type { Insta360Bridge } from '../insta360/insta360Types'
import { importRideVideoFromInsta360 } from '../insta360/importInsta360Video'

export type CameraType = 'gopro' | 'insta360'

const CAMERA_TYPE_KEY = 'patt:camera-type-v1'

let cameraType: CameraType = 'gopro'

function readSavedCameraType(): CameraType {
  if (typeof localStorage === 'undefined') return 'gopro'
  try {
    const raw = localStorage.getItem(CAMERA_TYPE_KEY)
    if (raw === 'insta360') return 'insta360'
    return 'gopro'
  } catch {
    return 'gopro'
  }
}

cameraType = readSavedCameraType()

/**
 * Selecciona qué cámara controlar. La UI de la app no cambia: los mismos
 * botones y estados funcionan con GoPro o Insta360 indistintamente.
 */
export function setCameraType(type: CameraType): void {
  cameraType = type
  try {
    localStorage.setItem(CAMERA_TYPE_KEY, type)
  } catch {
    /* noop */
  }
}

/**
 * Devuelve el tipo de cámara actualmente seleccionada.
 */
export function getCameraType(): CameraType {
  return cameraType
}

/**
 * Devuelve el bridge de la cámara activa (GoPro o Insta360).
 * Ambos implementan la misma interfaz de métodos: scan, connect,
 * disconnect, startShutter, stopShutter, etc.
 */
export function getActiveCameraBridge(): GoProBridge | Insta360Bridge {
  if (cameraType === 'insta360') {
    return getInsta360Bridge()
  }
  return getGoProBridge()
}

/**
 * Verifica si hay una cámara disponible (GoPro o Insta360 según la selección).
 */
export function isCameraAvailable(): boolean {
  return getActiveCameraBridge().isAvailable()
}

/**
 * Importa videos de la cámara activa tras un intento de ruta.
 * Delegan en la implementación de GoPro o Insta360 según la selección.
 */
export async function importRideVideoFromCamera(options: {
  rideSessionId: string
  attemptId?: string | null
  sinceEpochMs?: number
  untilEpochMs?: number
  videoGpsOffsetMs?: number
  onProgress?: (phase: 'download' | 'save', current: number, total: number) => void,
}): Promise<import('../gopro/localRideVideoStore').LocalRideClip[]> {
  if (cameraType === 'insta360') {
    return importRideVideoFromInsta360(options)
  }
  return importRideVideoFromGoPro(options)
}

/**
 * Sincroniza la fase del recorrido con la cámara activa (GPS recording, paused, gates, finish).
 * No-op si el plugin nativo no lo soporta.
 */
export async function syncRidePhaseWithCamera(params: {
  gpsRecording: boolean
  gpsPaused: boolean
  startGateCrossed: boolean
  hasPublishedGates: boolean
  finishCrossed?: boolean
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    if (cameraType === 'insta360') {
      await OpenInsta360.syncRidePhase?.({
        gpsRecording: params.gpsRecording,
        gpsPaused: params.gpsPaused,
        startGateCrossed: params.startGateCrossed,
        hasPublishedGates: params.hasPublishedGates,
        finishCrossed: params.finishCrossed,
      })
    } else {
      await OpenGoPro.syncRidePhase({
        gpsRecording: params.gpsRecording,
        gpsPaused: params.gpsPaused,
        startGateCrossed: params.startGateCrossed,
        hasPublishedGates: params.hasPublishedGates,
        finishCrossed: params.finishCrossed,
      })
    }
  } catch {
    /* plugin viejo o no implementado */
  }
}

/**
 * Solicita permisos de la cámara activa (Bluetooth, WiFi, ubicación).
 */
export async function requestCameraPermissions(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    if (cameraType === 'insta360') {
      await OpenInsta360.requestGoProPermissions?.()
    } else {
      await OpenGoPro.requestGoProPermissions()
    }
  } catch {
    /* plugin viejo */
  }
}

