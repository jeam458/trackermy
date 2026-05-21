import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/core/infrastructure/supabase/server'
import { parseReplayGpsPoints } from '@/lib/attemptReplayGps'
import { ensureRouteTerrainGrid, fetchRouteTerrainGrid } from '@/lib/terrain/terrainGridService'

const postSchema = z.object({
  routeId: z.string().uuid(),
  gpsPoints: z.array(z.unknown()).optional(),
})

export async function GET(req: Request) {
  const routeId = new URL(req.url).searchParams.get('routeId')?.trim()
  if (!routeId) {
    return NextResponse.json({ error: 'routeId requerido' }, { status: 400 })
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })

  const grid = await fetchRouteTerrainGrid(supabase, routeId)
  if (!grid) {
    return NextResponse.json({ grid: null, ready: false })
  }

  return NextResponse.json({ grid, ready: true })
}

export async function POST(req: Request) {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }

  const parsed = postSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Parámetros inválidos' }, { status: 400 })
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })

  const { routeId, gpsPoints } = parsed.data
  const { data: route } = await supabase
    .from('routes')
    .select('id, is_public, created_by')
    .eq('id', routeId)
    .maybeSingle()

  if (!route) {
    return NextResponse.json({ error: 'Ruta no encontrada' }, { status: 404 })
  }

  const canAccess =
    route.is_public === true || String(route.created_by) === String(user.id)
  if (!canAccess) {
    return NextResponse.json({ error: 'Sin permiso' }, { status: 403 })
  }

  const fallbackGps =
    gpsPoints && gpsPoints.length > 0 ? parseReplayGpsPoints(gpsPoints) : null

  const result = await ensureRouteTerrainGrid(supabase, routeId, fallbackGps)
  if (!result.grid) {
    const hint =
      (fallbackGps?.length ?? 0) < 2
        ? 'faltan puntos GPS válidos en el intento o en la ruta'
        : 'no se pudo guardar en la base de datos (permisos o datos incompletos)'
    return NextResponse.json(
      { error: `No se pudo generar la cuadrícula (${hint})` },
      { status: 422 }
    )
  }

  return NextResponse.json({
    grid: result.grid,
    ready: true,
    created: result.created,
  })
}
