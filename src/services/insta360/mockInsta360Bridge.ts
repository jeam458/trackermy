import type {
  Insta360Bridge,
  Insta360Device,
  Insta360EncodingListener,
} from './insta360Types'

export function createMockInsta360Bridge(): Insta360Bridge {
  const listeners = new Set<Insta360EncodingListener>()
  let encoding = false

  const emitEncoding = (next: boolean) => {
    encoding = next
    listeners.forEach((fn) => fn(next))
  }

  return {
    kind: 'mock',
    isAvailable: () => true,
    async scan(onDevice) {
      // Simula una cámara Insta360 detectada
      onDevice({
        id: 'insta360-mock-001',
        name: 'Insta360 ONE X3 (Simulada)',
        ip: '192.168.42.1',
      })
    },
    async stopScan() {
      /* noop */
    },
    async connect(deviceId) {
      encoding = false
      return { id: deviceId, name: 'Insta360 (Simulada)' }
    },
    async disconnect() {
      if (encoding) emitEncoding(false)
    },
    async ensureWifiForMedia() {
      /* noop en mock */
    },
    async releaseMediaWifi() {
      /* noop en mock */
    },
    async startShutter() {
      emitEncoding(true)
    },
    async stopShutter() {
      emitEncoding(false)
    },
    subscribeEncodingActive(listener) {
      listeners.add(listener)
      listener(encoding)
      return () => {
        listeners.delete(listener)
      }
    },
    async getSessionStatus() {
      return {
        paired: true,
        wifiBound: true,
        encoding,
        busy: false,
        batteryPercent: 85,
        deviceId: 'insta360-mock-001',
        deviceName: 'Insta360 ONE X3 (Simulada)',
        wifiSsid: 'Insta360_PRO_XXXXX',
        rideGpsRecording: encoding,
        rideGpsPaused: false,
      }
    },
  }
}
