export type GoProConnectionState =
  | 'idle'
  | 'scanning'
  | 'connecting'
  | 'ready'
  | 'recording'
  | 'error'

export type GoProDevice = {
  id: string
  name: string
  rssi?: number
}

export type GoProEncodingListener = (encoding: boolean) => void

export type GoProBridge = {
  readonly kind: 'mock' | 'native' | 'stub'
  isAvailable(): boolean
  scan(onDevice: (device: GoProDevice) => void): Promise<void>
  stopScan(): Promise<void>
  connect(deviceId: string, options?: { withWifi?: boolean; pin?: string }): Promise<GoProDevice>
  disconnect(): Promise<void>
  startShutter(): Promise<void>
  stopShutter(): Promise<void>
  ensureWifiForMedia?(): Promise<void>
  releaseMediaWifi?(): Promise<void>
  subscribeEncodingActive(listener: GoProEncodingListener): () => void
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

export const GOPRO_MOCK_STORAGE_KEY = 'patt:gopro-mock'

export type GoProRidePhase = {
  gpsRecording: boolean
  gpsPaused: boolean
  startGateCrossed: boolean
  hasPublishedGates: boolean
  /** Tras cruzar la meta: la GoPro sigue grabando aunque el GPS se detenga. */
  finishCrossed?: boolean
}
