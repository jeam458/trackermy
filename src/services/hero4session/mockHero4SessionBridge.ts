import type {
  Hero4SessionBridge,
  Hero4SessionDevice,
  Hero4SessionEncodingListener,
} from './hero4SessionTypes'

export function createMockHero4SessionBridge(): Hero4SessionBridge {
  const listeners = new Set<Hero4SessionEncodingListener>()
  let encoding = false

  const emitEncoding = (next: boolean) => {
    encoding = next
    listeners.forEach((fn) => fn(next))
  }

  return {
    kind: 'mock',
    isAvailable: () => true,
    async scan(onDevice) {
      onDevice({
        id: 'hero4-mock-001',
        name: 'GoPro HERO4 Session (Simulado)',
        ip: '10.5.5.9',
      })
    },
    async stopScan() {
      /* noop */
    },
    async connect(deviceId) {
      encoding = false
      return { id: deviceId, name: 'HERO4 Session (Simulado)', ip: '10.5.5.9' }
    },
    async disconnect() {
      if (encoding) emitEncoding(false)
    },
    async ensureWifiForMedia() {
      /* noop */
    },
    async releaseMediaWifi() {
      /* noop */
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
        deviceId: 'hero4-mock-001',
        deviceName: 'HERO4 Session (Simulado)',
        wifiSsid: '',
        rideGpsRecording: encoding,
        rideGpsPaused: false,
      }
    },
  }
}
