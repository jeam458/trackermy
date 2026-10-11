import type { RouteAttemptGateTiming } from '@/lib/routeAttemptGateTiming'

type GpsPointLike = { timestamp?: Date }

/** Epoch ms del inicio del trazado GPS guardado (cruce de salida o primer fix). */
export function resolveGpsT0EpochMs(
  gateTiming: RouteAttemptGateTiming | null | undefined,
  recordingStartedAtMs: number,
  points: GpsPointLike[]
): number {
  if (gateTiming?.startCrossingEpochMs) return gateTiming.startCrossingEpochMs
  const first = points[0]
  if (first?.timestamp instanceof Date) return first.timestamp.getTime()
  return recordingStartedAtMs || Date.now()
}

/** Desfase vídeo ↔ GPS: positivo si el vídeo empezó después del t0 GPS. */
export function computeVideoGpsOffsetMs(
  shutterStartedAtMs: number,
  gpsT0EpochMs: number
): number {
  if (!shutterStartedAtMs || !gpsT0EpochMs) return 0
  return Math.round(shutterStartedAtMs - gpsT0EpochMs)
}
