import type { TerrainBbox } from '@/lib/terrain/types'

export type TerrainContourFeatureCollection = GeoJSON.FeatureCollection<
  GeoJSON.LineString,
  { elevationM: number; major: boolean }
>

function cellLngLat(
  ix: number,
  iy: number,
  bbox: TerrainBbox,
  gridWidth: number,
  gridHeight: number
): [number, number] {
  const fx = ix / Math.max(1, gridWidth - 1)
  const fy = iy / Math.max(1, gridHeight - 1)
  return [bbox.west + fx * (bbox.east - bbox.west), bbox.south + fy * (bbox.north - bbox.south)]
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function interpEdge(
  v0: number,
  v1: number,
  level: number,
  p0: [number, number],
  p1: [number, number]
): [number, number] {
  const t = Math.abs(v1 - v0) < 1e-9 ? 0.5 : (level - v0) / (v1 - v0)
  return [lerp(p0[0], p1[0], t), lerp(p0[1], p1[1], t)]
}

/** Intervalo de curva según desnivel de la ruta. */
export function pickContourIntervalM(elevationMinM: number, elevationMaxM: number): number {
  const range = elevationMaxM - elevationMinM
  if (range < 12) return 2
  if (range < 35) return 5
  if (range < 90) return 10
  return 20
}

/**
 * Isolíneas desde cuadrícula de elevación (marching squares simplificado).
 * Coordenadas en WGS84; `major` cada 5× el intervalo.
 */
export function buildContourGeoJsonFromGrid(
  elevationsM: number[],
  gridWidth: number,
  gridHeight: number,
  bbox: TerrainBbox,
  elevationMinM: number,
  elevationMaxM: number,
  intervalM?: number
): TerrainContourFeatureCollection {
  const interval = intervalM ?? pickContourIntervalM(elevationMinM, elevationMaxM)
  const start = Math.ceil(elevationMinM / interval) * interval
  const end = Math.floor(elevationMaxM / interval) * interval
  const features: TerrainContourFeatureCollection['features'] = []

  const sample = (ix: number, iy: number) => elevationsM[iy * gridWidth + ix] ?? elevationMinM

  for (let level = start; level <= end; level += interval) {
    const major = Math.round(level / interval) % 5 === 0
    const segments: [number, number][][] = []

    for (let iy = 0; iy < gridHeight - 1; iy++) {
      for (let ix = 0; ix < gridWidth - 1; ix++) {
        const v00 = sample(ix, iy)
        const v10 = sample(ix + 1, iy)
        const v11 = sample(ix + 1, iy + 1)
        const v01 = sample(ix, iy + 1)

        const p00 = cellLngLat(ix, iy, bbox, gridWidth, gridHeight)
        const p10 = cellLngLat(ix + 1, iy, bbox, gridWidth, gridHeight)
        const p11 = cellLngLat(ix + 1, iy + 1, bbox, gridWidth, gridHeight)
        const p01 = cellLngLat(ix, iy + 1, bbox, gridWidth, gridHeight)

        const b00 = v00 >= level ? 1 : 0
        const b10 = v10 >= level ? 1 : 0
        const b11 = v11 >= level ? 1 : 0
        const b01 = v01 >= level ? 1 : 0
        const idx = b00 | (b10 << 1) | (b11 << 2) | (b01 << 3)
        if (idx === 0 || idx === 15) continue

        const edges: [number, number][] = []

        const edgeBottom = () => interpEdge(v00, v10, level, p00, p10)
        const edgeRight = () => interpEdge(v10, v11, level, p10, p11)
        const edgeTop = () => interpEdge(v01, v11, level, p01, p11)
        const edgeLeft = () => interpEdge(v00, v01, level, p00, p01)

        switch (idx) {
          case 1:
          case 14:
            edges.push(edgeBottom(), edgeLeft())
            break
          case 2:
          case 13:
            edges.push(edgeBottom(), edgeRight())
            break
          case 3:
          case 12:
            edges.push(edgeLeft(), edgeRight())
            break
          case 4:
          case 11:
            edges.push(edgeRight(), edgeTop())
            break
          case 5:
            edges.push(edgeBottom(), edgeTop())
            break
          case 6:
          case 9:
            edges.push(edgeBottom(), edgeTop())
            break
          case 7:
          case 8:
            edges.push(edgeLeft(), edgeTop())
            break
          case 10:
            edges.push(edgeLeft(), edgeRight())
            break
          default:
            break
        }

        if (edges.length === 2) segments.push(edges)
      }
    }

    for (const seg of segments) {
      if (seg.length < 2) continue
      features.push({
        type: 'Feature',
        properties: { elevationM: level, major },
        geometry: { type: 'LineString', coordinates: seg },
      })
    }
  }

  return { type: 'FeatureCollection', features }
}
