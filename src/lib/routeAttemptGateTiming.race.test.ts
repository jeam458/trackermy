import {
  computeOfficialRaceTimeSec,
  estimateFinishCrossingEpochMs,
  interpolateGateCrossingEpochMs,
} from './routeAttemptGateTiming'
import { ROUTE_ATTEMPT_FAIR_FINISH_LOOKAHEAD_MAX_SEC } from './routeAttemptConstants'

describe('computeOfficialRaceTimeSec', () => {
  it('mide salida→meta con milisegundos', () => {
    const start = 1_000_000
    const finish = 1_000_000 + 465_123 // 465.123 s
    expect(computeOfficialRaceTimeSec(start, finish)).toBe(465.123)
  })

  it('resta pausas manuales dentro del intervalo', () => {
    const start = 0
    const finish = 60_000
    const pauses = [{ startedAtMs: 10_000, endedAtMs: 20_000 }]
    expect(computeOfficialRaceTimeSec(start, finish, pauses)).toBe(50)
  })
})

describe('interpolateGateCrossingEpochMs', () => {
  it('interpola el cruce del radio entre dos fixes', () => {
    const t0 = 1000
    const t1 = 2000
    const ms = interpolateGateCrossingEpochMs(
      {
        latitude: 0,
        longitude: 0,
        timestamp: new Date(t0),
        distM: 20,
      },
      {
        latitude: 0,
        longitude: 0,
        timestamp: new Date(t1),
        distM: 10,
      },
      15
    )
    // 20→10 cruza 15 a mitad del tramo
    expect(ms).toBe(1500)
  })
})

describe('estimateFinishCrossingEpochMs', () => {
  it('no anticipa el cruce más de FAIR_FINISH_LOOKAHEAD (simétrico a salida)', () => {
    const tLast = 50_000
    // A ~40 m de la meta a ~2 m/s → extrapilación cruda ~20 s; el tope justo es 2.5 s.
    const ms = estimateFinishCrossingEpochMs(
      [
        {
          latitude: 0,
          longitude: 0,
          timestamp: new Date(tLast - 1000),
          speed: 2,
        },
        {
          latitude: 0.00036, // ~40 m norte
          longitude: 0,
          timestamp: new Date(tLast),
          speed: 2,
        },
      ],
      0.00072, // ~80 m norte = meta más allá; last ~40 m del radio
      0,
      15
    )
    expect(ms).not.toBeNull()
    const aheadSec = (ms! - tLast) / 1000
    expect(aheadSec).toBeGreaterThan(0)
    expect(aheadSec).toBeLessThanOrEqual(ROUTE_ATTEMPT_FAIR_FINISH_LOOKAHEAD_MAX_SEC + 1e-6)
  })
})
