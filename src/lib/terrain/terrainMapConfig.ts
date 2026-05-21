/** DEM público MapLibre (demo). Sustituir con MapTiler Terrain RGB si hay `NEXT_PUBLIC_MAPTILER_KEY`. */
export const TERRAIN_DEM_TILEJSON =
  process.env.NEXT_PUBLIC_TERRAIN_DEM_URL?.trim() ||
  'https://demotiles.maplibre.org/terrain-tiles/tiles.json'

export const OPENFREEMAP_PLANET_TILEJSON = 'https://tiles.openfreemap.org/planet'

/** Relieve suave tipo maqueta topográfica (no exagerado). */
export const TERRAIN_EXAGGERATION = 1.12

export const TERRAIN_HILLSHADE = {
  shadow: '#0c1220',
  highlight: '#3d4f66',
  accent: '#1e293b',
  direction: 315,
  exaggeration: 0.28,
} as const

export const TERRAIN_BUILDING_PAINT = {
  color: '#1a2332',
  opacity: 0.42,
} as const

/** Alineado con `--gdh-trail-muted` y `--gdh-brand-highlight` del template. */
export const TERRAIN_CONTOUR_PAINT = {
  minor: { color: '#6e625c', width: 0.7, opacity: 0.38 },
  major: { color: '#c9784f', width: 1.05, opacity: 0.48 },
} as const
