export type Insta360ConnectionState =
  | 'idle'
  | 'scanning'
  | 'connecting'
  | 'ready'
  | 'recording'
  | 'error'

export type Insta360Device = {
  id: string
  name: string
  ip?: string
  rssi?: number
}

export type Insta360EncodingListener = (encoding: boolean) => void

export type Insta360Bridge = {
  readonly kind: 'mock' | 'native' | 'stub'
  isAvailable(): boolean
  scan(onDevice: (device: Insta360Device) => void): Promise<void>
  stopScan(): Promise<void>
  connect(deviceId: string, options?: { withWifi?: boolean }): Promise<Insta360Device>
  disconnect(): Promise<void>
  startShutter(): Promise<void>
  stopShutter(): Promise<void>
  ensureWifiForMedia?(): Promise<void>
  releaseMediaWifi?(): Promise<void>
  subscribeEncodingActive(listener: Insta360EncodingListener): () => void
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

export const INSTA360_MOCK_STORAGE_KEY = 'patt:insta360-mock'

export type Insta360RidePhase = {
  gpsRecording: boolean
  gpsPaused: boolean
  startGateCrossed: boolean
  hasPublishedGates: boolean
  /** Tras cruzar la meta: la Insta360 sigue grabando aunque el GPS se detenga. */
  finishCrossed?: boolean
}
