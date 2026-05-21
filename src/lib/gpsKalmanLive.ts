/**
 * Kalman 2D incremental: misma recurrencia que el paso Kalman batch en
 * `GPSTrackProcessingService` (CreateRouteUseCase.ts).
 */

import { GPS_KALMAN_ACCURACY_BASE_M } from '@/lib/gpsQualityConstants'

export class GpsKalman2DLive {
  private estLat = 0
  private estLng = 0
  private estVar = 0.0001
  private ready = false

  constructor(
    private readonly kalmanQ: number,
    private readonly kalmanR: number,
    private readonly accuracyBaseM: number = GPS_KALMAN_ACCURACY_BASE_M
  ) {}

  reset(): void {
    this.ready = false
    this.estVar = 0.0001
  }

  /**
   * Un paso Kalman sobre la nueva medición (lat, lng grados).
   * Si `accuracyM` está definido, R efectivo ∝ (accuracy/base)² (fixes peores → menos peso).
   */
  step(
    latitude: number,
    longitude: number,
    accuracyM?: number | null
  ): { latitude: number; longitude: number } {
    const { kalmanQ, kalmanR, accuracyBaseM } = this

    let rEff = kalmanR
    if (accuracyM != null && Number.isFinite(accuracyM) && accuracyM > 0) {
      const ratio = Math.max(0.35, accuracyM / Math.max(1, accuracyBaseM))
      rEff = kalmanR * ratio * ratio
    }

    if (!this.ready) {
      this.estLat = latitude
      this.estLng = longitude
      this.estVar = 0.0001
      this.ready = true
    }

    const predVar = this.estVar + kalmanQ
    const kalmanGain = predVar / (predVar + rEff)
    this.estLat += kalmanGain * (latitude - this.estLat)
    this.estLng += kalmanGain * (longitude - this.estLng)
    this.estVar = (1 - kalmanGain) * predVar

    return {
      latitude: this.estLat,
      longitude: this.estLng,
    }
  }
}
