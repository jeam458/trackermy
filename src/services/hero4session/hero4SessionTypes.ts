export type Hero4SessionConnectionState =
  | 'idle'
  | 'scanning'
  | 'connecting'
  | 'ready'
  | 'recording'
  | 'error'

export type Hero4SessionDevice = {
  id: string
  name: string
  ip: string
  rssi?: number
}

export type Hero4SessionEncodingListener = (encoding: boolean) => void

export type Hero4SessionBridge = {
  readonly kind: 'mock' | 'native' | 'stub'
  isAvailable(): boolean
  scan(onDevice: (device: Hero4SessionDevice) => void): Promise<void>
  stopScan(): Promise<void>
  connect(deviceId: string, options?: { withWifi?: boolean }): Promise<Hero4SessionDevice>
  disconnect(): Promise<void>
  startShutter(): Promise<void>
  stopShutter(): Promise<void>
  ensureWifiForMedia?(): Promise<void>
  releaseMediaWifi?(): Promise<void>
  subscribeEncodingActive(listener: Hero4SessionEncodingListener): () => void
  getSessionStatus?(): Promise<{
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
  } | null>
}

export const HERO4_SESSION_MOCK_STORAGE_KEY = 'patt:hero4-session-mock'

export type Hero4SessionRidePhase = {
  gpsRecording: boolean
  gpsPaused: boolean
  startGateCrossed: boolean
  hasPublishedGates: boolean
  /** Tras cruzar la meta: la cámara sigue grabando aunque el GPS se detenga. */
  finishCrossed?: boolean
}
