import { parseReplayGpsPoints } from '@/lib/attemptReplayGps'

describe('parseReplayGpsPoints', () => {
  it('acepta formato legacy latitude/longitude/timestamp', () => {
    const pts = parseReplayGpsPoints([
      { latitude: -33.4, longitude: -70.6, timestamp: '2024-01-01T00:00:00.000Z', altitude: 900 },
      { latitude: -33.41, longitude: -70.61, timestamp: '2024-01-01T00:00:10.000Z', altitude: 910 },
    ])
    expect(pts).toHaveLength(2)
    expect(pts[0]?.lat).toBe(-33.4)
    expect(pts[0]?.altitudeM).toBe(900)
  })

  it('acepta formato ReplayGpsPoint lat/lng/t del cliente', () => {
    const pts = parseReplayGpsPoints([
      { lat: -33.4, lng: -70.6, t: 1_700_000_000_000, altitudeM: 900 },
      { lat: -33.41, lng: -70.61, t: 1_700_000_010_000, altitudeM: 910 },
    ])
    expect(pts).toHaveLength(2)
    expect(pts[1]?.lng).toBe(-70.61)
  })
})
