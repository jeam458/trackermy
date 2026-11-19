import { haversineMeters, initialBearingDegrees, smallestBearingDiffDegrees } from '@/lib/gpsRecordingMath'
import {
  ROUTE_ATTEMPT_START_MOTION_MIN_SPEED_ABSOLUTE_MPS,
  ROUTE_ATTEMPT_START_MOTION_NOISE_MARGIN_FACTOR,
  ROUTE_ATTEMPT_START_MOTION_ROLLING_FACTOR,
  ROUTE_ATTEMPT_START_MOTION_ROLLING_MIN_MPS,
  ROUTE_ATTEMPT_START_MOTION_RIDER_BASELINE_FACTOR,
  ROUTE_ATTEMPT_START_MOTION_CONFIRMATION_WINDOW_MS,
  ROUTE_ATTEMPT_START_MOTION_DIRECTION_CONSISTENCY_DEG,
  ROUTE_ATTEMPT_START_MOTION_DIRECTION_BONUS_FACTOR,
} from '@/lib/routeAttemptConstants'

/**
 * Estado del detector dinámico de movimiento en el gate de salida.
 *
 * El umbral de movimiento NO es una constante: se calcula en runtime a partir
 * del ruido GPS real medido en el lugar (mediana de desplazamientos entre fixes
 * consecutivos) y de la velocidad reciente del rider. Esto hace que el gate
 * se auto-calibre para cada teléfono, cada lugar y cada rider.
 */
export type StartGateMotionState = {
  /** Desplazamientos (m) entre fixes consecutivos, para estimar el ruido GPS. */
  recentDistances: number[]
  /** Intervalos (ms) entre fixes consecutivos. */
  recentIntervals: number[]
  /** Ruido GPS estimado (m/s): mediana(distancias) / mediana(intervalos). */
  noiseFloorMps: number | null
  /** Fixes consecutivos con evidencia de movimiento. */
  streak: number
  /** Timestamp (epoch ms) del primer fix del streak actual. */
  streakStartMs: number | null
  /** Si ya se confirmó el movimiento. */
  confirmed: boolean
  /** Timestamp (epoch ms) en que se confirmó el movimiento. */
  motionDetectedAtMs: number | null
  /** Velocidad reciente del rider (m/s), si se conoce. */
  riderBaselineSpeedMps: number | null
  /** Fix anterior (para desplazamiento y rumbo). */
  prev: { latitude: number; longitude: number; timestamp: Date } | null
  /** Rumbo anterior (°), para consistencia de dirección. */
  prevBearing: number | null
}

export function createStartGateMotionState(
  riderBaselineSpeedMps: number | null = null
): StartGateMotionState {
  return {
    recentDistances: [],
    recentIntervals: [],
    noiseFloorMps: null,
    streak: 0,
    streakStartMs: null,
    confirmed: false,
    motionDetectedAtMs: null,
    riderBaselineSpeedMps,
    prev: null,
    prevBearing: null,
  }
}

/**
 * Mediana de un array de números. Devuelve null si hay menos de `minCount`.
 */
function median(xs: number[], minCount: number): number | null {
  if (xs.length < minCount) return null
  const sorted = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1]! + sorted[mid]!) / 2
  }
  return sorted[mid]!
}

/**
 * Estima el ruido GPS real (m/s) a partir de los desplazamientos e intervalos
 * entre fixes consecutivos. Usa mediana para ser robusto a outliers.
 *
 * Devuelve null si no hay suficientes muestras (mínimo 3).
 */
export function estimateNoiseFloorMps(
  distances: number[],
  intervals: number[]
): number | null {
  const medDist = median(distances, 3)
  const medInterval = median(intervals, 3)
  if (medDist == null || medInterval == null || medInterval <= 0) return null
  const mps = medDist / (medInterval / 1000)
  // Acotar a un rango razonable (0.1 – 15 m/s).
  return Math.max(0.1, Math.min(15, mps))
}

