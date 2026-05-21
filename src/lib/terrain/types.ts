export type TerrainBbox = {
  west: number
  south: number
  east: number
  north: number
}

export type TerrainLayerRow = {
  key: string
  label: string
  dataset: string
  year: number
  count: number | null
}

export type TerrainContourGeoJson = GeoJSON.FeatureCollection<
  GeoJSON.LineString,
  { elevationM: number; major: boolean }
>

export type TerrainGridPack = {
  version: number
  source: 'gps_derived' | 'topoexport' | 'hybrid'
  bbox: TerrainBbox
  cellSizeM: number
  gridWidth: number
  gridHeight: number
  /** Elevación (m) por celda, fila-major sur→norte. */
  elevationsM: number[]
  /** Polilínea simplificada para animación 3D [lng, lat, alt?][] */
  trackLngLat: [number, number, number?][]
  /** Isolíneas generadas desde la cuadrícula (v2+). */
  contourGeoJson?: TerrainContourGeoJson
  contourIntervalM?: number
  layers: TerrainLayerRow[]
  totalDistanceM: number
  elevationMinM: number
  elevationMaxM: number
}

export type RouteTerrainGridRow = {
  id: string
  route_id: string
  bbox: TerrainBbox
  grid_pack: TerrainGridPack
  source: string
  status: 'pending' | 'ready' | 'failed'
  cell_size_m: number
  pack_version: number
  created_at: string
  updated_at: string
}
