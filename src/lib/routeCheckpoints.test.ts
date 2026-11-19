import {
  buildRouteCheckpoints,
  createRouteCheckpointTracker,
  strategyTipForCheckpoint,
} from './routeCheckpoints'

/** Polilínea ~400 m hacia el norte (pasos de ~40 m). */
function northPath() {
  const path = []
  for (let i = 0; i <= 10; i++) {
    path.push({ latitude: -13.5 + i * 0.00036, longitude: -71.97 })
  }
  return path
}

describe('buildRouteCheckpoints', () => {
  it('genera CPs intermedios ordenados sin partida ni meta', () => {
    const cps = buildRouteCheckpoints(northPath(), 4)
    expect(cps).toHaveLength(4)
    expect(cps[0]!.label).toBe('CP1')
    expect(cps[0]!.fraction).toBeCloseTo(0.2, 2)
    expect(cps[3]!.fraction).toBeCloseTo(0.8, 2)
    for (let i = 1; i < cps.length; i++) {
      expect(cps[i]!.arclengthM).toBeGreaterThan(cps[i - 1]!.arclengthM)
    }
  })

  it('ruta demasiado corta no inventa CPs', () => {
    expect(
      buildRouteCheckpoints(
        [
          { latitude: -13.5, longitude: -71.97 },
          { latitude: -13.50005, longitude: -71.97 },
        ],
        4
      )
    ).toEqual([])
  })
})

describe('createRouteCheckpointTracker', () => {
  it('cruza CPs en orden y calcula readyForFinish', () => {
    const path = northPath()
    const tracker = createRouteCheckpointTracker(path, { intermediateCount: 4 })
    expect(tracker).not.toBeNull()

    const cps = buildRouteCheckpoints(path, 4)
    // Fix lejos del primero: no cruza
    let r = tracker!.push({
      latitude: path[0]!.latitude,
      longitude: path[0]!.longitude,
      accuracyM: 8,
      speedMps: 5,
      startGateCrossed: true,
    })
    expect(r.justCrossed).toBeNull()
    expect(r.status.crossedCount).toBe(0)

    // Avanzar por cada CP (con tiempo suficiente entre ellos)
    let t = 1000
    for (const cp of cps) {
      t += 6000
      r = tracker!.push({
        latitude: cp.latitude,
        longitude: cp.longitude,
        accuracyM: 8,
        speedMps: 6,
        startGateCrossed: true,
        timestamp: new Date(t),
      })
      expect(r.justCrossed?.label).toBe(cp.label)
    }
    expect(r.status.crossedCount).toBe(4)
    expect(r.status.readyForFinish).toBe(true)
    expect(r.status.nextIndex).toBeNull()
    expect(r.status.tipEs).toMatch(/CP4/)
  })

  it('sin salida cruzada no marca CPs', () => {
    const path = northPath()
    const tracker = createRouteCheckpointTracker(path, { intermediateCount: 3 })!
    const cp1 = buildRouteCheckpoints(path, 3)[0]!
    const r = tracker.push({
      latitude: cp1.latitude,
      longitude: cp1.longitude,
      accuracyM: 5,
      speedMps: 4,
      startGateCrossed: false,
    })
    expect(r.justCrossed).toBeNull()
    expect(r.status.crossedCount).toBe(0)
  })

  it('fuera del trazado cerca de meta no marca CPs', () => {
    const path = northPath()
    const tracker = createRouteCheckpointTracker(path, { intermediateCount: 4 })!
    const end = path[path.length - 1]!
    const r = tracker.push({
      // ~120 m al este de la meta (fuera de corredor / CPs)
      latitude: end.latitude,
      longitude: end.longitude + 0.0012,
      accuracyM: 5,
      speedMps: 8,
      startGateCrossed: true,
    })
    expect(r.justCrossed).toBeNull()
    expect(r.status.crossedCount).toBe(0)
    expect(tracker.hasMinCheckpointsForFinish()).toBe(false)
  })
})

describe('strategyTipForCheckpoint', () => {
  it('da tip distinto según el tramo', () => {
    const early = strategyTipForCheckpoint(
      { index: 0, label: 'CP1', fraction: 0.2, arclengthM: 80, latitude: 0, longitude: 0 },
      4
    )
    const late = strategyTipForCheckpoint(
      { index: 3, label: 'CP4', fraction: 0.8, arclengthM: 320, latitude: 0, longitude: 0 },
      4
    )
    expect(early).toMatch(/arranque|CP1/)
    expect(late).toMatch(/final|CP4/)
    expect(early).not.toBe(late)
  })
})
