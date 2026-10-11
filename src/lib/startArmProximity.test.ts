import { isCloseEnoughToArmStart, effectiveArmMaxDistanceM } from './startArmProximity'
import { computeStartGateOffsets } from './routeAttemptGateTiming'

describe('startArmProximity', () => {
  it('con GPS ±30 m no bloquea a ~35 m del partidor', () => {
    const arm = isCloseEnoughToArmStart(35, 30)
    expect(arm.ok).toBe(true)
    expect(effectiveArmMaxDistanceM(30)).toBeGreaterThan(55)
  })

  it('rechaza lejos aunque haya error moderado', () => {
    expect(isCloseEnoughToArmStart(120, 15).ok).toBe(false)
  })
})

describe('computeStartGateOffsets fair staging', () => {
  it('no regala más de 2.5 s si el lookback GPS es enorme', () => {
    const armed = 10_000
    const fakeEarlyCrossing = armed - 15_000
    const o = computeStartGateOffsets(armed, fakeEarlyCrossing)
    expect(o.startCrossingEpochMs).toBe(armed)
    expect(o.startOffsetWallMs).toBe(0)
  })

  it('permite lookback corto al entrar al radio', () => {
    const armed = 10_000
    const crossing = armed - 1_500
    const o = computeStartGateOffsets(armed, crossing)
    expect(o.startCrossingEpochMs).toBe(crossing)
  })
})
