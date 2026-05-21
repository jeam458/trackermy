import { cumulativeMeters, snapToPath, type MapPathNode } from '@/lib/pathMapMatch'
import { logGpsSnapDiagnostic } from '@/lib/gpsSnapDiagnostics'

export type GpsSnapResult = {
  latitude: number
  longitude: number
  /** Distancia del fix crudo a la proyección sobre la polilínea (m). */
  distanceToPathM: number
  /** true si se usó la proyección (dentro del umbral). */
  snapped: boolean
}

/**
 * Proyecta un fix GPS a la polilínea de referencia si está dentro de `maxSnapMeters`.
 * Las comprobaciones de proximidad física (partida/meta) deben seguir usando el fix crudo.
 */
export function snapGpsToPolylineIfClose(
  latitude: number,
  longitude: number,
  path: MapPathNode[],
  maxSnapMeters: number,
  diagnosticPhase?: 'preview'
): GpsSnapResult {
  if (path.length < 2) {
    return { latitude, longitude, distanceToPathM: Infinity, snapped: false }
  }
  const cum = cumulativeMeters(path)
  const snap = snapToPath(latitude, longitude, path, cum)
  if (!snap || snap.distanceToPathM > maxSnapMeters) {
    const result = {
      latitude,
      longitude,
      distanceToPathM: snap?.distanceToPathM ?? Infinity,
      snapped: false,
    }
    if (diagnosticPhase) {
      logGpsSnapDiagnostic({
        phase: diagnosticPhase,
        rawLat: latitude,
        rawLng: longitude,
        outLat: result.latitude,
        outLng: result.longitude,
        distanceToPathM: result.distanceToPathM,
        snapped: false,
        method: 'none',
      })
    }
    return result
  }
  const result = {
    latitude: snap.projected.latitude,
    longitude: snap.projected.longitude,
    distanceToPathM: snap.distanceToPathM,
    snapped: true,
  }
  if (diagnosticPhase) {
    logGpsSnapDiagnostic({
      phase: diagnosticPhase,
      rawLat: latitude,
      rawLng: longitude,
      outLat: result.latitude,
      outLng: result.longitude,
      distanceToPathM: result.distanceToPathM,
      snapped: true,
      method: 'polyline',
    })
  }
  return result
}
