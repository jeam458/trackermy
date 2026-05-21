import type { SupabaseClient } from '@supabase/supabase-js'
import { parseReplayGpsPoints, type ReplayGpsPoint } from '@/lib/attemptReplayGps'
import { buildTerrainGridPackFromGps } from '@/lib/terrain/buildTerrainGridPack'
import { enrichTerrainGridPack } from '@/lib/terrain/enrichTerrainGridPack'
import type { RouteTerrainGridRow, TerrainGridPack } from '@/lib/terrain/types'

export type { RouteTerrainGridRow, TerrainGridPack }

export async function fetchRouteTerrainGrid(
  supabase: SupabaseClient,
  routeId: string
): Promise<RouteTerrainGridRow | null> {
  const { data, error } = await supabase
    .from('route_terrain_grids')
    .select('*')
    .eq('route_id', routeId)
    .eq('status', 'ready')
    .maybeSingle()
  if (error || !data) return null
  return data as unknown as RouteTerrainGridRow
}

async function loadRouteTrackPoints(
  supabase: SupabaseClient,
  routeId: string
): Promise<ReplayGpsPoint[]> {
  const { data: rows } = await supabase
    .from('route_track_points')
    .select('latitude, longitude, altitude, timestamp, order_index')
    .eq('route_id', routeId)
    .order('order_index', { ascending: true })

  if (!rows?.length) return []

  const raw = rows.map((r) => {
    const row = r as {
      latitude: number
      longitude: number
      altitude?: number | null
      timestamp?: string | null
    }
    return {
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      altitude: row.altitude != null ? Number(row.altitude) : undefined,
      timestamp: row.timestamp ? new Date(row.timestamp) : undefined,
    }
  })

  return parseReplayGpsPoints(
    raw.map((p) => ({
      latitude: p.latitude,
      longitude: p.longitude,
      altitude: p.altitude,
      timestamp: p.timestamp?.toISOString(),
    }))
  )
}

/** Obtiene cuadrícula en BD o la genera desde GPS/trazado de la ruta. */
export async function ensureRouteTerrainGrid(
  supabase: SupabaseClient,
  routeId: string,
  fallbackGps?: ReplayGpsPoint[] | null
): Promise<{ grid: RouteTerrainGridRow | null; created: boolean }> {
  const existing = await fetchRouteTerrainGrid(supabase, routeId)
  if (existing?.grid_pack) return { grid: existing, created: false }

  let points = await loadRouteTrackPoints(supabase, routeId)
  if (points.length < 2 && fallbackGps && fallbackGps.length >= 2) {
    points = fallbackGps
  }
  if (points.length < 2) return { grid: null, created: false }

  const pack = buildTerrainGridPackFromGps(points)
  if (!pack) return { grid: null, created: false }

  const row = {
    route_id: routeId,
    bbox: pack.bbox,
    grid_pack: pack,
    source: pack.source,
    status: 'ready' as const,
    cell_size_m: pack.cellSizeM,
    pack_version: pack.version,
  }

  const { data, error } = await supabase.from('route_terrain_grids').insert(row).select('*').single()

  if (error) {
    if (error.code === '23505') {
      const again = await fetchRouteTerrainGrid(supabase, routeId)
      return { grid: again, created: false }
    }
    console.warn('[terrain-grid] insert:', error.message)
    return { grid: null, created: false }
  }

  return { grid: data as unknown as RouteTerrainGridRow, created: true }
}

export function terrainGridPackFromRow(row: RouteTerrainGridRow | null): TerrainGridPack | null {
  if (!row?.grid_pack || typeof row.grid_pack !== 'object') return null
  return enrichTerrainGridPack(row.grid_pack as TerrainGridPack)
}
