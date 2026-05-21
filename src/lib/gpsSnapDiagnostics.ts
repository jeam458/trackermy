import { haversineMeters } from '@/lib/gpsRecordingMath'

export type GpsSnapDiagnosticPayload = {
  phase: 'preview' | 'live-record'
  rawLat: number
  rawLng: number
  outLat: number
  outLng: number
  distanceToPathM?: number
  snapped: boolean
  method: 'none' | 'polyline' | 'hmm'
  accuracyM?: number | null
}

/** Solo en desarrollo: calibrar umbrales de snap (raw vs ajustado). */
export function logGpsSnapDiagnostic(payload: GpsSnapDiagnosticPayload): void {
  if (process.env.NODE_ENV !== 'development') return
  const rawToOut = haversineMeters(payload.rawLat, payload.rawLng, payload.outLat, payload.outLng)
  console.debug('[gps-snap]', {
    ...payload,
    rawToOutM: Math.round(rawToOut * 10) / 10,
  })
}
