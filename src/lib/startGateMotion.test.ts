import {
  createStartGateMotionState,
  estimateNoiseFloorMps,
  computeMotionThresholdMps,
  computeRollingSpeedMps,
  pushStartGateMotionSample,
} from './startGateMotion'

describe('estimateNoiseFloorMps', () => {
  it('devuelve null con menos de 3 muestras', () => {
    expect(estimateNoiseFloorMps([1, 2], [1000, 1000])).toBeNull()
  })

  it('calcula mediana(distancias) / mediana(intervalos)', () => {
    // 3 fixes, 2 m de jitter, 1000 ms de intervalo → 2 m/s
    const nf = estimateNoiseFloorMps([2, 2, 2], [1000, 1000, 1000])
    expect(nf).toBeCloseTo(2.0, 1)
  })

  it('es robusto a outliers (mediana)', () => {
    // Un spike de 50 m no afecta la mediana
    const nf = estimateNoiseFloorMps([2, 2, 50, 2, 2], [1000, 1000, 1000, 1000, 1000])
    expect(nf).toBeCloseTo(2.0, 1)
  })

  it('acota el rango a 0.1–15 m/s', () => {
    expect(estimateNoiseFloorMps([0.01, 0.01, 0.01], [1000, 1000, 1000])).toBe(0.1)
    expect(estimateNoiseFloorMps([100, 100, 100], [1000, 1000, 1000])).toBe(15)
  })
})

describe('computeMotionThresholdMps', () => {
  it('usa el ruido × factor como base', () => {
    const t = computeMotionThresholdMps(2.0, null, false)
    expect(t).toBeCloseTo(2.0 * 1.3, 2)
  })

  it('considera el baseline del rider', () => {
    // rider que rodaba a 8 m/s → 8 × 0.3 = 2.4
    const t = computeMotionThresholdMps(1.0, 8.0, false)
    expect(t).toBeCloseTo(Math.max(1.0 * 1.3, 8.0 * 0.3, 0.3), 2)
  })

  it('aplica bonus de dirección consistente', () => {
    const without = computeMotionThresholdMps(2.0, null, false)
    const withDir = computeMotionThresholdMps(2.0, null, true)
    expect(withDir).toBeCloseTo(without * 0.8, 2)
  })

  it('tiene piso absoluto de 0.3 m/s', () => {
    const t = computeMotionThresholdMps(0.1, null, false)
    expect(t).toBeGreaterThanOrEqual(0.3)
  })
})

describe('computeRollingSpeedMps', () => {
  it('es max(2.0, noiseFloor × 1.5)', () => {
    expect(computeRollingSpeedMps(1.0)).toBeCloseTo(2.0, 2)
    expect(computeRollingSpeedMps(2.0)).toBeCloseTo(3.0, 2)
  })
})

