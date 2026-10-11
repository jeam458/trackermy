import { Capacitor } from '@capacitor/core'
import { OpenGoPro } from '@/plugins/openGoPro'

const ROTATION_KEY = 'blu3:clip-rotation-v1'

function readRotationMap(): Record<string, number> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(ROTATION_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, number>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function getStoredClipRotation(clipId: string): number | null {
  const v = readRotationMap()[clipId]
  return typeof v === 'number' && Number.isFinite(v) ? normalizeDegrees(v) : null
}

export function setStoredClipRotation(clipId: string, degrees: number) {
  if (typeof window === 'undefined') return
  const map = readRotationMap()
  map[clipId] = normalizeDegrees(degrees)
  try {
    localStorage.setItem(ROTATION_KEY, JSON.stringify(map))
  } catch {
    /* quota */
  }
}

export function normalizeDegrees(deg: number): number {
  const n = ((Math.round(deg) % 360) + 360) % 360
  if (n === 90 || n === 180 || n === 270) return n
  return 0
}

export function nextRotation(deg: number): number {
  return normalizeDegrees(deg + 90)
}

/** Lee rotación del MP4 vía plugin nativo; 0 en web / si falla. */
export async function detectNativeVideoRotation(path: string): Promise<number> {
  if (!Capacitor.isNativePlatform() || !path?.trim()) return 0
  try {
    const { degrees } = await OpenGoPro.getVideoRotation({ path: path.trim() })
    return normalizeDegrees(degrees)
  } catch {
    return 0
  }
}

/** Copia el clip a la galería del teléfono (Movies/BLU3). */
export async function saveLocalClipToPhoneGallery(options: {
  path: string
  displayName?: string
}): Promise<{ contentUri: string; displayName: string }> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Guardar en galería solo está disponible en el APK Android.')
  }
  return OpenGoPro.saveToGallery({
    path: options.path,
    displayName: options.displayName,
  })
}
