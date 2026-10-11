import {
  computeRouteCoverage01,
  createRideRouteVectorTracker,
} from './rideRouteVectorTracker'
import { ROUTE_ATTEMPT_MIN_COVERAGE_TO_SAVE } from './routeAttemptConstants'
import { classifyPublishedRouteRecording } from './recordedRouteOutcome'

/** Ruta ~300 m hacia el norte (≈ 0.0027° lat). */
const PATH = [
  { latitude: 0, longitude: 0 },
  { latitude: 0.0009, longitude: 0 },
  { latitude: 0.0018, longitude: 0 },
  { latitude: 0.0027, longitude: 0 },
]

function pointsAlongPath(n: number): Array<{ latitude: number; longitude: number }> {
  const out: Array<{ latitude: number; longitude: number }> = []
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1)
    out.push({ latitude: 0.0027 * t, longitude: 0 })
  }
  return out
}

describe('computeRouteCoverage01', () => {
  it('cobertura baja si solo hay inicio y final', () => {
    const cov = computeRouteCoverage01(
      [
        { latitude: 0, longitude: 0 },
        { latitude: 0.0027, longitude: 0 },
      ],
      PATH
    )
    expect(cov).toBeLessThan(ROUTE_ATTEMPT_MIN_COVERAGE_TO_SAVE)
  })

  it('cobertura alta si el rider recorre la polilínea', () => {
    const cov = computeRouteCoverage01(pointsAlongPath(20), PATH)
    expect(cov).toBeGreaterThanOrEqual(ROUTE_ATTEMPT_MIN_COVERAGE_TO_SAVE)
  })
})

describe('createRideRouteVectorTracker', () => {
  it('marca offRoute por distancia lateral sostenida', () => {
    const tracker = createRideRouteVectorTracker(PATH)
    let lastOff = false
    // Fuera ~200 m al este
    for (let i = 0; i < 5; i++) {
      const r = tracker.push({
        latitude: 0.001,
        longitude: 0.002,
        accuracyM: 8,
        speedMps: 5,
        startGateCrossed: true,
      })
      lastOff = Boolean(r?.offRoute)
    }
    expect(lastOff).toBe(true)
  })

  it('marca salto ilegal de arco hacia adelante', () => {
    const tracker = createRideRouteVectorTracker(PATH)
    tracker.push({
      latitude: 0,
      longitude: 0,
      accuracyM: 5,
      speedMps: 5,
      startGateCrossed: true,
    })
    // Salto casi al final (~300 m de arco)
    const mid = tracker.push({
      latitude: 0.0025,
      longitude: 0,
      accuracyM: 5,
      speedMps: 5,
      startGateCrossed: true,
    })
    expect(mid?.illegalJump).toBe(true)
    const again = tracker.push({
      latitude: 0.0026,
      longitude: 0,
      accuracyM: 5,
      speedMps: 5,
      startGateCrossed: true,
    })
    // Segundo salto relativo pequeño; jump streak se reinicia si Δarco < max
    // Forzar otro salto grande desde el principio de otra sesión:
    tracker.reset()
    tracker.push({
      latitude: 0,
      longitude: 0,
      accuracyM: 5,
      speedMps: 5,
      startGateCrossed: true,
    })
    tracker.push({
      latitude: 0.0025,
      longitude: 0,
      accuracyM: 5,
      speedMps: 5,
      startGateCrossed: true,
    })
    const abort = tracker.push({
      latitude: 0.0027,
      longitude: 0,
      accuracyM: 5,
      speedMps: 5,
      startGateCrossed: true,
    })
    // Tras 2 saltos ilegales consecutivos (0→0.0025 y si el 2º también >100m)
    // 0.0025→0.0027 es ~22 m, no ilegal; necesitamos 2 saltos grandes.
    void again
    void abort

    tracker.reset()
    tracker.push({
      latitude: 0,
      longitude: 0,
      accuracyM: 5,
      speedMps: 5,
      startGateCrossed: true,
    })
    const j1 = tracker.push({
      latitude: 0.0015,
      longitude: 0,
      accuracyM: 5,
      speedMps: 5,
      startGateCrossed: true,
    })
    expect(j1?.illegalJump).toBe(true) // ~167 m
    const j2 = tracker.push({
      latitude: 0.0027,
      longitude: 0,
      accuracyM: 5,
      speedMps: 5,
      startGateCrossed: true,
    })
    expect(j2?.illegalJump).toBe(true) // ~133 m
    expect(j2?.offRoute).toBe(true)
  })

  it('cobertura en vivo crece al recorrer', () => {
    const tracker = createRideRouteVectorTracker(PATH)
    for (const p of pointsAlongPath(16)) {
      tracker.push({
        ...p,
        accuracyM: 6,
        speedMps: 4,
        startGateCrossed: true,
      })
    }
    expect(tracker.getCoverage01()).toBeGreaterThanOrEqual(0.8)
  })
})

describe('classifyPublishedRouteRecording + coverage', () => {
  it('inicio+final no es valid_attempt aunque progreso max sea alto', () => {
    const out = classifyPublishedRouteRecording(
      [
        { latitude: 0, longitude: 0 },
        { latitude: 0.0027, longitude: 0 },
      ],
      PATH,
      { offRouteFlag: false, neverCrossedStartGate: false }
    )
    expect(out.kind).toBe('free_ride')
    if (out.kind === 'free_ride') {
      expect(out.reason).toBe('incomplete')
      expect(out.coverage01).toBeLessThan(0.8)
    }
  })

  it('recorrido completo con cobertura → valid_attempt', () => {
    const out = classifyPublishedRouteRecording(pointsAlongPath(24), PATH, {
      offRouteFlag: false,
      neverCrossedStartGate: false,
    })
    expect(out.kind).toBe('valid_attempt')
    if (out.kind === 'valid_attempt') {
      expect(out.coverage01).toBeGreaterThanOrEqual(0.8)
    }
  })
})
