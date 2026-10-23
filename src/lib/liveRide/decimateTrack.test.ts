import { decimateTrackForDisplay } from './decimateTrack'

describe('decimateTrackForDisplay', () => {
  it('conserva el primer y el último punto', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({
      latitude: i,
      longitude: i,
    }))
    const out = decimateTrackForDisplay(pts, 8)
    expect(out.length).toBeLessThanOrEqual(9)
    expect(out[0]).toEqual(pts[0])
    expect(out[out.length - 1]).toEqual(pts[49])
  })

  it('descarta coordenadas inválidas', () => {
    const out = decimateTrackForDisplay(
      [
        { latitude: 1, longitude: 2 },
        { latitude: Number.NaN, longitude: 2 },
        { latitude: 3, longitude: 4 },
      ],
      10
    )
    expect(out).toEqual([
      { latitude: 1, longitude: 2 },
      { latitude: 3, longitude: 4 },
    ])
  })
})
