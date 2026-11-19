import {
  computeSpeedDistribution,
  dynamicMisalignMinSpeed,
  dynamicFallMinPeakSpeed,
  dynamicFallMaxSpeed,
  dynamicMisalignConsecutiveFixes,
} from './routeValidationDynamic'

describe('computeSpeedDistribution', () => {
  it('devuelve null con menos de 5 muestras', () => {
    expect(computeSpeedDistribution([1, 2, 3, 4])).toBeNull()
  })

  it('calcula mediana, p10, p90, max, min', () => {
    const speeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    const dist = computeSpeedDistribution(speeds)
    expect(dist).not.toBeNull()
    expect(dist!.median).toBe(5.5)
    expect(dist!.count).toBe(10)
    expect(dist!.min).toBe(1)
    expect(dist!.max).toBe(10)
  })

  it('filtra valores no finitos y negativos', () => {
    const dist = computeSpeedDistribution([1, 2, NaN, -1, 3, 4, 5, 6])
    expect(dist).not.toBeNull()
    expect(dist!.count).toBe(6)
  })
})

describe('dynamicMisalignMinSpeed', () => {
  it('fallback estático sin distribución', () => {
    expect(dynamicMisalignMinSpeed(null)).toBe(2.5)
  })

  it('50% de la mediana con piso de 1.0', () => {
    const dist = computeSpeedDistribution([2, 4, 6, 8, 10, 12, 14, 16, 18, 20])
    const threshold = dynamicMisalignMinSpeed(dist)
    expect(threshold).toBeGreaterThanOrEqual(1.0)
    // Con velocidades [2..20], mediana=11, umbral=5.5
    expect(threshold).toBeCloseTo(5.5, 1)
  })
})

describe('dynamicFallMinPeakSpeed', () => {
  it('fallback estático sin distribución', () => {
    expect(dynamicFallMinPeakSpeed(null)).toBe(4.0)
  })

  it('80% del p90 con piso de 2.0', () => {
    const dist = computeSpeedDistribution([2, 4, 6, 8, 10, 12, 14, 16, 18, 20])
    const threshold = dynamicFallMinPeakSpeed(dist)
    expect(threshold).toBeGreaterThanOrEqual(2.0)
  })
})

describe('dynamicFallMaxSpeed', () => {
  it('fallback estático sin distribución', () => {
    expect(dynamicFallMaxSpeed(null)).toBe(0.9)
  })

  it('50% del p10 con piso de 0.5', () => {
    const dist = computeSpeedDistribution([2, 4, 6, 8, 10, 12, 14, 16, 18, 20])
    const threshold = dynamicFallMaxSpeed(dist)
    expect(threshold).toBeGreaterThanOrEqual(0.5)
  })
})

describe('dynamicMisalignConsecutiveFixes', () => {
  it('escala con la tasa de fixes', () => {
    expect(dynamicMisalignConsecutiveFixes(1)).toBe(5)
    expect(dynamicMisalignConsecutiveFixes(2)).toBe(10)
    expect(dynamicMisalignConsecutiveFixes(0.5)).toBe(3)
  })
})