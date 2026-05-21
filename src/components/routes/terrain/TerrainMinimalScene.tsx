'use client'

import { useEffect } from 'react'
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import type { TerrainContourGeoJson } from '@/lib/terrain/types'
import {
  OPENFREEMAP_PLANET_TILEJSON,
  TERRAIN_BUILDING_PAINT,
  TERRAIN_CONTOUR_PAINT,
  TERRAIN_DEM_TILEJSON,
  TERRAIN_EXAGGERATION,
  TERRAIN_HILLSHADE,
} from '@/lib/terrain/terrainMapConfig'

const DEM_SOURCE = 'patt-terrain-dem'
const OFM_SOURCE = 'patt-openfreemap'
const CONTOUR_SOURCE = 'patt-route-contours'

const LAYER_IDS = {
  hillshade: 'patt-hillshade',
  contourMinor: 'patt-contour-minor',
  contourMajor: 'patt-contour-major',
  buildings: 'patt-buildings-3d',
  waterways: 'patt-waterways',
} as const

/** Inserta capas Patt debajo de etiquetas (place names) del estilo base. */
function firstBaseSymbolLayerId(map: MapLibreMap): string | undefined {
  const layers = map.getStyle()?.layers ?? []
  for (const layer of layers) {
    const id = layer.id
    if (!id || id.startsWith('patt-')) continue
    if (layer.type === 'symbol') return id
  }
  return undefined
}

export type TerrainMinimalSceneProps = {
  contourGeoJson?: TerrainContourGeoJson | null
}

/**
 * Escena topográfica minimalista: DEM 3D, sombreado suave, isolíneas de ruta y edificios OSM discretos.
 */
export function TerrainMinimalScene({ contourGeoJson }: TerrainMinimalSceneProps) {
  const { map, isLoaded } = useMap()

  useEffect(() => {
    if (!map || !isLoaded) return

    const ensureDem = () => {
      if (!map.getSource(DEM_SOURCE)) {
        map.addSource(DEM_SOURCE, {
          type: 'raster-dem',
          url: TERRAIN_DEM_TILEJSON,
          tileSize: 256,
        })
      }
      map.setTerrain({ source: DEM_SOURCE, exaggeration: TERRAIN_EXAGGERATION })
    }

    const ensureHillshade = () => {
      if (!map.getLayer(LAYER_IDS.hillshade)) {
        map.addLayer({
          id: LAYER_IDS.hillshade,
          type: 'hillshade',
          source: DEM_SOURCE,
          paint: {
            'hillshade-shadow-color': TERRAIN_HILLSHADE.shadow,
            'hillshade-highlight-color': TERRAIN_HILLSHADE.highlight,
            'hillshade-accent-color': TERRAIN_HILLSHADE.accent,
            'hillshade-illumination-direction': TERRAIN_HILLSHADE.direction,
            'hillshade-exaggeration': TERRAIN_HILLSHADE.exaggeration,
          },
        })
      }
    }

    const ensureOpenFreeMap = () => {
      const beforeLabels = firstBaseSymbolLayerId(map)
      if (!map.getSource(OFM_SOURCE)) {
        map.addSource(OFM_SOURCE, {
          type: 'vector',
          url: OPENFREEMAP_PLANET_TILEJSON,
        })
      }
      if (!map.getLayer(LAYER_IDS.waterways)) {
        map.addLayer(
          {
            id: LAYER_IDS.waterways,
            type: 'line',
            source: OFM_SOURCE,
            'source-layer': 'waterway',
            minzoom: 10,
            paint: {
              'line-color': '#1e3a5f',
              'line-width': 1,
              'line-opacity': 0.35,
            },
          },
          beforeLabels
        )
      }
      if (!map.getLayer(LAYER_IDS.buildings)) {
        map.addLayer(
          {
            id: LAYER_IDS.buildings,
            type: 'fill-extrusion',
            source: OFM_SOURCE,
            'source-layer': 'building',
            minzoom: 13,
            filter: ['!=', ['get', 'hide_3d'], true],
            paint: {
              'fill-extrusion-color': TERRAIN_BUILDING_PAINT.color,
              'fill-extrusion-height': [
                'coalesce',
                ['get', 'render_height'],
                ['*', ['get', 'height'], 1],
                6,
              ],
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
              'fill-extrusion-opacity': TERRAIN_BUILDING_PAINT.opacity,
            },
          },
          beforeLabels
        )
      }
    }

    const ensureContours = () => {
      if (!contourGeoJson?.features?.length) return
      const beforeLabels = firstBaseSymbolLayerId(map)
      const existing = map.getSource(CONTOUR_SOURCE) as GeoJSONSource | undefined
      if (existing) {
        existing.setData(contourGeoJson)
        if (map.getLayer(LAYER_IDS.contourMinor)) {
          map.setPaintProperty(LAYER_IDS.contourMinor, 'line-color', TERRAIN_CONTOUR_PAINT.minor.color)
          map.setPaintProperty(LAYER_IDS.contourMinor, 'line-opacity', TERRAIN_CONTOUR_PAINT.minor.opacity)
        }
        if (map.getLayer(LAYER_IDS.contourMajor)) {
          map.setPaintProperty(LAYER_IDS.contourMajor, 'line-color', TERRAIN_CONTOUR_PAINT.major.color)
          map.setPaintProperty(LAYER_IDS.contourMajor, 'line-opacity', TERRAIN_CONTOUR_PAINT.major.opacity)
        }
        return
      }
      map.addSource(CONTOUR_SOURCE, { type: 'geojson', data: contourGeoJson })
      map.addLayer(
        {
          id: LAYER_IDS.contourMinor,
          type: 'line',
          source: CONTOUR_SOURCE,
          filter: ['==', ['get', 'major'], false],
          paint: {
            'line-color': TERRAIN_CONTOUR_PAINT.minor.color,
            'line-width': TERRAIN_CONTOUR_PAINT.minor.width,
            'line-opacity': TERRAIN_CONTOUR_PAINT.minor.opacity,
          },
        },
        beforeLabels
      )
      map.addLayer(
        {
          id: LAYER_IDS.contourMajor,
          type: 'line',
          source: CONTOUR_SOURCE,
          filter: ['==', ['get', 'major'], true],
          paint: {
            'line-color': TERRAIN_CONTOUR_PAINT.major.color,
            'line-width': TERRAIN_CONTOUR_PAINT.major.width,
            'line-opacity': TERRAIN_CONTOUR_PAINT.major.opacity,
          },
        },
        beforeLabels
      )
    }

    try {
      ensureDem()
      ensureHillshade()
      ensureOpenFreeMap()
      ensureContours()
    } catch (e) {
      console.warn('[TerrainMinimalScene]', e)
    }

    return () => {
      try {
        if (map.getTerrain()) map.setTerrain(null)
        for (const id of Object.values(LAYER_IDS)) {
          if (map.getLayer(id)) map.removeLayer(id)
        }
        for (const src of [CONTOUR_SOURCE, OFM_SOURCE, DEM_SOURCE]) {
          if (map.getSource(src)) map.removeSource(src)
        }
      } catch {
        /* map destroyed */
      }
    }
  }, [map, isLoaded, contourGeoJson])

  return null
}
