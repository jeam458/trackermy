import { GPSTrackingService, type GPSReading } from '@/services/GPSTrackingService'

export type LiveGpsIngest = (
  latitude: number,
  longitude: number,
  altitude: number | null,
  accuracy: number | null,
  timestamp: Date,
  speed: number | null
) => void

let service: GPSTrackingService | null = null
let ingest: LiveGpsIngest | null = null
let starting: Promise<boolean> | null = null

export function bindLiveGpsIngest(fn: LiveGpsIngest | null) {
  ingest = fn
}

export function liveGpsIsRunning() {
  return service != null
}

export function getLiveGpsService() {
  return service
}

/** El watcher nativo sigue aunque la pantalla de grabar se desmonte. */
export function ensureLiveGps(onError: (message: string) => void): Promise<boolean> {
  if (service) return Promise.resolve(true)
  if (starting) return starting

  const next = new GPSTrackingService()
  starting = next
    .startSession(
      (reading: GPSReading) => {
        ingest?.(
          reading.latitude,
          reading.longitude,
          reading.altitude,
          reading.accuracy,
          reading.timestamp,
          reading.speed
        )
      },
      onError,
      true,
      1000,
      15000
    )
    .then((ok) => {
      starting = null
      if (!ok) {
        next.stopSession()
        return false
      }
      service = next
      return true
    })
    .catch(() => {
      starting = null
      return false
    })

  return starting
}

export function stopLiveGps() {
  service?.stopSession()
  service = null
  starting = null
}
