import type { GoProBridge, GoProDevice, GoProEncodingListener } from './goproTypes'

const MOCK_DEVICES: GoProDevice[] = [
  { id: 'mock-hero11', name: 'GoPro HERO11 Black', rssi: -42 },
  { id: 'mock-hero12', name: 'GoPro HERO12 Black', rssi: -55 },
]

export function createMockGoProBridge(): GoProBridge {
  let scanTimer: ReturnType<typeof setTimeout> | null = null
  let connected: GoProDevice | null = null
  let encoding = false
  const listeners = new Set<GoProEncodingListener>()

  const emitEncoding = (next: boolean) => {
    encoding = next
    listeners.forEach((fn) => fn(next))
  }

  return {
    kind: 'mock',
    isAvailable: () => true,
    async scan(onDevice) {
      if (scanTimer) clearTimeout(scanTimer)
      await new Promise<void>((resolve) => {
        scanTimer = setTimeout(() => {
          MOCK_DEVICES.forEach(onDevice)
          resolve()
        }, 420)
      })
    },
    async stopScan() {
      if (scanTimer) {
        clearTimeout(scanTimer)
        scanTimer = null
      }
    },
    async connect(deviceId, _options) {
      const device = MOCK_DEVICES.find((d) => d.id === deviceId) ?? {
        id: deviceId,
        name: 'GoPro (simulación)',
      }
      await new Promise((r) => setTimeout(r, 280))
      connected = device
      encoding = false
      return device
    },
    async disconnect() {
      if (encoding) emitEncoding(false)
      connected = null
    },
    async ensureWifiForMedia() {
      if (!connected) throw new Error('No hay GoPro conectada')
    },
    async releaseMediaWifi() {},
    async startShutter() {
      if (!connected) throw new Error('No hay GoPro conectada')
      emitEncoding(true)
    },
    async stopShutter() {
      if (!connected) return
      emitEncoding(false)
    },
    subscribeEncodingActive(listener) {
      listeners.add(listener)
      listener(encoding)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