/**
 * Calcula el umbral dinámico de movimiento (m/s) a partir del ruido GPS
 * medido y la velocidad reciente del rider.
 *
 * Fórmula:
 *   threshold = max(
 *     noiseFloorMps × NOISE_MARGIN_FACTOR,
 *     riderBaselineSpeedMps × RIDER_BASELINE_FACTOR,
 *     MIN_SPEED_ABSOLUTE
 *   )
 *
 * Si hay dirección consistente, se aplica un bonus (× DIRECTION_BONUS_FACTOR).
 */
export function computeMotionThresholdMps(
  noiseFloorMps: number | null,
  riderBaselineSpeedMps: number | null,
  directionConsistent: boolean
): number {
  const nf = noiseFloorMps ?? 1.0
  const base = Math.max(
    nf * ROUTE_ATTEMPT_START_MOTION_NOISE_MARGIN_FACTOR,
    (riderBaselineSpeedMps ?? 0) * ROUTE_ATTEMPT_START_MOTION_RIDER_BASELINE_FACTOR,
    ROUTE_ATTEMPT_START_MOTION_MIN_SPEED_ABSOLUTE_MPS
  )
  if (directionConsistent) {
    return base * ROUTE_ATTEMPT_START_MOTION_DIRECTION_BONUS_FACTOR
  }
  return base
}

/**
 * Velocidad que confirma "ya rodando" en el primer fix.
 * Es el máximo entre un mínimo absoluto y un factor sobre el ruido.
 */
export function computeRollingSpeedMps(noiseFloorMps: number | null): number {
  const nf = noiseFloorMps ?? 1.0
  return Math.max(
    ROUTE_ATTEMPT_START_MOTION_ROLLING_MIN_MPS,
    nf * ROUTE_ATTEMPT_START_MOTION_ROLLING_FACTOR
  )
}

/**
 * Alimenta el detector con un nuevo fix GPS y devuelve el estado actualizado
 * junto con si se confirmó el movimiento.
 *
 * La velocidad se calcula como max(velocidad implícita, velocidad del dispositivo)
 * fusionadas, igual que en el resto del hook.
 */
