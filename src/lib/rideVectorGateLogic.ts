/**
 * Lógica de compuerta basada en el vector del rider (posición + velocidad):
 * - cerca de meta: pronostica llegada (ETA) y puede cerrar antes del radio
 * - colapso brusco de velocidad: interpreta caída → aborta sin ranking
 */

import {
  ROUTE_ATTEMPT_FAIR_FINISH_LOOKAHEAD_MAX_SEC,
  ROUTE_ATTEMPT_FALL_CONSECUTIVE_LOW_FIXES,
  ROUTE_ATTEMPT_FALL_MAX_SPEED_MPS,
  ROUTE_ATTEMPT_FALL_MIN_PEAK_SPEED_MPS,
  ROUTE_ATTEMPT_FALL_NEAR_FINISH_RADIUS_FACTOR,
  ROUTE_ATTEMPT_MIN_PATH_PROGRESS_FOR_FINISH,
  ROUTE_ATTEMPT_PREDICTIVE_FINISH_MIN_SPEED_MPS,
} from '@/lib/routeAttemptConstants'

/** ETA (s) hasta el borde del radio de meta con la velocidad actual. */
export function estimateFinishEtaSec(
  distanceToEndM: number,
  radiusM: number,
  speedMps: number
): number | null {
  if (!(speedMps > 0.05) || !Number.isFinite(distanceToEndM) || !Number.isFinite(radiusM)) {
    return null
  }
  const rem = distanceToEndM - radiusM
  if (rem <= 0) return 0
  return rem / speedMps
}

/**
 * Cierre predictivo: el vector apunta a meta, distancia baja y ETA ≤ look-ahead justo.
 * No aplica si la velocidad es de arrastre (posible caída cerca de meta).
 */
export function shouldPredictiveFinishAuto(opts: {
  distanceToEndM: number
  prevDistanceToEndM: number | null
  radiusM: number
  speedMps: number | null
  pathProgress: number
  lookaheadMaxSec?: number
  minSpeedMps?: number
  minPathProgress?: number
}): boolean {
  const {
    distanceToEndM,
    prevDistanceToEndM,
    radiusM,
    speedMps,
    pathProgress,
    lookaheadMaxSec = ROUTE_ATTEMPT_FAIR_FINISH_LOOKAHEAD_MAX_SEC,
    minSpeedMps = ROUTE_ATTEMPT_PREDICTIVE_FINISH_MIN_SPEED_MPS,
    minPathProgress = ROUTE_ATTEMPT_MIN_PATH_PROGRESS_FOR_FINISH,
  } = opts

  if (pathProgress < minPathProgress) return false
  if (speedMps == null || !(speedMps >= minSpeedMps)) return false
  if (prevDistanceToEndM != null && !(distanceToEndM < prevDistanceToEndM)) return false

  const eta = estimateFinishEtaSec(distanceToEndM, radiusM, speedMps)
  if (eta == null || eta <= 0) return false
  return eta <= lookaheadMaxSec
}

export type FallDetectorState = {
  peakRecentSpeedMps: number
  lowSpeedStreak: number
}

export function createFallDetectorState(): FallDetectorState {
  return { peakRecentSpeedMps: 0, lowSpeedStreak: 0 }
}

/**
 * Actualiza el detector de caída.
 * Pico reciente alto + varios fixes casi parados, lejos de la zona de meta → fall.
 */
export function pushFallSample(
  state: FallDetectorState,
  opts: {
    speedMps: number | null
    distanceToEndM: number
    radiusM: number
    /** Ya cruzó salida; si false no se evalúa caída de carrera. */
    startGateCrossed: boolean
    /** Umbrales dinámicos (opcionales, fallback a constantes estáticas). */
    dynamicMinPeakSpeedMps?: number
    dynamicMaxSpeedMps?: number
  }
): { state: FallDetectorState; fell: boolean } {
  if (!opts.startGateCrossed) {
    return { state: createFallDetectorState(), fell: false }
  }

  const v = opts.speedMps != null && Number.isFinite(opts.speedMps) ? Math.max(0, opts.speedMps) : 0
  const nearFinish =
    opts.distanceToEndM <= opts.radiusM * ROUTE_ATTEMPT_FALL_NEAR_FINISH_RADIUS_FACTOR

  // Cerca de meta: que decida el vector de finish, no “caída”.
  if (nearFinish) {
    return {
      state: {
        peakRecentSpeedMps: Math.max(state.peakRecentSpeedMps * 0.92, v),
        lowSpeedStreak: 0,
      },
      fell: false,
    }
  }

  const peak = Math.max(state.peakRecentSpeedMps * 0.97, v)
  let streak = state.lowSpeedStreak

  const minPeak = opts.dynamicMinPeakSpeedMps ?? ROUTE_ATTEMPT_FALL_MIN_PEAK_SPEED_MPS
  const maxSpeed = opts.dynamicMaxSpeedMps ?? ROUTE_ATTEMPT_FALL_MAX_SPEED_MPS

  if (
    peak >= minPeak &&
    v <= maxSpeed
  ) {
    streak += 1
  } else if (v > ROUTE_ATTEMPT_FALL_MAX_SPEED_MPS * 1.8) {
    streak = 0
  } else {
    streak = Math.max(0, streak - 1)
  }

  const next: FallDetectorState = { peakRecentSpeedMps: peak, lowSpeedStreak: streak }
  const fell = streak >= ROUTE_ATTEMPT_FALL_CONSECUTIVE_LOW_FIXES
  return { state: fell ? createFallDetectorState() : next, fell }
}
