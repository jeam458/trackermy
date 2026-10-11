import { createDistanceSmoother, burstSmoothDistanceM } from './distanceToStartSmooth'

describe('distanceToStartSmooth', () => {
  it('atenúa un spike aislado', () => {
    const s = createDistanceSmoother({ windowSize: 5, alpha: 0.35 })
    s.push(20, 10)
    s.push(22, 10)
    s.push(21, 10)
    const spiked = s.push(75, 10)
    expect(spiked).toBeLessThan(45)
    const back = s.push(23, 10)
    expect(back).toBeLessThan(35)
  })

  it('burstSmoothDistanceM promedia varias lecturas', async () => {
    const reads = [40, 18, 22, 20]
    let i = 0
    const out = await burstSmoothDistanceM({
      sampleCount: 4,
      gapMs: 0,
      read: async () => {
        const meters = reads[i++] ?? 20
        return { meters, accuracyM: 12 }
      },
    })
    expect(out.meters).toBeGreaterThan(15)
    expect(out.meters).toBeLessThan(35)
    expect(out.samples).toBe(4)
  })
})