export function pushStartGateMotionSample(
  state: StartGateMotionState,
  sample: {
    latitude: number
    longitude: number
    timestamp: Date
    /** Velocidad reportada por el dispositivo (m/s) o null. */
    deviceSpeedMps: number | null
  },
  nowMs: number = Date.now()
): {
  state: StartGateMotionState
  confirmed: boolean
  thresholdMps: number
  noiseFloorMps: number | null
  speedMps: number | null
} {
  // 1. Calcular velocidad implícita + fusionar con la del dispositivo.
  let derivedMps: number | null = null
  if (state.prev) {
    const dtSec = (sample.timestamp.getTime() - state.prev.timestamp.getTime()) / 1000
    if (dtSec > 0) {
      const d = haversineMeters(
        state.prev.latitude,
        state.prev.longitude,
        sample.latitude,
        sample.longitude
      )
      derivedMps = d / dtSec
    }
  }
  const d = derivedMps != null && Number.isFinite(derivedMps) ? derivedMps : null
  const dev =
    sample.deviceSpeedMps != null &&
    Number.isFinite(sample.deviceSpeedMps) &&
    sample.deviceSpeedMps >= 0
      ? sample.deviceSpeedMps
      : null
  let speedMps: number | null = null
  if (d != null && dev != null) {
    speedMps = Math.min(Math.max(d, dev), 55)
  } else if (d != null) {
    speedMps = Math.min(Math.max(0, d), 55)
  } else if (dev != null) {
    speedMps = Math.min(dev, 55)
  }

  // 2. Actualizar desplazamientos e intervalos para el ruido.
  const recentDistances = [...state.recentDistances]
  const recentIntervals = [...state.recentIntervals]
  if (state.prev) {
    const dist = haversineMeters(
      state.prev.latitude,
      state.prev.longitude,
      sample.latitude,
      sample.longitude
    )
    const interval = sample.timestamp.getTime() - state.prev.timestamp.getTime()
    recentDistances.push(dist)
    recentIntervals.push(interval)
    // Mantener ventana de las últimas 10 muestras.
    while (recentDistances.length > 10) recentDistances.shift()
    while (recentIntervals.length > 10) recentIntervals.shift()
  }

  // 3. Recalcular ruido GPS.
  const noiseFloorMps = estimateNoiseFloorMps(recentDistances, recentIntervals)

  // 4. Consistencia de dirección.
  let bearing: number | null = null
  if (state.prev) {
    bearing = initialBearingDegrees(
      state.prev.latitude,
      state.prev.longitude,
      sample.latitude,
      sample.longitude
    )
  }
  const directionConsistent =
    state.prevBearing != null &&
    bearing != null &&
    smallestBearingDiffDegrees(state.prevBearing, bearing) <
      ROUTE_ATTEMPT_START_MOTION_DIRECTION_CONSISTENCY_DEG

  // 5. Calcular umbral dinámico.
  const thresholdMps = computeMotionThresholdMps(
    noiseFloorMps,
    state.riderBaselineSpeedMps,
    directionConsistent
  )

  // 6. Si ya se confirmó antes, mantener confirmado.
  if (state.confirmed) {
    const newState: StartGateMotionState = {
      ...state,
      recentDistances,
      recentIntervals,
      noiseFloorMps,
      prev: { latitude: sample.latitude, longitude: sample.longitude, timestamp: sample.timestamp },
      prevBearing: bearing ?? state.prevBearing,
    }
    return {
      state: newState,
      confirmed: true,
      thresholdMps,
      noiseFloorMps,
      speedMps,
    }
  }

  // 7. "Ya rodando": confirmación inmediata si la velocidad supera el umbral de rolling.
  const rollingSpeedMps = computeRollingSpeedMps(noiseFloorMps)
  if (speedMps != null && speedMps >= rollingSpeedMps) {
    const newState: StartGateMotionState = {
      ...state,
      recentDistances,
      recentIntervals,
      noiseFloorMps,
      confirmed: true,
      motionDetectedAtMs: nowMs,
      streak: state.streak + 1,
      streakStartMs: state.streakStartMs ?? nowMs,
      prev: { latitude: sample.latitude, longitude: sample.longitude, timestamp: sample.timestamp },
      prevBearing: bearing ?? state.prevBearing,
    }
    return {
      state: newState,
      confirmed: true,
      thresholdMps,
      noiseFloorMps,
      speedMps,
    }
  }

  // 8. Movimiento sostenido: streak de fixes con speedMps >= threshold.
  const isMoving = speedMps != null && speedMps >= thresholdMps
  let streak = isMoving ? state.streak + 1 : 0
  let streakStartMs = state.streakStartMs
  if (isMoving && streakStartMs == null) {
    streakStartMs = nowMs
  }
  if (!isMoving) {
    streakStartMs = null
  }

  // 9. Confirmar si el streak cubre la ventana temporal requerida.
  let confirmed = false
  let motionDetectedAtMs: number | null = null
  if (streak >= 1 && streakStartMs != null) {
    const elapsed = nowMs - streakStartMs
    if (elapsed >= ROUTE_ATTEMPT_START_MOTION_CONFIRMATION_WINDOW_MS) {
      confirmed = true
      motionDetectedAtMs = streakStartMs
    }
  }

  const newState: StartGateMotionState = {
    ...state,
    recentDistances,
    recentIntervals,
    noiseFloorMps,
    streak,
    streakStartMs,
    confirmed,
    motionDetectedAtMs: confirmed ? motionDetectedAtMs : state.motionDetectedAtMs,
    prev: { latitude: sample.latitude, longitude: sample.longitude, timestamp: sample.timestamp },
    prevBearing: bearing ?? state.prevBearing,
  }

  return {
    state: newState,
    confirmed,
    thresholdMps,
    noiseFloorMps,
    speedMps,
  }
}