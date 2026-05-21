import { haversineMeters } from '@/lib/attemptReplayGps'
import type { ReplayGpsPoint } from '@/lib/attemptReplayGps'
import { enrichTerrainGridPack } from '@/lib/terrain/enrichTerrainGridPack'
import type { TerrainBbox, TerrainGridPack, TerrainLayerRow } from '@/lib/terrain/types'

const PACK_VERSION = 2
const DEFAULT_CELL_M = 40
const PADDING_M = 120

type Sample = { lng: number; lat: number; alt: number | null }

function bboxFromSamples(samples: Sample[], paddingM: number): TerrainBbox {
  let west = samples[0]!.lng
  let east = samples[0]!.lng
  let south = samples[0]!.lat
  let north = samples[0]!.lat
  for (const s of samples) {
    west = Math.min(west, s.lng)
    east = Math.max(east, s.lng)
    south = Math.min(south, s.lat)
    north = Math.max(north, s.lat)
  }
  const midLat = (south + north) / 2
  const dLng = paddingM / (111_320 * Math.cos((midLat * Math.PI) / 180))
  const dLat = paddingM / 110_540
  return {
    west: west - dLng,
    east: east + dLng,
    south: south - dLat,
    north: north + dLat,
  }
}

function lngLatToCell(
  lng: number,
  lat: number,
  bbox: TerrainBbox,
  gridWidth: number,
  gridHeight: number
): { ix: number; iy: number } {
  const fx = (lng - bbox.west) / Math.max(1e-9, bbox.east - bbox.west)
  const fy = (lat - bbox.south) / Math.max(1e-9, bbox.north - bbox.south)
  return {
    ix: Math.min(gridWidth - 1, Math.max(0, Math.floor(fx * gridWidth))),
    iy: Math.min(gridHeight - 1, Math.max(0, Math.floor(fy * gridHeight))),
  }
}

function rasterizeElevations(
  samples: Sample[],
  bbox: TerrainBbox,
  gridWidth: number,
  gridHeight: number
): number[] {
  const grid = new Array<number>(gridWidth * gridHeight).fill(NaN)
  const weights = new Array<number>(gridWidth * gridHeight).fill(0)

  for (const s of samples) {
    if (s.alt == null || !Number.isFinite(s.alt)) continue
    const { ix, iy } = lngLatToCell(s.lng, s.lat, bbox, gridWidth, gridHeight)
    const idx = iy * gridWidth + ix
    if (!Number.isFinite(grid[idx]!)) {
      grid[idx] = s.alt
      weights[idx] = 1
    } else {
      const w = weights[idx]! + 1
      grid[idx] = (grid[idx]! * (w - 1) + s.alt) / w
      weights[idx] = w
    }
  }

  let fallback = 0
  for (const s of samples) {
    if (s.alt != null && Number.isFinite(s.alt)) {
      fallback = s.alt
      break
    }
  }

  for (let pass = 0; pass < 4; pass++) {
    const next = [...grid]
    for (let iy = 0; iy < gridHeight; iy++) {
      for (let ix = 0; ix < gridWidth; ix++) {
        const idx = iy * gridWidth + ix
        if (Number.isFinite(grid[idx]!)) continue
        let sum = 0
        let n = 0
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue
            const jx = ix + dx
            const jy = iy + dy
            if (jx < 0 || jy < 0 || jx >= gridWidth || jy >= gridHeight) continue
            const v = grid[jy * gridWidth + jx]!
            if (Number.isFinite(v)) {
              sum += v
              n += 1
            }
          }
        }
        if (n > 0) next[idx] = sum / n
      }
    }
    for (let i = 0; i < grid.length; i++) {
      if (!Number.isFinite(next[i]!)) next[i] = grid[i]!
    }
    grid.splice(0, grid.length, ...next)
  }

  return grid.map((v) => (Number.isFinite(v) ? v : fallback))
}

