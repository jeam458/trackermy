import { buildContourGeoJsonFromGrid, pickContourIntervalM } from '@/lib/terrain/contourFromGrid'
import type { TerrainBbox } from '@/lib/terrain/types'

const bbox: TerrainBbox = { west: -70.61, south: -33.41, east: -70.59, north: -33.39 }

describe('contourFromGrid', () => {
  it('elige intervalo según desnivel', () => {
    expect(pickContourIntervalM(100, 108)).toBe(2)
    expect(pickContourIntervalM(100, 130)).toBe(5)
    expect(pickContourIntervalM(100, 250)).toBe(20)
  })

  it('genera isolíneas desde cuadrícula', () => {
    const w = 12
    const h = 12
    const elevationsM: number[] = []
    for (let iy = 0; iy < h; iy++) {
      for (let ix = 0; ix < w; ix++) {
        elevationsM.push(900 + ix * 2 + iy * 1.5)
      }
    }
    const fc = buildContourGeoJsonFromGrid(elevationsM, w, h, bbox, 900, 930, 5)
    expect(fc.features.length).toBeGreaterThan(0)
    expect(fc.features[0]?.geometry.type).toBe('LineString')
  })
})
