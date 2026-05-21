import type { ReplayGpsPoint } from '@/lib/attemptReplayGps'
import { interpolateReplayFrame } from '@/lib/attemptReplayGps'

export type TerrainCameraMode = 'follow' | 'chase' | 'orbit'

export const TERRAIN_CAMERA_MODES: { id: TerrainCameraMode; label: string }[] = [
  { id: 'follow', label: 'Seguimiento' },
  { id: 'chase', label: 'Persecución' },
  { id: 'orbit', label: 'Órbita' },
]

/** Progreso 0–1 a partir del instante GPS del replay. */
export function replayProgress01(points: ReplayGpsPoint[], tMs: number, t0: number): number {
  const tEnd = points[points.length - 1]?.t ?? t0
  const span = Math.max(1, tEnd - t0)
  return Math.max(0, Math.min(1, (tMs - t0) / span))
}

export function isReplayAtFinish(progress01: number, threshold = 0.94): boolean {
  return progress01 >= threshold
}

export function bearingAlongTrack(points: ReplayGpsPoint[], tMs: number, t0: number): number {
  const f0 = interpolateReplayFrame(points, tMs, t0)
  const f1 = interpolateReplayFrame(points, tMs + 400, t0)
  const dLng = f1.lng - f0.lng
  const dLat = f1.lat - f0.lat
  if (Math.abs(dLng) < 1e-8 && Math.abs(dLat) < 1e-8) return 0
  return (Math.atan2(dLng, dLat) * 180) / Math.PI
}

export type CameraViewport = {
  bearing: number
  pitch: number
  zoom: number
  /** Metros: positivo = centro del mapa por delante del rider (cámara mirando hacia atrás). */
  offsetForwardM: number
  atFinish: boolean
}

export function cameraViewportForMode(
  mode: TerrainCameraMode,
  lng: number,
  lat: number,
  bearing: number,
  orbitPhase: number,
  atFinish: boolean
): CameraViewport {
  if (atFinish) {
    return {
      bearing: bearing + 180,
      pitch: 52,
      zoom: 16.4,
      offsetForwardM: 28,
      atFinish: true,
    }
  }

  switch (mode) {
    case 'chase':
      return {
        bearing,
        pitch: 72,
        zoom: 16.2,
        offsetForwardM: -32,
        atFinish: false,
      }
    case 'orbit':
      return {
        bearing: bearing + orbitPhase * 55,
        pitch: 50,
        zoom: 14.8,
        offsetForwardM: -70,
        atFinish: false,
      }
    default:
      return {
        bearing,
        pitch: 70,
        zoom: 16,
        offsetForwardM: -28,
        atFinish: false,
      }
  }
}

/** Desplaza lng/lat a lo largo del bearing (+ = hacia delante en la ruta). */
export function offsetLngLatAlongBearing(
  lng: number,
  lat: number,
  bearingDeg: number,
  distanceM: number
): [number, number] {
  const br = (bearingDeg * Math.PI) / 180
  const dLat = (distanceM * Math.cos(br)) / 110_540
  const dLng = (distanceM * Math.sin(br)) / (111_320 * Math.cos((lat * Math.PI) / 180))
  return [lng + dLng, lat + dLat]
}

/** @deprecated Usar offsetLngLatAlongBearing */
export function offsetLngLat(
  lng: number,
  lat: number,
  bearingDeg: number,
  distanceM: number
): [number, number] {
  return offsetLngLatAlongBearing(lng, lat, bearingDeg, -distanceM)
}
