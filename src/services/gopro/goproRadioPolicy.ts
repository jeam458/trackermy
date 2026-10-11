/**
 * Política de radios BLU3 ↔ GoPro (batería + UX):
 *
 * Interno (sin preguntar): GPS watch on/off, bind/suelta AP si Wi‑Fi ya está ON, BLE si ya está ON.
 * Solo diálogo de sistema si el radio BT/Wi‑Fi del teléfono está apagado.
 * Toasts informativos al activar/liberar (no sustituyen permisos).
 */

import { Capacitor } from '@capacitor/core'
import { OpenGoPro } from '@/plugins/openGoPro'
import { toast } from '@/lib/toast'

const TOAST_MS = 2800

export async function ensureGoProBluetoothOn(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  const r = await OpenGoPro.ensureBluetoothOn()
  if (!r.alreadyOn) {
    toast.info('Bluetooth', 'Activado para la GoPro', { duration: TOAST_MS })
  }
}

/**
 * Prepara Wi‑Fi para media: BT + bind al AP.
 * Toast solo cuando establece el enlace (no si ya estaba unido).
 */
export async function prepareGoProWifiForMedia(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  await ensureGoProBluetoothOn()
  const r = await OpenGoPro.ensureWifiForMedia()
  if (!r.alreadyBound) {
    toast.info('Wi‑Fi', 'Conectado a la GoPro para descargar clips', { duration: TOAST_MS })
  }
}

/** Tras descargar: suelta Wi‑Fi/AP internamente; BLE sigue. */
export async function releaseGoProWifiAfterMedia(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    const r = await OpenGoPro.releaseMediaWifi()
    if (!r.wifiBound) {
      toast.info('Wi‑Fi', 'Red de la GoPro liberada', { duration: TOAST_MS })
    }
  } catch {
    /* plugin viejo */
  }
}
