import { buildContourGeoJsonFromGrid, pickContourIntervalM } from '@/lib/terrain/contourFromGrid'
import type { TerrainGridPack } from '@/lib/terrain/types'

const PACK_VERSION = 2

/** Añade contornos y metadatos v2 a paquetes cacheados sin regenerar la cuadrícula. */
export function enrichTerrainGridPack(pack: TerrainGridPack): TerrainGridPack {
  if (pack.contourGeoJson && pack.contourGeoJson.features.length > 0 && pack.version >= 2) {
    return pack
  }

  const contourIntervalM =
    pack.contourIntervalM ?? pickContourIntervalM(pack.elevationMinM, pack.elevationMaxM)
  const contourGeoJson = buildContourGeoJsonFromGrid(
    pack.elevationsM,
    pack.gridWidth,
    pack.gridHeight,
    pack.bbox,
    pack.elevationMinM,
    pack.elevationMaxM,
    contourIntervalM
  )

  const contourCount = contourGeoJson.features.length
  const layers = pack.layers.map((layer) =>
    layer.key === 'contour'
      ? { ...layer, dataset: 'GPS grid + isolíneas', count: contourCount > 0 ? contourCount : layer.count }
      : layer.key === 'buildings'
        ? { ...layer, dataset: 'OpenFreeMap OSM', count: layer.count ?? 1 }
        : layer
  )

  return {
    ...pack,
    version: PACK_VERSION,
    contourIntervalM,
    contourGeoJson,
    layers,
  }
}
