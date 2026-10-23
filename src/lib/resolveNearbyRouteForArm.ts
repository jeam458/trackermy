import { haversineMeters } from '@/lib/gpsRecordingMath'
import { isCloseEnoughToArmStart } from '@/lib/startArmProximity'

export type NearbyArmRouteCandidate = {
  id: string
  name: string
  startCoord: [number, number]
}

export type NearbyArmRouteHit = NearbyArmRouteCandidate & {
  distanceM: number
}

/**
 * Elige la ruta publicada cuyo partidor está en zona de armado.
 * Pensado para Rider + GoPro con el teléfono guardado: sin UI de confirmación.
 * Si hay varias en zona, gana la más cercana.
 */
export function resolveNearbyRouteForArm(input: {
  latitude: number
  longitude: number
  accuracyM?: number | null
  routes: NearbyArmRouteCandidate[]
}): NearbyArmRouteHit | null {
  if (!Number.isFinite(input.latitude) || !Number.isFinite(input.longitude)) {
    return null
  }
  if (!input.routes.length) return null

  let best: NearbyArmRouteHit | null = null
  for (const route of input.routes) {
    const [startLat, startLng] = route.startCoord
    if (!Number.isFinite(startLat) || !Number.isFinite(startLng)) continue
    const distanceM = haversineMeters(
      input.latitude,
      input.longitude,
      startLat,
      startLng
    )
    const arm = isCloseEnoughToArmStart(distanceM, input.accuracyM)
    if (!arm.ok) continue
    if (!best || distanceM < best.distanceM) {
      best = { ...route, distanceM }
    }
  }
  return best
}
