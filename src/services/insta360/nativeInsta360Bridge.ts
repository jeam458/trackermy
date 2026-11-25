import { Capacitor } from '@capacitor/core'
import { OpenInsta360, type Insta360DownloadedClip } from '@/plugins/openInsta360'
import type {
  Insta360Bridge,
  Insta360Device,
  Insta360EncodingListener,
} from './insta360Types'

function pluginError(e: unknown): Error {
  const raw = e instanceof Error ? e.message : String(e)
  if (/not implemented|unimplemented|plugin is not implemented/i.test(raw)) {
    return new Error(
      'OpenInsta360 nativo no está en este APK/IPA. Regenera la app nativa o usa simulación.',
    )
  }
  return e instanceof Error ? e : new Error(raw || 'Error de Insta360')
}

export function createNativeInsta360Bridge(): Insta360Bridge {
  const listeners = new Set<Insta360EncodingListener>()
  let encoding = false
  let nativeUnsub: { remove: () => Promise<void> } | null = null

  const emitEncoding = (next: boolean) => {
    encoding = next
    listeners.forEach((fn) => fn(next))
  }

  const ensureNativeListener = async () => {
    if (nativeUnsub || !Capacitor.isNativePlatform()) return
    nativeUnsub = await OpenInsta360.addListener('encodingActive', (ev) => {
      emitEncoding(Boolean(ev?.active))
    })
  }

  return {
    kind: 'native',
    isAvailable: () => true,
    async scan(onDevice) {
      try {
        await ensureNativeListener()
        const { devices } = await OpenInsta360.scan()
        devices.forEach(onDevice)
      } catch (e) {
        throw pluginError(e)
      }
    },
    async stopScan() {
      try {
        await OpenInsta360.stopScan()
      } catch {
        /* stop opcional */
      }
    },
    async connect(deviceId, options) {
      try {
        await ensureNativeListener()
        const withWifi = options?.withWifi !== false
        if (withWifi) {
          try {
            await OpenInsta360.ensureWifiRadioOn()
          } catch {
            /* el connect puede reintentar con diálogo */
          }
        }
        const device: Insta360Device = await OpenInsta360.connect({
          deviceId,
          withWifi,
        })
        encoding = false
        return device
      } catch (e) {
        throw pluginError(e)
      }
    },
    async disconnect() {
      try {
        await OpenInsta360.releaseMediaWifi()
        await OpenInsta360.disconnect()
      } finally {
        if (encoding) emitEncoding(false)
      }
    },
    async ensureWifiForMedia() {
      try {
        await OpenInsta360.ensureWifiForMedia()
      } catch (e) {
        throw pluginError(e)
      }
    },
    async releaseMediaWifi() {
      try {
        await OpenInsta360.releaseMediaWifi()
      } catch (e) {
        throw pluginError(e)
      }
    },
    async startShutter() {
      try {
        await OpenInsta360.startShutter()
        emitEncoding(true)
      } catch (e) {
        throw pluginError(e)
      }
    },
    async stopShutter() {
      try {
        await OpenInsta360.stopShutter()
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
        return await OpenInsta360.getSessionStatus()
      } catch {
        return null
      }
    },
  }
}

export async function downloadNativeInsta360RideClips(options: {
  sinceEpochMs?: number
  untilEpochMs?: number
}): Promise<Insta360DownloadedClip[]> {
  try {
    await OpenInsta360.ensureWifiForMedia()
    try {
      const { files } = await OpenInsta360.downloadRideClips(options)
      return files ?? []
    } finally {
      await OpenInsta360.releaseMediaWifi()
    }
  } catch (e) {
    throw pluginError(e)
  }
}

export async function listNativeInsta360CameraMedia(): Promise<
  { path: string; name: string; folder: string; size: number; createdAtMs: number; modifiedAtMs: number }[]
> {
  try {
    await OpenInsta360.ensureWifiForMedia()
    const { items } = await OpenInsta360.listMedia()
    return items ?? []
  } catch (e) {
    throw pluginError(e)
  }
}

export async function downloadNativeInsta360MediaByPath(path: string): Promise<
  Insta360DownloadedClip[]
> {
  try {
    await OpenInsta360.ensureWifiForMedia()
    const { files } = await OpenInsta360.downloadMedia({ path })
    return files ?? []
  } catch (e) {
    throw pluginError(e)
  }
}

export async function releaseNativeInsta360MediaWifi(): Promise<void> {
  try {
    await OpenInsta360.releaseMediaWifi()
  } catch (e) {
    throw pluginError(e)
  }
}
