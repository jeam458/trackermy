import { Capacitor } from '@capacitor/core'
import { OpenHero4Session, type Hero4SessionDownloadedClip } from '@/plugins/openHero4Session'
import type {
  Hero4SessionBridge,
  Hero4SessionDevice,
  Hero4SessionEncodingListener,
} from './hero4SessionTypes'

function pluginError(e: unknown): Error {
  const raw = e instanceof Error ? e.message : String(e)
  if (/not implemented|unimplemented|plugin is not implemented/i.test(raw)) {
    return new Error(
      'OpenHero4Session nativo no está en este APK/IPA. Regenera la app nativa o usa simulación.',
    )
  }
  return e instanceof Error ? e : new Error(raw || 'Error de GoPro HERO4 Session')
}

export function createNativeHero4SessionBridge(): Hero4SessionBridge {
  const listeners = new Set<Hero4SessionEncodingListener>()
  let encoding = false
  let nativeUnsub: { remove: () => Promise<void> } | null = null

  const emitEncoding = (next: boolean) => {
    encoding = next
    listeners.forEach((fn) => fn(next))
  }

  const ensureNativeListener = async () => {
    if (nativeUnsub || !Capacitor.isNativePlatform()) return
    nativeUnsub = await OpenHero4Session.addListener('encodingActive', (ev) => {
      emitEncoding(Boolean(ev?.active))
    })
  }

  return {
    kind: 'native',
    isAvailable: () => true,
    async scan(onDevice) {
      try {
        await ensureNativeListener()
        const { devices } = await OpenHero4Session.scan()
        devices.forEach((d) => onDevice(d))
      } catch (e) {
        throw pluginError(e)
      }
    },
    async stopScan() {
      try {
        await OpenHero4Session.stopScan()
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
            await OpenHero4Session.ensureWifiRadioOn()
          } catch {
            /* el connect puede reintentar */
          }
        }
        const device: Hero4SessionDevice = await OpenHero4Session.connect({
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
        await OpenHero4Session.disconnect()
      } finally {
        if (encoding) emitEncoding(false)
      }
    },
    async ensureWifiForMedia() {
      try {
        await OpenHero4Session.ensureWifiForMedia()
      } catch (e) {
        throw pluginError(e)
      }
    },
    async releaseMediaWifi() {
      try {
        await OpenHero4Session.releaseMediaWifi()
      } catch (e) {
        throw pluginError(e)
      }
    },
    async startShutter() {
      try {
        await OpenHero4Session.startShutter()
        emitEncoding(true)
      } catch (e) {
        throw pluginError(e)
      }
    },
    async stopShutter() {
      try {
        await OpenHero4Session.stopShutter()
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
        return await OpenHero4Session.getSessionStatus()
      } catch {
        return null
      }
    },
  }
}

export async function downloadNativeHero4SessionRideClips(options: {
  sinceEpochMs?: number
  untilEpochMs?: number
}): Promise<Hero4SessionDownloadedClip[]> {
  try {
    await OpenHero4Session.ensureWifiForMedia()
    try {
      const { files } = await OpenHero4Session.downloadRideClips(options)
      return files ?? []
    } finally {
      await OpenHero4Session.releaseMediaWifi()
    }
  } catch (e) {
    throw pluginError(e)
  }
}

export async function listNativeHero4SessionMedia(): Promise<
  Array<{ path: string; name: string; folder: string; size: number; createdAtMs: number; modifiedAtMs: number }>
> {
  try {
    await OpenHero4Session.ensureWifiForMedia()
    const { items } = await OpenHero4Session.listMedia()
    return items ?? []
  } catch (e) {
    throw pluginError(e)
  }
}

export async function downloadNativeHero4SessionMediaByPath(path: string): Promise<
  Hero4SessionDownloadedClip[]
> {
  try {
    await OpenHero4Session.ensureWifiForMedia()
    const { files } = await OpenHero4Session.downloadMedia({ path })
    return files ?? []
  } catch (e) {
    throw pluginError(e)
  }
}

export async function releaseNativeHero4SessionMediaWifi(): Promise<void> {
  try {
    await OpenHero4Session.releaseMediaWifi()
  } catch (e) {
    throw pluginError(e)
  }
}