describe('pushStartGateMotionSample', () => {
  const t0 = 1000

  it('rider parado con GPS ±5 m: no confirma movimiento', () => {
    let state = createStartGateMotionState(null)
    const fixes = [
      { latitude: 0, longitude: 0, timestamp: new Date(t0), deviceSpeedMps: null },
      { latitude: 0.00001, longitude: 0, timestamp: new Date(t0 + 1000), deviceSpeedMps: null },
      { latitude: 0.000005, longitude: 0.000005, timestamp: new Date(t0 + 2000), deviceSpeedMps: null },
      { latitude: 0.000015, longitude: 0, timestamp: new Date(t0 + 3000), deviceSpeedMps: null },
      { latitude: 0.000008, longitude: 0.000003, timestamp: new Date(t0 + 4000), deviceSpeedMps: null },
    ]
    let confirmed = false
    for (const f of fixes) {
      const r = pushStartGateMotionSample(state, f, f.timestamp.getTime())
      state = r.state
      confirmed = r.confirmed
    }
    expect(confirmed).toBe(false)
  })

  it('rider rodando a 8 m/s: confirma inmediato', () => {
    let state = createStartGateMotionState(null)
    const r = pushStartGateMotionSample(
      state,
      { latitude: 0, longitude: 0, timestamp: new Date(t0), deviceSpeedMps: 8.0 },
      t0
    )
    expect(r.confirmed).toBe(true)
    expect(r.speedMps).toBeCloseTo(8.0, 1)
  })

  it('rider que arranca después de 3 s: confirma tras ventana de 2 s', () => {
    let state = createStartGateMotionState(null)
    // 3 fixes parado
    const stationary = [
      { latitude: 0, longitude: 0, timestamp: new Date(t0), deviceSpeedMps: null },
      { latitude: 0.00001, longitude: 0, timestamp: new Date(t0 + 1000), deviceSpeedMps: null },
      { latitude: 0.000005, longitude: 0, timestamp: new Date(t0 + 2000), deviceSpeedMps: null },
    ]
    for (const f of stationary) {
      const r = pushStartGateMotionSample(state, f, f.timestamp.getTime())
      state = r.state
    }
    // Ahora rodando: 3 fixes a ~5 m/s (desplazamiento ~5 m/fix)
    const rolling = [
      { latitude: 0.00005, longitude: 0, timestamp: new Date(t0 + 3000), deviceSpeedMps: 5.0 },
      { latitude: 0.00010, longitude: 0, timestamp: new Date(t0 + 4000), deviceSpeedMps: 5.0 },
      { latitude: 0.00015, longitude: 0, timestamp: new Date(t0 + 5000), deviceSpeedMps: 5.0 },
    ]
    let confirmed = false
    for (const f of rolling) {
      const r = pushStartGateMotionSample(state, f, f.timestamp.getTime())
      state = r.state
      confirmed = r.confirmed
    }
    expect(confirmed).toBe(true)
  })

  it('rider con baseline de 8 m/s: umbral se ajusta al baseline', () => {
    let state = createStartGateMotionState(8.0)
    const r = pushStartGateMotionSample(
      state,
      { latitude: 0, longitude: 0, timestamp: new Date(t0), deviceSpeedMps: 1.0 },
      t0
    )
    // threshold = max(noiseFloor*1.3, 8*0.3, 0.3) = max(1.3, 2.4, 0.3) = 2.4
    // speedMps = 1.0 < 2.4 → no confirma por streak
    // pero tampoco es "ya rodando" (1.0 < max(2.0, noiseFloor*1.5))
    expect(r.confirmed).toBe(false)
    expect(r.thresholdMps).toBeGreaterThanOrEqual(2.4)
  })

  it('mantiene confirmado una vez confirmado', () => {
    let state = createStartGateMotionState(null)
    const r1 = pushStartGateMotionSample(
      state,
      { latitude: 0, longitude: 0, timestamp: new Date(t0), deviceSpeedMps: 8.0 },
      t0
    )
    state = r1.state
    expect(r1.confirmed).toBe(true)

    // Siguiente fix parado → sigue confirmado
    const r2 = pushStartGateMotionSample(
      state,
      { latitude: 0.00001, longitude: 0, timestamp: new Date(t0 + 1000), deviceSpeedMps: null },
      t0 + 1000
    )
    expect(r2.confirmed).toBe(true)
  })

  it('devuelve speedMps fusionado (implícito + dispositivo)', () => {
    let state = createStartGateMotionState(null)
    const r1 = pushStartGateMotionSample(
      state,
      { latitude: 0, longitude: 0, timestamp: new Date(t0), deviceSpeedMps: null },
      t0
    )
    state = r1.state
    const r2 = pushStartGateMotionSample(
      state,
      { latitude: 0.0001, longitude: 0, timestamp: new Date(t0 + 1000), deviceSpeedMps: 3.0 },
      t0 + 1000
    )
    // Velocidad implícita ≈ 11 m/s, dispositivo 3 m/s → fusionado = max(11, 3) = 11
    expect(r2.speedMps).toBeGreaterThan(3.0)
  })
})