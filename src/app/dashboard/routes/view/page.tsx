'use client'

import dynamic from 'next/dynamic'
import { Suspense, useState, useEffect, useMemo, useCallback, type ComponentType } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { normalizeRouteViewFrom, resolveRouteViewBackHref } from '@/lib/routeViewNavigation'
import { readHistory, writeHistory, clearHistory } from '@/lib/dashboard/navigationHistory'
import { createClient } from '@/core/infrastructure/supabase/client'
import { SupabaseRouteRepository } from '@/core/infrastructure/repositories/SupabaseRouteRepository'
import type { Route as DomainRoute } from '@/core/domain/Route'
import {
  Trophy,
  Users,
  TrendingUp,
  Gauge,
  Mountain,
  AlertTriangle,
  ListOrdered,
  ChevronDown,
  ChevronUp,
  Trash2,
  Loader2,
  Pencil,
  ArrowLeft,
  Eye,
  EyeOff,
} from 'lucide-react'
import { BrandLogoLoader } from '@/components/ui/BrandLogoLoader'
import { Skeleton } from '@/components/ui/Skeleton'
import {
  DashboardAppTopBar,
  DashboardAppTopBarHeading,
  DASHBOARD_APP_TOP_BAR_ICON_BUTTON_CLASS,
  DashboardAppTopBarTrailingCluster,
} from '@/app/dashboard/components/DashboardAppTopBar'
import { DashboardScreen } from '@/app/dashboard/components/DashboardScreen'
import { useDashboardPageContentReady } from '@/lib/dashboard/DashboardPageChromeContext'
import { cn } from '@/lib/utils'
import { formatRideDuration } from '@/lib/formatRideDuration'
import Link from 'next/link'
import { routePreviewIsVideo } from '@/lib/routePreviewMedia'
import { RouteMyRankPanel } from '@/components/routes/RouteMyRankPanel'
import { ShareRouteClipButton } from '@/components/routes/ShareRouteClipButton'
import { RouteOverviewShowcaseSection } from '@/components/routes/RouteOverviewShowcaseSection'
import {
  displaySpeedTriple,
  formatAggregatedMaxRecordedSpeedMps,
} from '@/lib/attemptSpeedDisplay'
import { canModerateRouteAsUser } from '@/lib/routeModeration'
import { deleteRouteStorageAssetsBeforeDb } from '@/lib/deleteRouteStorageAssets'
import { objectPathFromSupabasePublicUrl } from '@/lib/supabasePublicStoragePath'
import { toast } from '@/lib/toast'
import { indexedDBService } from '@/services/IndexedDBService'
import { RoutePerformanceService } from '@/services/RoutePerformanceService'

const SelectedRoutePreviewMap = dynamic(
  () =>
    import('@/components/routes/SelectedRoutePreviewMap').then((m) => ({
      default: m.SelectedRoutePreviewMap,
    })),
  {
    ssr: false,
    loading: () => (
      <div className="h-40 rounded-xl border border-slate-700 bg-slate-900/80 flex items-center justify-center text-sm text-slate-500">
        Cargando mapa del trazado…
      </div>
    ),
  }
)

interface RouteStatistics {
  total_attempts: number
  unique_riders: number
  best_time: number | null
  avg_time: number | null
  best_score: number | null
  avg_score: number | null
  max_recorded_speed: number | null
  avg_jumps: number | null
  avg_stops: number | null
}

interface RouteData {
  id: string
  name: string
  description: string | null
  distance_km: number
  elevation_gain_m: number | null
  difficulty: string
  is_public: boolean
  preview_media_url?: string | null
  created_by: string
}

interface OwnRide {
  totalTime: number
  maxSpeed: number | null
  avgSpeed: number | null
  jumps: number
  stops: number
  score: number | null
  gpsPoints: unknown
}

