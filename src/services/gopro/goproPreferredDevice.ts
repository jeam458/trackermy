const PREFERRED_KEY = 'patt:gopro-preferred-device-v1'

export type PreferredGoProDevice = {
  id: string
  name: string
  savedAt: number
}

export function readPreferredGoProDevice(): PreferredGoProDevice | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(PREFERRED_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as PreferredGoProDevice
    if (!parsed?.id || typeof parsed.id !== 'string') return null
    return parsed
  } catch {
    return null
  }
}

export function writePreferredGoProDevice(device: { id: string; name: string } | null) {
  if (typeof window === 'undefined') return
  try {
    if (!device) {
      localStorage.removeItem(PREFERRED_KEY)
      return
    }
    const row: PreferredGoProDevice = {
      id: device.id,
      name: device.name,
      savedAt: Date.now(),
    }
    localStorage.setItem(PREFERRED_KEY, JSON.stringify(row))
  } catch {
    /* noop */
  }
}