function estimateLayers(samples: Sample[], totalDistanceM: number): TerrainLayerRow[] {
  const withAlt = samples.filter((s) => s.alt != null).length
  const steep = samples.filter((s, i) => {
    if (i === 0 || s.alt == null) return false
    const p = samples[i - 1]!
    if (p.alt == null) return false
    const d = haversineMeters(p.lat, p.lng, s.lat, s.lng)
    if (d < 2) return false
    const grade = (Math.abs(s.alt! - p.alt!) / d) * 100
    return grade > 12
  }).length

  return [
    {
      key: 'buildings',
      label: 'Buildings',
      dataset: 'OpenFreeMap OSM',
      year: new Date().getFullYear(),
      count: 1,
    },
    {
      key: 'roads',
      label: 'Roads',
      dataset: 'GPS track',
      year: new Date().getFullYear(),
      count: Math.max(1, Math.round(totalDistanceM / 800)),
    },
    {
      key: 'railways',
      label: 'Railways',
      dataset: 'OSM',
      year: new Date().getFullYear(),
      count: null,
    },
    {
      key: 'waterways',
      label: 'Waterways',
      dataset: 'OSM',
      year: new Date().getFullYear(),
      count: withAlt > 10 && steep < 2 ? 1 : null,
    },
    {
      key: 'contour',
      label: 'Contour lines',
      dataset: 'GPS grid + isolíneas',
      year: new Date().getFullYear(),
      count: withAlt > 8 ? Math.max(4, Math.round(totalDistanceM / 200)) : null,
    },
  ]
}

function simplifyTrack(samples: Sample[], maxPts = 400): [number, number, number?][] {
  if (samples.length <= maxPts) {
    return samples.map((s) => [s.lng, s.lat, s.alt ?? undefined])
  }
  const step = Math.ceil(samples.length / maxPts)
  const out: [number, number, number?][] = []
  for (let i = 0; i < samples.length; i += step) {
    const s = samples[i]!
    out.push([s.lng, s.lat, s.alt ?? undefined])
  }
  const last = samples[samples.length - 1]!
  const tail = out[out.length - 1]
  if (!tail || tail[0] !== last.lng || tail[1] !== last.lat) {
    out.push([last.lng, last.lat, last.alt ?? undefined])
  }
  return out
}

/** Construye paquete de cuadrícula desde puntos GPS (primera vez por ruta). */
export function buildTerrainGridPackFromGps(
  points: ReplayGpsPoint[],
  cellSizeM = DEFAULT_CELL_M
): TerrainGridPack | null {
  if (points.length < 2) return null

  const samples: Sample[] = points.map((p) => ({
    lng: p.lng,
    lat: p.lat,
    alt: p.altitudeM != null && Number.isFinite(p.altitudeM) ? p.altitudeM : null,
  }))

  const bbox = bboxFromSamples(samples, PADDING_M)
  const midLat = (bbox.south + bbox.north) / 2
  const widthM = haversineMeters(bbox.south, bbox.west, bbox.south, bbox.east)
  const heightM = haversineMeters(bbox.south, bbox.west, bbox.north, bbox.west)
  const gridWidth = Math.min(128, Math.max(16, Math.ceil(widthM / cellSizeM)))
  const gridHeight = Math.min(128, Math.max(16, Math.ceil(heightM / cellSizeM)))

  const elevationsM = rasterizeElevations(samples, bbox, gridWidth, gridHeight)
  let totalDistanceM = 0
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!
    const b = samples[i]!
    totalDistanceM += haversineMeters(a.lat, a.lng, b.lat, b.lng)
  }

  const elevationMinM = Math.min(...elevationsM)
  const elevationMaxM = Math.max(...elevationsM)

  const base: TerrainGridPack = {
    version: PACK_VERSION,
    source: 'gps_derived',
    bbox,
    cellSizeM,
    gridWidth,
    gridHeight,
    elevationsM,
    trackLngLat: simplifyTrack(samples),
    layers: estimateLayers(samples, totalDistanceM),
    totalDistanceM,
    elevationMinM,
    elevationMaxM,
  }

  return enrichTerrainGridPack(base)
}
