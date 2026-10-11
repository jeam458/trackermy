import { haversineMeters, initialBearingDegrees } from '@/lib/gpsRecordingMath'

export type LatLngAlt = {
  latitude: number
  longitude: number
  altitude?: number
  accuracy?: number
}

/**
 * Proyecta el fix sobre el rayo del rumbo del tramo (mapeo vectorial).
 * Mata ruido lateral sin acumular zigzag; si hay giro real (cross-track alto) deja el punto.
 */
export function projectOntoTrackVector(
  last: LatLngAlt,
  candidate: LatLngAlt,
  bearingDeg: number,
  opts?: { maxCrossTrackM?: number; minAlongTrackM?: number; crossDamp?: number }
): LatLngAlt & { applied: boolean } {
  const maxCross = opts?.maxCrossTrackM ?? 7.5
  const minAlong = opts?.minAlongTrackM ?? 0.35
  const crossDamp = opts?.crossDamp ?? 0.12

  const lat0 = (last.latitude * Math.PI) / 180
  const mPerDegLat = 111_320
  const mPerDegLng = 111_320 * Math.cos(lat0)
  if (!Number.isFinite(mPerDegLng) || Math.abs(mPerDegLng) < 1e-6) {
    return { ...candidate, applied: false }
  }

  const dNorth = (candidate.latitude - last.latitude) * mPerDegLat
  const dEast = (candidate.longitude - last.longitude) * mPerDegLng
  const br = (bearingDeg * Math.PI) / 180
  const along = dEast * Math.sin(br) + dNorth * Math.cos(br)
  const cross = dEast * Math.cos(br) - dNorth * Math.sin(br)

  if (along < minAlong) return { ...candidate, applied: false }
  if (Math.abs(cross) > maxCross) return { ...candidate, applied: false }

  const crossKept = cross * crossDamp
  const north = along * Math.cos(br) - crossKept * Math.sin(br)
  const east = along * Math.sin(br) + crossKept * Math.cos(br)

  return {
    ...candidate,
    latitude: last.latitude + north / mPerDegLat,
    longitude: last.longitude + east / mPerDegLng,
    applied: true,
  }
}

/** Distancia acumulada (haversine) a lo largo de la polilínea. */
export function trackDistanceMeters(points: LatLngAlt[]): number {
  if (points.length < 2) return 0
  let total = 0
  for (let i = 1; i < points.length; i++) {
    total += haversineMeters(
      points[i - 1]!.latitude,
      points[i - 1]!.longitude,
      points[i]!.latitude,
      points[i]!.longitude
    )
  }
  return total
}

export type LiveTrackTelemetry = {
  distanceM: number
  /** Pendiente reciente (Δalt / horizontal) × 100; negativo = bajada. */
  gradePct: number | null
  elevGainM: number
  elevLossM: number
  netElevM: number | null
}

/**
 * Telemetría en vivo: metros, pendiente reciente (~40–80 m) y desnivel acumulado.
 */
export function computeLiveTrackTelemetry(
  points: LatLngAlt[],
  opts?: { gradeLookbackM?: number }
): LiveTrackTelemetry {
  const distanceM = trackDistanceMeters(points)
  const lookback = opts?.gradeLookbackM ?? 55
  let elevGainM = 0
  let elevLossM = 0
  let firstAlt: number | null = null
  let lastAlt: number | null = null

  for (let i = 1; i < points.length; i++) {
    const a0 = points[i - 1]!.altitude
    const a1 = points[i]!.altitude
    if (a0 == null || a1 == null || !Number.isFinite(a0) || !Number.isFinite(a1)) continue
    if (firstAlt == null) firstAlt = a0
    lastAlt = a1
    const d = a1 - a0
    if (d > 0.35) elevGainM += d
    else if (d < -0.35) elevLossM += -d
  }

  let gradePct: number | null = null
  if (points.length >= 2) {
    let horiz = 0
    const tip = points[points.length - 1]!
    const tipAlt = tip.altitude
    if (tipAlt != null && Number.isFinite(tipAlt)) {
      let olderAlt = tipAlt
      for (let i = points.length - 2; i >= 0 && horiz < lookback; i--) {
        const p = points[i]!
        const d = haversineMeters(p.latitude, p.longitude, points[i + 1]!.latitude, points[i + 1]!.longitude)
        if (Number.isFinite(d) && d > 0) horiz += d
        if (p.altitude != null && Number.isFinite(p.altitude)) olderAlt = p.altitude
      }
      if (horiz >= 12) {
        gradePct = Math.round(((tipAlt - olderAlt) / horiz) * 1000) / 10
      }
    }
  }

  return {
    distanceM,
    gradePct,
    elevGainM: Math.round(elevGainM * 10) / 10,
    elevLossM: Math.round(elevLossM * 10) / 10,
    netElevM:
      firstAlt != null && lastAlt != null ? Math.round((lastAlt - firstAlt) * 10) / 10 : null,
  }
}

/** Rumbo del último tramo aceptado, o null. */
export function bearingBetween(a: LatLngAlt, b: LatLngAlt): number {
  return initialBearingDegrees(a.latitude, a.longitude, b.latitude, b.longitude)
}
