import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export type Hero4SessionDownloadedClip = {
  path: string
  name: string
  size: number
}

export type Hero4SessionDevice = {
  id: string
  name: string
  ip: string
}

export type Hero4SessionSessionStatus = {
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

export type OpenHero4SessionPlugin = {
  /** Escanea HEROs4 Session (WiFi/BLE). */
  scan(): Promise<{ devices: Hero4SessionDevice[] }>
  stopScan(): Promise<void>
  /** Conecta al GoPro HERO4 Session (WiFi HTTP). */
  connect(options: {
    deviceId: string
    withWifi?: boolean
  }): Promise<Hero4SessionDevice & { wifiSsid?: string; wifiBound?: boolean }>
  disconnect(): Promise<void>
  /** Enciende shutter de la cámara (start recording). */
  startShutter(): Promise<void>
  /** Apaga shutter de la cámara (stop recording). */
  stopShutter(): Promise<void>
  /** Une WiFi sobre la cámara (para descarga de medios). */
  ensureWifiForMedia(): Promise<{ wifiBound: boolean }>
  releaseMediaWifi(): Promise<{ wifiBound: boolean }>
  getSessionStatus(): Promise<Hero4SessionSessionStatus>
  listMedia(): Promise<{ items: Array<{ path: string; name: string; folder: string; size: number; createdAtMs: number; modifiedAtMs: number }> }>
  downloadMedia(options: { path: string }): Promise<{ files: Hero4SessionDownloadedClip[] }>
  downloadRideClips(options: {
    sinceEpochMs?: number
    untilEpochMs?: number
  }): Promise<{ files: Hero4SessionDownloadedClip[] }>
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
  /** Solicita permisos de la cámara. */
  requestGoProPermissions?(): Promise<{
    allOk: boolean
  }>
  /** Enciende WiFi del teléfono. */
  ensureWifiRadioOn(): Promise<{ enabled: boolean; alreadyOn?: boolean }>
}

/** Plugin nativo para GoPro HERO4 Session (Android). En web Capacitor rechaza las llamadas. */
export const OpenHero4Session = registerPlugin<OpenHero4SessionPlugin>('OpenHero4Session')