function numOrNull(value: unknown): number | null {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/** Bajada del dueño que aún no es pública: en Supabase o en el teléfono. */
async function loadOwnRide(routeId: string, userId: string | undefined): Promise<OwnRide | null> {
  if (userId) {
    const supabase = createClient()
    const { data } = await supabase
      .from('route_attempts')
      .select('total_time, max_speed, avg_speed, jumps_count, stops_count, overall_score, gps_points, completed_at')
      .eq('route_id', routeId)
      .eq('user_id', userId)
      .order('completed_at', { ascending: false })
      .limit(1)
    const row = data?.[0]
    if (row && numOrNull(row.total_time) != null) {
      return {
        totalTime: Number(row.total_time),
        maxSpeed: numOrNull(row.max_speed),
        avgSpeed: numOrNull(row.avg_speed),
        jumps: numOrNull(row.jumps_count) ?? 0,
        stops: numOrNull(row.stops_count) ?? 0,
        score: numOrNull(row.overall_score),
        gpsPoints: row.gps_points,
      }
    }
  }

  try {
    const sessions = await indexedDBService.getPendingSessions()
    for (const session of sessions) {
      if (session.status === 'in-progress') continue
      let meta: {
        type?: string
        routeId?: string
        serverRouteId?: string
        performance?: {
          totalTime?: number
          maxSpeed?: number
          avgSpeed?: number
          jumps?: unknown[]
          stops?: unknown[]
          overallScore?: number
        }
      } = {}
      try {
        meta = session.metadata ? JSON.parse(session.metadata) : {}
      } catch {
        continue
      }
      if (meta.serverRouteId !== routeId && meta.routeId !== routeId) continue
      if (meta.performance && numOrNull(meta.performance.totalTime) != null) {
        return {
          totalTime: Number(meta.performance.totalTime),
          maxSpeed: numOrNull(meta.performance.maxSpeed),
          avgSpeed: numOrNull(meta.performance.avgSpeed),
          jumps: meta.performance.jumps?.length ?? 0,
          stops: meta.performance.stops?.length ?? 0,
          score: numOrNull(meta.performance.overallScore),
          gpsPoints: null,
        }
      }
      const points = await indexedDBService.getSessionPoints(session.id)
      if (points.length < 2) continue
      const perf = new RoutePerformanceService().analyzePerformance(
        points.map((p) => ({
          latitude: p.latitude,
          longitude: p.longitude,
          altitude: p.altitude,
          speed: p.speed,
          timestamp: new Date(p.timestamp),
          accuracy: p.accuracy ?? undefined,
        }))
      )
      return {
        totalTime: perf.totalTime,
        maxSpeed: perf.maxSpeed,
        avgSpeed: perf.avgSpeed,
        jumps: perf.jumps.length,
        stops: perf.stops.length,
        score: perf.overallScore,
        gpsPoints: points,
      }
    }
  } catch {
    /* sin base local */
  }
  return null
}

interface RouteMetricCard {
  key: string
  label: string
  value: string
  valueClassName?: string
  icon?: ComponentType<{ size?: number; className?: string }>
  iconClassName?: string
  footer?: string
}

function RouteDashboardContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const routeId = searchParams.get('id')
  const fromParam = normalizeRouteViewFrom(searchParams.get('from'))
  const attemptIdForBack = searchParams.get('attemptId')
  const replayFromParam = searchParams.get('replayFrom')

  const explicitBackHref = useMemo(
    () =>
      resolveRouteViewBackHref(fromParam, routeId, {
        attemptId: attemptIdForBack,
        replayFrom: replayFromParam,
      }),
    [fromParam, routeId, attemptIdForBack, replayFromParam]
  )

  const goBack = useCallback(() => {
    const path = typeof window !== 'undefined' ? window.location.pathname : ''
    const search = typeof window !== 'undefined' ? window.location.search : ''
    const fullPath = search ? `${path}?${search}` : path
    const history = readHistory()
    if (history.length > 0 && history[history.length - 1] === fullPath) {
      history.pop()
    }
    const prev = history[history.length - 1]
    if (prev) {
      writeHistory(history)
      router.replace(prev)
    } else {
      clearHistory()
      router.replace(explicitBackHref ?? '/dashboard/routes')
    }
  }, [explicitBackHref, router])
  const [route, setRoute] = useState<RouteData | null>(null)
  const [domainRoute, setDomainRoute] = useState<DomainRoute | null>(null)
  const [statistics, setStatistics] = useState<RouteStatistics | null>(null)
  const [bestTime, setBestTime] = useState<any>(null)
  const [ownRide, setOwnRide] = useState<OwnRide | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  useDashboardPageContentReady(!loading && !error && !!route)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [sessionUser, setSessionUser] = useState<{ id: string; email: string | null } | null>(null)
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editIsPublic, setEditIsPublic] = useState(false)
  const [saveMetaBusy, setSaveMetaBusy] = useState(false)
  const [removePreviewBusy, setRemovePreviewBusy] = useState(false)
  const [deleteRouteModalOpen, setDeleteRouteModalOpen] = useState(false)
  const [deleteRouteBusy, setDeleteRouteBusy] = useState(false)
  const [editPanelOpen, setEditPanelOpen] = useState(false)
  const routeRepo = useMemo(() => new SupabaseRouteRepository(), [])

  const canModerate = useMemo(
    () =>
      Boolean(
        route &&
          sessionUser &&
          canModerateRouteAsUser({
            userId: sessionUser.id,
            userEmail: sessionUser.email,
            routeCreatedBy: route.created_by,
          })
      ),
    [route, sessionUser]
  )

  // Cargar datos de la ruta
  useEffect(() => {
    if (!routeId) {
      setLoading(false)
      setError('Falta el id de la ruta en la URL (?id=…)')
      return
    }

    const loadRouteData = async () => {
      try {
        const supabase = createClient()

        const {
          data: { user },
        } = await supabase.auth.getUser()
        setSessionUser(user ? { id: user.id, email: user.email ?? null } : null)

        // Cargar ruta
        const { data: routeData, error: routeError } = await supabase
          .from('routes')
          .select('*')
          .eq('id', routeId)
          .single()

        if (routeError) throw routeError
        setRoute(routeData)

        // Cargar estadísticas
        const { data: statsData } = await supabase
          .rpc('get_route_statistics', { p_route_id: routeId })

        if (statsData && statsData.length > 0) {
          setStatistics(statsData[0])
        }

        // Cargar mejor tiempo
        const { data: bestTimeData } = await supabase
          .from('route_attempts')
          .select('*')
          .eq('route_id', routeId)
          .eq('is_public', true)
          .order('total_time', { ascending: true })
          .limit(1)
          .single()

        if (bestTimeData) {
          setBestTime(bestTimeData)
        }

        const ride = await loadOwnRide(routeId, user?.id)
        setOwnRide(bestTimeData ? null : ride)
      } catch (err) {
        console.error('Error cargando ruta:', err)
        setError('No se pudo cargar la ruta')
      } finally {
        setLoading(false)
      }
    }

    loadRouteData()
  }, [routeId])

  useEffect(() => {
    if (!route) return
    setEditName(route.name)
    setEditDescription(route.description ?? '')
    setEditIsPublic(route.is_public)
  }, [route?.id, route?.name, route?.description, route?.is_public])

  const handleSaveRouteMeta = async () => {
    if (!routeId || !canModerate || !route) return
    const name = editName.trim()
    if (!name) {
      toast.error('Nombre vacío', 'Indica un nombre para la ruta.')
      return
    }
    setSaveMetaBusy(true)
    try {
      const supabase = createClient()
      const description = editDescription.trim() ? editDescription.trim() : null
      const { error } = await supabase
        .from('routes')
        .update({
          name,
          description,
          is_public: editIsPublic,
        })
        .eq('id', routeId)

      if (error) throw error
      setRoute((prev) =>
        prev ? { ...prev, name, description, is_public: editIsPublic } : prev
      )
      toast.success(
        'Cambios guardados',
        editIsPublic ? 'La ruta queda pública en Descubrir.' : 'La ruta queda privada. Solo tú la ves.'
      )
    } catch (err) {
      console.error(err)
      toast.error('No se pudo guardar', err instanceof Error ? err.message : 'Inténtalo de nuevo.')
    } finally {
      setSaveMetaBusy(false)
    }
  }

  const handleRemovePreviewMedia = async () => {
    if (!route?.preview_media_url || !routeId || !canModerate) return
    if (
      !window.confirm(
        '¿Quitar la imagen o vídeo de vista previa de esta ruta? Se borrará el archivo del almacenamiento.'
      )
    )
      return
    setRemovePreviewBusy(true)
    try {
      const supabase = createClient()
      const path = objectPathFromSupabasePublicUrl(route.preview_media_url, 'route-previews')
      if (path) {
        const { error: se } = await supabase.storage.from('route-previews').remove([path])
        if (se) console.warn('[remove preview]', se.message)
      }
      const { error } = await supabase.from('routes').update({ preview_media_url: null }).eq('id', routeId)
      if (error) throw error
      setRoute((prev) => (prev ? { ...prev, preview_media_url: null } : prev))
      toast.success('Vista previa eliminada')
    } catch (err) {
      console.error(err)
      toast.error('Error', err instanceof Error ? err.message : 'No se pudo quitar la vista previa.')
    } finally {
      setRemovePreviewBusy(false)
    }
  }

  const handleConfirmDeleteRoute = async () => {
    if (!routeId || !route || !canModerate) return
    setDeleteRouteBusy(true)
    try {
      const supabase = createClient()
      await deleteRouteStorageAssetsBeforeDb(supabase, routeId, route.preview_media_url)
      await routeRepo.deleteRoute(routeId)
      toast.success('Ruta eliminada', 'Se borraron intentos, puntos y medios asociados.')
      setDeleteRouteModalOpen(false)
      router.push('/dashboard/routes')
    } catch (err) {
      console.error(err)
      toast.error(
        'No se pudo eliminar la ruta',
        err instanceof Error ? err.message : 'Comprueba permisos o conexión.'
      )
    } finally {
      setDeleteRouteBusy(false)
    }
  }

  useEffect(() => {
    if (!routeId) {
      setDomainRoute(null)
      return
    }
    setDomainRoute(null)
    let cancelled = false
    routeRepo.getRouteById(routeId).then((r) => {
      if (!cancelled) setDomainRoute(r)
    })
    return () => {
      cancelled = true
    }
  }, [routeId, routeRepo])

  // Formatear tiempo H:MM:SS.mmm
  const formatTime = (seconds: number): string => formatRideDuration(seconds)

  const shownRide = bestTime
    ? null
    : ownRide
  const bestTimeSpeeds =
    bestTime != null
      ? displaySpeedTriple(
          bestTime.gps_points,
          bestTime.max_speed,
          bestTime.avg_speed
        )
      : shownRide
        ? displaySpeedTriple(shownRide.gpsPoints, shownRide.maxSpeed, shownRide.avgSpeed)
        : null
  const communityEmpty = !statistics || Number(statistics.total_attempts) === 0
  const showOwnNumbers = communityEmpty && shownRide != null

  const metricCards: RouteMetricCard[] = route
    ? [
        {
          key: 'distance',
          label: 'Distancia',
          value: `${route.distance_km.toFixed(2)} km`,
          icon: TrendingUp,
          iconClassName: 'text-amber-500',
        },
        {
          key: 'elevation',
          label: 'Desnivel +',
          value: route.elevation_gain_m != null ? `+${route.elevation_gain_m.toFixed(0)} m` : 'N/A',
          icon: Mountain,
          iconClassName: 'text-green-500',
        },
        {
          key: 'difficulty',
          label: 'Dificultad',
          value: route.difficulty,
          icon: Gauge,
          iconClassName: 'text-blue-500',
        },
        {
          key: 'record',
          label: shownRide ? 'Tu bajada' : 'Récord (comunidad)',
          value: bestTime
            ? formatTime(bestTime.total_time)
            : shownRide
              ? formatTime(shownRide.totalTime)
              : 'Aún no hay intentos',
          valueClassName: bestTime || shownRide
            ? 'text-lg font-bold text-amber-400 font-mono tabular-nums'
            : 'text-sm text-slate-500',
          icon: Trophy,
          iconClassName: 'text-amber-500',
          footer:
            (bestTime || shownRide) && bestTimeSpeeds
              ? `v: ${bestTimeSpeeds.maxKmh} med. ${bestTimeSpeeds.avgKmh} · sc ${(bestTime?.overall_score ?? shownRide?.score) ?? '—'}/100`
              : undefined,
        },
        ...(statistics
          ? [
              ...(route.is_public
                ? [
                    {
                      key: 'unique-riders',
                      label: 'Riders (únicos)',
                      value: showOwnNumbers ? '1' : String(statistics.unique_riders),
                      icon: Users,
                      iconClassName: 'text-gdh-muted',
                    } satisfies RouteMetricCard,
                  ]
                : []),
              {
                key: 'attempts',
                label: showOwnNumbers ? 'Tus bajadas' : 'Intentos (total)',
                value: showOwnNumbers ? '1' : String(statistics.total_attempts),
                icon: ListOrdered,
                iconClassName: 'text-gdh-sun',
              },
              {
                key: 'avg-time',
                label: showOwnNumbers ? 'Tu tiempo' : 'Tiempo promedio',
                value: showOwnNumbers && shownRide
                  ? formatTime(shownRide.totalTime)
                  : statistics.avg_time != null
                    ? formatTime(statistics.avg_time)
                    : '—',
                valueClassName: 'text-lg font-bold text-white font-mono',
              },
              {
                key: 'avg-score',
                label: showOwnNumbers ? 'Score' : 'Score promedio',
                value: showOwnNumbers && shownRide
                  ? shownRide.score != null
                    ? shownRide.score.toFixed(0)
                    : '—'
                  : statistics.avg_score != null
                    ? statistics.avg_score.toFixed(0)
                    : '—',
              },
              {
                key: 'max-speed',
                label: 'Vel. máx. registrada',
                value: showOwnNumbers && shownRide
                  ? formatAggregatedMaxRecordedSpeedMps(shownRide.maxSpeed)
                  : statistics.max_recorded_speed != null
                    ? formatAggregatedMaxRecordedSpeedMps(statistics.max_recorded_speed)
                    : '—',
                valueClassName: 'text-lg font-bold text-gdh-brand-highlight',
              },
              {
                key: 'avg-jumps',
                label: showOwnNumbers ? 'Saltos' : 'Saltos ∅',
                value: showOwnNumbers && shownRide
                  ? String(shownRide.jumps)
                  : statistics.avg_jumps != null
                    ? statistics.avg_jumps.toFixed(1)
                    : '—',
              },
              {
                key: 'avg-stops',
                label: showOwnNumbers ? 'Paradas' : 'Paradas ∅',
                value: showOwnNumbers && shownRide
                  ? String(shownRide.stops)
                  : statistics.avg_stops != null
                    ? statistics.avg_stops.toFixed(1)
                    : '—',
              },
            ] satisfies RouteMetricCard[]
          : []),
      ]
    : []

  return (
    <DashboardScreen
      className="text-slate-100"
      contentMaxWidth="7xl"
      contentClassName="space-y-6"
      header={
      <DashboardAppTopBar
        leading={
          <button
            type="button"
            onClick={goBack}
            className={cn(DASHBOARD_APP_TOP_BAR_ICON_BUTTON_CLASS)}
            aria-label="Volver"
          >
            <ArrowLeft size={22} aria-hidden />
          </button>
        }
        center={
          <DashboardAppTopBarHeading
            titleVariant="compact"
            title={route?.name ?? 'Ruta'}
            subtitle={
              <span className="line-clamp-2 text-slate-400">
                {route && !route.is_public ? 'Privada. Solo la ves tú. No sale en Descubrir.' : null}
                {route && !route.is_public && route.description?.trim() ? ' ' : null}
                {route?.description?.trim()
                  ? route.description
                  : route && route.is_public
                    ? 'Sin descripción'
                    : null}
              </span>
            }
          />
        }
        trailing={
          <DashboardAppTopBarTrailingCluster className="max-w-[min(100%,18rem)] gap-1.5 sm:max-w-none">
            {canModerate ? (
              <button
                type="button"
                onClick={() => setEditPanelOpen((open) => !open)}
                aria-label={editPanelOpen ? 'Cerrar edición de ruta' : 'Editar ruta'}
                className={cn(
                  DASHBOARD_APP_TOP_BAR_ICON_BUTTON_CLASS,
                  'shrink-0 border border-white/15 bg-white/5 hover:bg-white/10',
                )}
              >
                <Pencil size={18} aria-hidden className="text-slate-200" />
              </button>
            ) : null}
          </DashboardAppTopBarTrailingCluster>
        }
      />
      }
    >
      {loading ? (
        <div className="space-y-4 py-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-48 w-full rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
        </div>
      ) : error || !route ? (
        <div className="flex min-h-[min(40vh,320px)] flex-col items-center justify-center py-12 text-center">
          <AlertTriangle className="mx-auto mb-4 text-red-500" size={40} />
          <p className="mb-4 text-gray-400">{error || 'Ruta no encontrada'}</p>
          <button
            type="button"
            onClick={goBack}
            className="rounded-lg bg-amber-500 px-6 py-3 font-semibold text-slate-900 hover:bg-amber-400"
          >
            Volver
          </button>
        </div>
      ) : (
        <>
      {route.preview_media_url && (
        <div className="max-w-7xl mx-auto px-4 pt-4">
          <div className="relative w-full h-48 md:h-64 rounded-xl overflow-hidden border border-slate-800 bg-slate-900">
            {routePreviewIsVideo(route.preview_media_url) ? (
              <video
                src={route.preview_media_url}
                className="w-full h-full object-cover"
                muted
                loop
                playsInline
                autoPlay
                preload="metadata"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={route.preview_media_url}
                alt=""
                className="w-full h-full object-cover"
              />
            )}
            {canModerate && (
              <div className="absolute right-2 top-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleRemovePreviewMedia()}
                  disabled={removePreviewBusy}
                  className="rounded-lg border border-red-500/40 bg-black/70 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-950/80 disabled:opacity-50"
                >
                  {removePreviewBusy ? (
                    <Loader2 className="inline h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    'Quitar vista previa'
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto space-y-6 p-4 pb-24">
        {canModerate && editPanelOpen && (
          <section className="space-y-4 rounded-2xl border border-gdh-brand/25 bg-gdh-card p-4">
            <div>
              <h2 className="text-lg font-bold text-white">Gestión de la ruta</h2>
              <p className="mt-1 text-xs text-slate-500">
                Cambia el nombre, la descripción y si la ruta es pública o privada. El trazado no se edita desde aquí.
              </p>
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-400" htmlFor="route-edit-name">
                Nombre
              </label>
              <input
                id="route-edit-name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-gdh-canvas-2 px-3 py-2.5 text-white outline-none focus:border-gdh-brand/50"
                autoComplete="off"
              />
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-400" htmlFor="route-edit-desc">
                Descripción
              </label>
              <textarea
                id="route-edit-desc"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                rows={4}
                className="w-full resize-y rounded-xl border border-white/10 bg-gdh-canvas-2 px-3 py-2.5 text-white outline-none focus:border-gdh-brand/50"
              />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-gdh-canvas-2 p-3">
              <div className="flex items-center gap-2">
                {editIsPublic ? (
                  <Eye className="text-gdh-brand-highlight" size={20} aria-hidden />
                ) : (
                  <EyeOff className="text-slate-400" size={20} aria-hidden />
                )}
                <div>
                  <p className="text-sm font-medium text-white">Visibilidad</p>
                  <p className="text-xs text-slate-400">
                    {editIsPublic ? 'Pública. Sale en Descubrir.' : 'Privada. Solo tú la ves.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditIsPublic((value) => !value)}
                aria-pressed={editIsPublic}
                aria-label={editIsPublic ? 'Pasar a privada' : 'Pasar a pública'}
                className={`relative h-6 w-12 shrink-0 rounded-full transition-colors ${
                  editIsPublic ? 'bg-gdh-brand' : 'bg-slate-600'
                }`}
              >
                <span
                  className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-transform ${
                    editIsPublic ? 'left-7' : 'left-1'
                  }`}
                />
              </button>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void handleSaveRouteMeta()}
                disabled={saveMetaBusy}
                className="inline-flex items-center gap-2 rounded-xl bg-gdh-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-gdh-brand-highlight disabled:opacity-50"
              >
                {saveMetaBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                Guardar cambios
              </button>
              <button
                type="button"
                onClick={() => setDeleteRouteModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-950/30 px-4 py-2.5 text-sm font-semibold text-red-200 hover:bg-red-950/50"
              >
                <Trash2 size={16} aria-hidden />
                Eliminar ruta…
              </button>
            </div>
          </section>
        )}
        {domainRoute && domainRoute.trackPoints.length >= 2 && (
          <section className="space-y-2">
            <div>
              <h2 className="text-lg font-bold text-white">
                {route.is_public ? 'Trazado de la ruta' : 'Tu trazado'}
              </h2>
              <p className="text-xs text-slate-500">
                {route.is_public
                  ? 'Polilínea de la ficha. Tus bajadas con GPS, tiempos y análisis por tramo están en tu perfil.'
                  : 'Este recorrido es privado. El mapa y las cifras son solo tuyos.'}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-700/80 bg-slate-900/40 p-4">
              <SelectedRoutePreviewMap route={domainRoute} />
            </div>
            <ShareRouteClipButton
              name={route.name}
              distanceKm={route.distance_km}
              elevationGainM={route.elevation_gain_m}
              trackPoints={domainRoute.trackPoints}
            />
          </section>
        )}

        <section className="rounded-2xl border border-white/10 bg-gdh-card p-3">
          <button
            type="button"
            onClick={() => setDetailsOpen((o) => !o)}
            className="w-full flex items-center justify-between gap-3 text-left"
            aria-expanded={detailsOpen}
          >
            <div>
              <h2 className="text-2xl font-semibold text-white leading-tight">Detalle de la ruta</h2>
              <p className="text-xs text-slate-500 mt-1">
                {route.is_public
                  ? `Datos de pista y comunidad. Toca para ${detailsOpen ? 'ocultar' : 'ver'} métricas.`
                  : `Cifras de tu bajada privada. Toca para ${detailsOpen ? 'ocultar' : 'ver'}.`}
              </p>
            </div>
            <span className="h-9 w-9 rounded-lg border border-white/15 bg-white/5 flex items-center justify-center text-slate-300 shrink-0">
              {detailsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </span>
          </button>

          {detailsOpen && (
            <div className="mt-3 space-y-3">
              <p className="text-xs text-slate-500">
                {route.is_public
                  ? shownRide
                    ? 'Cifras de tu bajada en esta ruta. El ranking público solo entra cuando el intento es visible.'
                    : 'Datos de la pista y, si existen, cifras de la comunidad.'
                  : 'Nadie más ve esta ruta ni estas cifras.'}{' '}
                <Link href="/dashboard/profile" className="text-gdh-brand-highlight hover:text-gdh-brand-highlight/85 underline">
                  Tus intentos y análisis de bajada: perfil
                </Link>
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {metricCards.map((card) => {
                  const Icon = card.icon
                  return (
                    <div key={card.key} className="p-4 bg-slate-800/50 rounded-xl">
                      <div className="flex items-center gap-2 mb-2">
                        {Icon ? <Icon className={card.iconClassName ?? 'text-slate-400'} size={18} /> : null}
                        <span className="text-xs text-gray-400">{card.label}</span>
                      </div>
                      <p className={card.valueClassName ?? 'text-lg font-bold text-white'}>
                        {card.value}
                      </p>
                      {card.footer ? (
                        <p className="text-[10px] text-slate-500 mt-1 leading-snug">{card.footer}</p>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </section>

        {route.is_public ? (
          <RouteOverviewShowcaseSection
            routeId={route.id}
            routeName={route.name}
            routeTrackPoints={domainRoute?.trackPoints ?? []}
            replayReturnFrom={fromParam}
            canManageGallery={canModerate}
            renderBeforeGallery={
              <>
                <RouteMyRankPanel routeId={route.id} replayReturnFrom={fromParam} />
                <button
                  type="button"
                  onClick={() =>
                    routeId &&
                    router.push(`/dashboard/routes/route-ranking?id=${encodeURIComponent(routeId)}`)
                  }
                  className="w-full py-4 bg-gdh-card hover:bg-white/5 border border-white/10 text-white font-semibold rounded-2xl transition-colors flex items-center justify-center gap-2"
                >
                  <Trophy size={20} className="text-gdh-brand-highlight" />
                  Ver ranking completo
                </button>
              </>
            }
          />
        ) : null}
      </main>
        </>
      )}

      {deleteRouteModalOpen && (
        <div
          className="fixed inset-0 z-[12000] flex items-start justify-center bg-black/70 p-4 pt-[max(0.75rem,env(safe-area-inset-top))]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-route-title"
        >
          <div className="max-w-md rounded-2xl border border-white/10 bg-gdh-card p-5 shadow-xl">
            <h2 id="delete-route-title" className="text-lg font-bold text-white">
              ¿Eliminar esta ruta?
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Se borrarán de forma permanente el trazado publicado, todos los puntos, intentos, ranking, fotos y vídeos
              de intentos, comentarios y datos ligados a esta ruta. Los archivos en almacenamiento se eliminan en la
              medida de lo posible. Esta acción no se puede deshacer.
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteRouteModalOpen(false)}
                disabled={deleteRouteBusy}
                className="rounded-xl border border-white/15 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-white/5 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteRoute()}
                disabled={deleteRouteBusy}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {deleteRouteBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                Sí, eliminar
              </button>
            </div>
          </div>
        </div>
      )}

    </DashboardScreen>
  )
}

export default function RouteDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-gdh-page flex items-center justify-center">
          <BrandLogoLoader label="Cargando ruta..." compact showRing />
        </div>
      }
    >
      <RouteDashboardContent />
    </Suspense>
  )
}
