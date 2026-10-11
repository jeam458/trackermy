import {
  createFallDetectorState,
  estimateFinishEtaSec,
  pushFallSample,
  shouldPredictiveFinishAuto,
} from './rideVectorGateLogic'
import { ROUTE_ATTEMPT_FAIR_FINISH_LOOKAHEAD_MAX_SEC } from './routeAttemptConstants'

describe('estimateFinishEtaSec', () => {
  it('calcula ETA hasta el borde del radio', () => {
    expect(estimateFinishEtaSec(25, 15, 5)).toBeCloseTo(2, 5)
    expect(estimateFinishEtaSec(10, 15, 5)).toBe(0)
  })
})

describe('shouldPredictiveFinishAuto', () => {
  it('cierra cuando el vector acerca y ETA ≤ look-ahead', () => {
    expect(
      shouldPredictiveFinishAuto({
        distanceToEndM: 20,
        prevDistanceToEndM: 28,
        radiusM: 15,
        speedMps: 4,
        pathProgress: 0.9,
      })
    ).toBe(true)
  })

  it('no cierra si se aleja o va lento', () => {
    expect(
      shouldPredictiveFinishAuto({
        distanceToEndM: 20,
        prevDistanceToEndM: 18,
        radiusM: 15,
        speedMps: 4,
        pathProgress: 0.9,
      })
    ).toBe(false)
    expect(
      shouldPredictiveFinishAuto({
        distanceToEndM: 20,
        prevDistanceToEndM: 28,
        radiusM: 15,
        speedMps: 0.5,
        pathProgress: 0.9,
      })
    ).toBe(false)
  })

  it('respeta el tope de look-ahead', () => {
    // rem=20 m a 2 m/s → ETA 10 s > 2.5
    expect(
      shouldPredictiveFinishAuto({
        distanceToEndM: 35,
        prevDistanceToEndM: 40,
        radiusM: 15,
        speedMps: 2,
        pathProgress: 0.9,
        lookaheadMaxSec: ROUTE_ATTEMPT_FAIR_FINISH_LOOKAHEAD_MAX_SEC,
      })
    ).toBe(false)
  })
})

describe('pushFallSample', () => {
  it('declara caída tras pico alto y varios fixes casi parados', () => {
    let state = createFallDetectorState()
    // Calentar pico
    ;({ state } = pushFallSample(state, {
      speedMps: 8,
      distanceToEndM: 400,
      radiusM: 15,
      startGateCrossed: true,
    }))
    let fell = false
    for (let i = 0; i < 3; i++) {
      ;({ state, fell } = pushFallSample(state, {
        speedMps: 0.4,
        distanceToEndM: 400,
        radiusM: 15,
        startGateCrossed: true,
      }))
    }
    expect(fell).toBe(true)
  })

  it('no declara caída cerca de la meta', () => {
    let state = createFallDetectorState()
    ;({ state } = pushFallSample(state, {
      speedMps: 8,
      distanceToEndM: 400,
      radiusM: 15,
      startGateCrossed: true,
    }))
    let fell = false
    for (let i = 0; i < 5; i++) {
      ;({ state, fell } = pushFallSample(state, {
        speedMps: 0.2,
        distanceToEndM: 20,
        radiusM: 15,
        startGateCrossed: true,
      }))
    }
    expect(fell).toBe(false)
  })
})
