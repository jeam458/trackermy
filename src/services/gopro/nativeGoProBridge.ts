import { Capacitor } from '@capacitor/core'
import { OpenGoPro, type GoProCameraMediaItem, type GoProDownloadedClip } from '@/plugins/openGoPro'
import type { GoProBridge, GoProDevice, GoProEncodingListener } from './goproTypes'
import {
  ensureGoProBluetoothOn,
  prepareGoProWifiForMedia,
  releaseGoProWifiAfterMedia,
} from './goproRadioPolicy'

function pluginError(e: unknown): Error {
  const raw = e instanceof Error ? e.message : String(e)
  if (/not implemented|unimplemented|plugin is not implemented/i.test(raw)) {
    return new Error(
      'OpenGoPro nativo no está en este APK. Regenera el APK (fase 2) o usa simulación.',
    )
  }
  return e instanceof Error ? e : new Error(raw || 'Error de GoPro')
}

export function createNativeGoProBridge(): GoProBridge {
  const listeners = new Set<GoProEncodingListener>()
  let encoding = false
  let nativeUnsub: { remove: () => Promise<void> } | null = null

  const emitEncoding = (next: boolean) => {
    encoding = next
    listeners.forEach((fn) => fn(next))
  }

  const ensureNativeListener = async () => {
    if (nativeUnsub || !Capacitor.isNativePlatform()) return
    nativeUnsub = await OpenGoPro.addListener('encodingActive', (ev) => {
      emitEncoding(Boolean(ev?.active))
    })
  }

  return {
    kind: 'native',
    isAvailable: () => true,
    async scan(onDevice) {
      try {
        await ensureNativeListener()
        const { devices } = await OpenGoPro.scan()
        devices.forEach(onDevice)
      } catch (e) {
        throw pluginError(e)
      }
    },
    async stopScan() {
      try {
        await OpenGoPro.stopScan()
      } catch {
        /* stop opcional */
      }
    },
    async connect(deviceId, options) {
      try {
        await ensureNativeListener()
        await ensureGoProBluetoothOn()
        const withWifi = options?.withWifi !== false
        if (withWifi) {
          // Solo si el radio está off pedirá panel; si ya está on, connect hace bind silencioso.
          try {
            await OpenGoPro.ensureWifiRadioOn()
          } catch {
            /* el connect puede reintentar con diálogo */
          }
        }
        const device: GoProDevice = await OpenGoPro.connect({
          deviceId,
          withWifi,
          pin: options?.pin,
        })
        encoding = false
        return device
      } catch (e) {
        throw pluginError(e)
      }
    },
    async disconnect() {
      try {
        await releaseGoProWifiAfterMedia()
        await OpenGoPro.disconnect()
      } finally {
        if (encoding) emitEncoding(false)
      }
    },
    async ensureWifiForMedia() {
      try {
        await prepareGoProWifiForMedia()
      } catch (e) {
        throw pluginError(e)
      }
    },
    async releaseMediaWifi() {
      try {
        await releaseGoProWifiAfterMedia()
      } catch (e) {
        throw pluginError(e)
      }
    },
    async startShutter() {
      try {
        await OpenGoPro.startShutter()
        emitEncoding(true)
      } catch (e) {
        throw pluginError(e)
      }
    },
    async stopShutter() {
      try {
        await OpenGoPro.stopShutter()
      } catch (e) {
        throw pluginError(e)
      } finally {
        emitEncoding(false)
      }
    },
    subscribeEncodingActive(listener) {
      listeners.add(listener)
      listener(encoding)
      return () => {
        listeners.delete(listener)
      }
    },
    async getSessionStatus() {
      try {
        await ensureNativeListener()
        return await OpenGoPro.getSessionStatus()
      } catch {
        return null
      }
    },
  }
}

export async function downloadNativeRideClips(options: {
  sinceEpochMs?: number
  untilEpochMs?: number
}): Promise<GoProDownloadedClip[]> {
  try {
    await prepareGoProWifiForMedia()
    try {
      const { files } = await OpenGoPro.downloadRideClips(options)
      return files ?? []
    } finally {
      await releaseGoProWifiAfterMedia()
    }
  } catch (e) {
    throw pluginError(e)
  }
}

/** Lista galería: abre Wi‑Fi/AP y lo deja listo para descargas; no suelta al terminar. */
export async function listNativeCameraMedia(): Promise<GoProCameraMediaItem[]> {
  try {
    await prepareGoProWifiForMedia()
    const { items } = await OpenGoPro.listMedia()
    return items ?? []
  } catch (e) {
    throw pluginError(e)
  }
}

/** Un path: asume Wi‑Fi ya preparado (o lo prepara). No suelta AP (lote / galería). */
export async function downloadNativeMediaByPath(path: string): Promise<GoProDownloadedClip[]> {
  try {
    await prepareGoProWifiForMedia()
    const { files } = await OpenGoPro.downloadMedia({ path })
    return files ?? []
  } catch (e) {
    throw pluginError(e)
  }
}

export async function releaseNativeGoProMediaWifi(): Promise<void> {
  try {
    await releaseGoProWifiAfterMedia()
  } catch (e) {
    throw pluginError(e)
  }
}
