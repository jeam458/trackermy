import { Capacitor } from '@capacitor/core'
import { PattRide } from '@/plugins/pattRide'
import {
  ensureLocationForRecording,
  openAppLocationSettings,
  type LocationPreflightResult,
} from '@/services/recordingLocationPreflight'

export type NativeRideReadinessResult =
  | { ok: true; batteryWarning?: string; locationWarning?: string }
  | {
      ok: false
      message: string
      openSettings?: boolean
      openLocationSettings?: boolean
      openBatterySettings?: boolean
      needsBatteryExemption?: boolean
    }

/**
 * Comprueba permisos y ajustes para grabar con pantalla apagada (APK Android).
 * La optimización de batería avisa pero no bloquea el inicio (el ciclista puede seguir).
 */
export async function ensureNativeRideReadiness(): Promise<NativeRideReadinessResult> {
  const loc: LocationPreflightResult = await ensureLocationForRecording()
  if (!loc.ok) {
    return {
      ok: false,
      message: loc.message,
      openSettings: loc.openSettings,
      openLocationSettings: loc.openLocationSettings,
    }
  }

  const locationWarning = loc.message

  if (!Capacitor.isNativePlatform()) {
    return { ok: true, locationWarning }
  }

  try {
    await PattRide.requestPostNotifications()
  } catch {
    /* no bloquea */
  }

  try {
    const { ignoring } = await PattRide.isIgnoringBatteryOptimizations()
    if (!ignoring) {
      return {
        ok: true,
        locationWarning,
        batteryWarning:
          'Para que el GPS y la GoPro no se corten con la pantalla apagada, excluye BLU3 de la optimización de batería.',
      }
    }
  } catch {
    /* plugin ausente */
  }

  return { ok: true, locationWarning }
}

export async function openRideBatterySettings(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    await PattRide.openBatteryOptimizationSettings()
  } catch {
    /* noop */
  }
}

export async function requestRideBatteryExemption(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    await PattRide.requestIgnoreBatteryOptimizations()
  } catch {
    await openRideBatterySettings()
  }
}

export { openAppLocationSettings }
