import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export type Insta360Device = {
  id: string
  name: string
  ip?: string
}

export type Insta360MediaItem = {
  path: string
  name: string
  folder: string
  size: number
  createdAtMs: number
  modifiedAtMs: number
}

export type Insta360DownloadedClip = {
  path: string
  name: string
  size: number
}

export type Insta360SessionStatus = {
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

export type OpenInsta360Plugin = {
  /** Escanea cámaras Insta360 cercanas por WiFi/BLE. */
  scan(): Promise<{ devices: Insta360Device[] }>
  stopScan(): Promise<void>
  /** Conecta a la cámara. withWifi opcional para vincular WiFi. */
  connect(options: {
    deviceId: string
    withWifi?: boolean
  }): Promise<Insta360Device & { wifiSsid?: string; wifiBound?: boolean }>
  disconnect(): Promise<void>
  startShutter(): Promise<void>
  stopShutter(): Promise<void>
  ensureWifiRadioOn(): Promise<{ enabled: boolean; alreadyOn?: boolean }>
  ensureWifiForMedia(): Promise<{ wifiBound: boolean; alreadyBound?: boolean }>
  releaseMediaWifi(): Promise<{ wifiBound: boolean; bleConnected: boolean }>
  getSessionStatus(): Promise<Insta360SessionStatus>
  listMedia(): Promise<{ items: Insta360MediaItem[] }>
  downloadMedia(options: { path: string }): Promise<{ files: Insta360DownloadedClip[] }>
  downloadRideClips(options: {
    sinceEpochMs?: number
    untilEpochMs?: number
  }): Promise<{ files: Insta360DownloadedClip[] }>
  addListener(
    eventName: 'encodingActive',
    listenerFunc: (event: { active: boolean }) => void,
  ): Promise<PluginListenerHandle>
  /** Sincroniza fase del recorrido (GPS, gates, finish). */
  syncRidePhase?(options: {
    gpsRecording: boolean
    gpsPaused: boolean
    startGateCrossed: boolean
    hasPublishedGates: boolean
    finishCrossed?: boolean
  }): Promise<void>
  /** Solicita permisos de cámara (Bluetooth, WiFi, ubicación). */
  requestGoProPermissions?(): Promise<{
    bluetoothScan: boolean
    bluetoothConnect: boolean
    nearbyWifi: boolean
    fineLocation: boolean
    changeWifi: boolean
    wifiState: boolean
    allOk: boolean
  }>
}

/** Plugin nativo para Insta360 (Android/iOS). En web Capacitor rechaza las llamadas. */
export const OpenInsta360 = registerPlugin<OpenInsta360Plugin>('OpenInsta360')
