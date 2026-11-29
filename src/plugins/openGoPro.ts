import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { GoProDevice } from '@/services/gopro/goproTypes'

export type GoProDownloadedClip = {
  path: string
  name: string
  size: number
}

export type GoProCameraMediaItem = {
  path: string
  name: string
  folder: string
  size: number
  createdAtMs: number
  modifiedAtMs: number
}

export type GoProSessionStatus = {
  paired: boolean
  wifiBound: boolean
  encoding: boolean
  busy: boolean
  batteryPercent: number
  deviceId: string
  deviceName: string
  wifiSsid: string
  rideGpsRecording: boolean
  rideGpsPaused: boolean
}

export type OpenGoProPlugin = {
  scan(): Promise<{ devices: GoProDevice[] }>
  stopScan(): Promise<void>
  connect(options: {
    deviceId: string
    /** false = solo BLE (bajada). true/omitido = BLE + Wi‑Fi (lab / media). */
    withWifi?: boolean
    /** PIN de emparejamiento WiFi de GoPro HERO4 Session (4–6 dígitos). */
    pin?: string
  }): Promise<GoProDevice & { wifiSsid?: string; wifiBound?: boolean; bleOnly?: boolean }>
  disconnect(): Promise<void>
  startShutter(): Promise<void>
  stopShutter(): Promise<void>
  /** Bluetooth on (siempre con sesión GoPro). */
  ensureBluetoothOn(): Promise<{ enabled: boolean; alreadyOn?: boolean }>
  /** Radio Wi‑Fi del teléfono on (solo descarga). */
  ensureWifiRadioOn(): Promise<{ enabled: boolean; alreadyOn?: boolean }>
  /** Une Wi‑Fi AP solo cuando hace falta listar/descargar clips. */
  ensureWifiForMedia(): Promise<{ wifiBound: boolean; alreadyBound?: boolean }>
  /** Suelta AP GoPro / bind Wi‑Fi; mantiene BLE. */
  releaseMediaWifi(): Promise<{ wifiBound: boolean; bleConnected: boolean }>
  getSessionStatus(): Promise<GoProSessionStatus>
  checkPermissionsStatus(): Promise<{
    bluetoothScan: boolean
    bluetoothConnect: boolean
    nearbyWifi: boolean
    fineLocation: boolean
    allOk: boolean
    sdkInt?: number
  }>
  requestGoProPermissions(): Promise<{
    bluetoothScan: boolean
    bluetoothConnect: boolean
    nearbyWifi: boolean
    fineLocation: boolean
    allOk: boolean
  }>
  openAppPermissionSettings(): Promise<void>
  /** Borra la caché WiFi de HERO4 y abre ajustes para eliminar una red duplicada. */
  repairLegacyWifi(): Promise<void>
  listMedia(): Promise<{ items: GoProCameraMediaItem[] }>
  downloadMedia(options: { path: string }): Promise<{ files: GoProDownloadedClip[] }>
  downloadRideClips(options: {
    sinceEpochMs?: number
    untilEpochMs?: number
  }): Promise<{ files: GoProDownloadedClip[] }>
  /** Copia el MP4 a Movies/BLU3 (galería del sistema / Google Fotos). */
  saveToGallery(options: {
    path: string
    displayName?: string
  }): Promise<{ contentUri: string; displayName: string }>
  /** Rotación embebida del archivo (0 | 90 | 180 | 270). */
  getVideoRotation(options: { path: string }): Promise<{ degrees: number }>
  /** Reescribe un MP4 aplicando rotación (0/90/180/270) sin re-codificar. */
  rotateVideo(options: { inputPath: string; degrees: number }): Promise<{ path: string }>
  /** Re-codifica un MP4 con rotación y filtros básicos (brightness, contrast, saturation). */
  editVideo(options: {
    inputPath: string
    degrees: number
    brightness?: number
    contrast?: number
    saturation?: number
  }): Promise<{ path: string }>
  /** Re-codifica a una copia ligera para compartir/descargar. */
  compressVideo(options: { inputPath: string; maxDimension?: number }): Promise<{ path: string }>
  syncRidePhase(options: {
    gpsRecording: boolean
    gpsPaused: boolean
    startGateCrossed: boolean
    hasPublishedGates: boolean
    finishCrossed?: boolean
  }): Promise<void>
  addListener(
    eventName: 'encodingActive',
    listenerFunc: (event: { active: boolean }) => void,
  ): Promise<PluginListenerHandle>
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (event: { phase: string; current: number; total: number }) => void,
  ): Promise<PluginListenerHandle>
}

/** Plugin nativo Android (fase 2). En web Capacitor rechaza las llamadas. */
export const OpenGoPro = registerPlugin<OpenGoProPlugin>('OpenGoPro')
