import { buildTerrainGridPackFromGps } from '@/lib/terrain/buildTerrainGridPack'
import type { ReplayGpsPoint } from '@/lib/attemptReplayGps'

function linePoints(n: number): ReplayGpsPoint[] {
  const t0 = Date.now()
  const out: ReplayGpsPoint[] = []
  for (let i = 0; i < n; i++) {
    out.push({
      lat: -33.4 + i * 0.0001,
      lng: -70.6 + i * 0.0001,
      t: t0 + i * 1000,
      altitudeM: 900 + i * 2,
    })
  }
  return out
}

describe('buildTerrainGridPackFromGps', () => {
  it('genera cuadrícula con elevaciones y capas', () => {
    const pack = buildTerrainGridPackFromGps(linePoints(40))
    expect(pack).not.toBeNull()
    expect(pack!.elevationsM.length).toBe(pack!.gridWidth * pack!.gridHeight)
    expect(pack!.trackLngLat.length).toBeGreaterThan(2)
    expect(pack!.layers.length).toBeGreaterThan(0)
    expect(pack!.elevationMaxM).toBeGreaterThanOrEqual(pack!.elevationMinM)
    expect(pack!.version).toBeGreaterThanOrEqual(2)
    expect(pack!.contourGeoJson?.features.length).toBeGreaterThan(0)
  })
})
