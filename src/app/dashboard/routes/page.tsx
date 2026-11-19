'use client'

import dynamic from 'next/dynamic'
import { useState, useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { createClient } from '@/core/infrastructure/supabase/client'
import { SupabaseRouteRepository } from '@/core/infrastructure/repositories/SupabaseRouteRepository'
import { Route } from '@/core/domain/Route'
import {
  Plus,
  MapPin,
  Map,
  TrendingUp,
  Mountain,
  Clock,
  MoreVertical,
  Edit2,
  Trash2,
  Eye,
  EyeOff,
  X,
  Menu,
} from 'lucide-react'
import { PageLoadingShimmer } from '@/components/ui/PageLoadingShimmer'
import { EmptyState } from '@/components/ui/EmptyState'
import { RouteCardSkeleton } from '@/components/ui/Skeleton'
import { AnimeIconButton } from '@/components/ui/AnimeIconButton'
import {
  DashboardAppTopBar,
  DashboardAppTopBarHeading,
  DASHBOARD_APP_TOP_BAR_ICON_BUTTON_CLASS,
  DashboardAppTopBarTrailingCluster,
} from '@/app/dashboard/components/DashboardAppTopBar'
import { DashboardPageShell } from '@/app/dashboard/components/DashboardPageShell'
import { useDashboardPageContentReady } from '@/lib/dashboard/DashboardPageChromeContext'
import { useDashboardSidebar } from '@/lib/dashboard/DashboardSidebarContext'
import { cn } from '@/lib/utils'
import { getAuthUserOrNull, readCachedAuthUser } from '@/lib/authSession'
import { routeViewUrl } from '@/lib/routeViewNavigation'
import { routePreviewIsVideo } from '@/lib/routePreviewMedia'
import { fetchSampledPreviewPointsByRouteIds, thumbnailTrackPoints } from '@/lib/routeListPreviewTrack'
import { RouteTraceThumbnail } from '@/components/routes/RouteTraceThumbnail'
import { UnifyDuplicateRoutesModal } from '@/components/routes/UnifyDuplicateRoutesModal'
import { groupRoutesByName } from '@/lib/routeName'
import { toast } from '@/lib/toast'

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

type RoutesListCache = { userId: string; routes: Route[] }

/** Sobrevive al desmontar la pantalla para que Volver no muestre el loader. */
let routesListCache: RoutesListCache | null = null

const ROUTES_FETCH_TIMEOUT_MS = 8_000

function rememberRoutes(userId: string, next: Route[]) {
  routesListCache = { userId, routes: next }
}

function DifficultyBadge({ difficulty }: { difficulty: string }) {
  const config: Record<string, { color: string; label: string }> = {
    Beginner: {
      color: 'border-gdh-brand/35 bg-gdh-brand/15 text-gdh-brand-highlight',
      label: 'Principiante',
    },
    Intermediate: {
      color: 'border-gdh-brand/40 bg-gdh-brand/20 text-[#9eb8cc]',
      label: 'Intermedio',
    },
    Expert: {
      color: 'border-gdh-brand-highlight/45 bg-gdh-brand-highlight/15 text-gdh-brand-highlight',
      label: 'Experto',
    },
  }

  const { color, label } = config[difficulty] || config.Beginner

  return (
    <span className={`rounded-full border px-2 py-1 text-xs font-medium ${color}`}>{label}</span>
  )
}

function RouteCard({
  route,
  onDelete,
  onToggleVisibility,
  onMapPreview,
  mapPreviewOpen,
  mapPreviewLoading,
}: {
  route: Route
  onDelete: (id: string) => void
  onToggleVisibility: (id: string, isPublic: boolean) => void
  onMapPreview: (r: Route) => void | Promise<void>
  mapPreviewOpen: boolean
  mapPreviewLoading: boolean
}) {
  const [showMenu, setShowMenu] = useState(false)

  return (
    <div className="overflow-hidden rounded-[1.5rem] border border-gdh-brand/25 bg-gdh-card shadow-lg transition-all duration-200 hover:border-gdh-brand/40 hover:shadow-xl hover:-translate-y-0.5">
      {/* Header con vista previa (imagen / GIF / clip) o placeholder */}
      <div className="relative h-32 overflow-hidden bg-gradient-to-br from-gdh-brand/25 via-gdh-card to-gdh-brand-highlight/20">
        {route.previewMediaUrl ? (
          routePreviewIsVideo(route.previewMediaUrl) ? (
            <video
              src={route.previewMediaUrl}
              className="absolute inset-0 h-full w-full object-cover"
              muted
              loop
              playsInline
              autoPlay
              preload="metadata"
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={route.previewMediaUrl}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
            />
          )
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <RouteTraceThumbnail trackPoints={thumbnailTrackPoints(route)} />
          </div>
        )}

        {/* Badge de visibilidad */}
        <div className="absolute top-3 right-3">
          {route.isPublic ? (
            <span className="flex items-center gap-1 rounded-full border border-gdh-brand/40 bg-gdh-brand/25 px-2 py-1 text-xs text-gdh-brand-highlight">
              <Eye size={12} />
              Pública
            </span>
          ) : (
            <span className="flex items-center gap-1 rounded-full bg-slate-800/90 px-2 py-1 text-xs text-slate-400">
              <EyeOff size={12} />
              Privada
            </span>
          )}
        </div>
      </div>

      {/* Contenido */}
      <div className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <h3 className="font-bold text-white truncate">{route.name}</h3>
            {route.description && (
              <p className="text-sm text-gray-400 truncate mt-1">{route.description}</p>
            )}
          </div>

          {/* Menú */}
          <div className="relative">
            <button
              onClick={() => setShowMenu(!showMenu)}
              className="p-2 hover:bg-slate-800 rounded-lg transition-colors"
            >
              <MoreVertical size={16} className="text-gray-400" />
            </button>

            {showMenu && (
              <div className="absolute right-0 top-full mt-1 bg-slate-800 border border-slate-700 rounded-lg shadow-xl z-10 min-w-[150px]">
                <button
                  onClick={() => {
                    onToggleVisibility(route.id, !route.isPublic)
                    setShowMenu(false)
                  }}
                  className="w-full px-4 py-2 text-left text-sm hover:bg-slate-700 flex items-center gap-2"
                >
                  {route.isPublic ? <EyeOff size={16} /> : <Eye size={16} />}
                  {route.isPublic ? 'Hacer privada' : 'Hacer pública'}
                </button>
                <Link
                  href={`/dashboard/routes/edit?id=${encodeURIComponent(route.id)}`}
                  className="w-full px-4 py-2 text-left text-sm hover:bg-slate-700 flex items-center gap-2"
                  onClick={() => setShowMenu(false)}
                >
                  <Edit2 size={16} />
                  Editar
                </Link>
                <button
                  onClick={() => {
                    onDelete(route.id)
                    setShowMenu(false)
                  }}
                  className="w-full px-4 py-2 text-left text-sm hover:bg-red-500/20 text-red-400 flex items-center gap-2"
                >
                  <Trash2 size={16} />
                  Eliminar
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <DifficultyBadge difficulty={route.difficulty} />
        </div>

        {/* Estadísticas */}
        <div className="grid grid-cols-3 gap-2 border-t border-white/10 pt-3">
          <div className="text-center">
            <div className="mb-1 flex items-center justify-center gap-1 text-gdh-brand-highlight">
              <TrendingUp size={14} />
            </div>
            <p className="text-sm font-bold text-white tabular-nums">{route.distanceKm.toFixed(2)}</p>
            <p className="text-xs text-slate-400">km</p>
          </div>
          <div className="border-l border-white/10 text-center">
            <div className="mb-1 flex items-center justify-center gap-1 text-gdh-brand">
              <Mountain size={14} />
            </div>
            <p className="text-sm font-bold text-white tabular-nums">
              {route.elevationGainM ? `+${route.elevationGainM.toFixed(0)}` : '-'}
            </p>
            <p className="text-xs text-slate-400">m ↑</p>
          </div>
          <div className="border-l border-white/10 text-center">
            <div className="mb-1 flex items-center justify-center gap-1 text-[#8eb0c8]">
              <Clock size={14} />
            </div>
            <p className="text-sm font-bold text-white">-</p>
            <p className="text-xs text-slate-400">record</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void onMapPreview(route)}
          disabled={mapPreviewLoading}
          aria-expanded={mapPreviewOpen}
          className={`flex w-full items-center justify-center gap-2 rounded-lg py-2 text-center text-sm font-medium transition-colors ${
            mapPreviewOpen
              ? 'border border-gdh-brand-highlight/40 bg-gdh-brand-highlight/15 text-gdh-brand-highlight'
              : 'bg-white/5 text-slate-100 hover:bg-white/10'
          } ${mapPreviewLoading ? 'pointer-events-none opacity-60' : ''}`}
        >
          <Map size={16} />
          {mapPreviewLoading
            ? 'Abriendo mapa…'
            : mapPreviewOpen
              ? 'Vista previa activa'
              : thumbnailTrackPoints(route).length >= 2
                ? 'Vista previa en mapa'
                : 'Cargar vista previa'}
        </button>

        {/* Ver ruta en mapa */}
        <Link
          href={routeViewUrl(route.id, 'routes')}
          className="gdh-immersive-cta block w-full rounded-lg py-2.5 text-center text-sm font-semibold transition hover:brightness-110"
        >
          Ver detalles
        </Link>
      </div>
    </div>
  )
}

function initialRoutesUserId(): string | null {
  return readCachedAuthUser()?.id ?? null
}

export default function RoutesPage() {
  const { openSidebar } = useDashboardSidebar()
  const [user, setUser] = useState<{ id: string } | null>(() => {
    const id = initialRoutesUserId()
    return id ? { id } : null
  })
  const [routes, setRoutes] = useState<Route[]>(() => {
    const id = initialRoutesUserId()
    return id && routesListCache?.userId === id ? routesListCache.routes : []
  })
  const [isLoading, setIsLoading] = useState(() => {
    const id = initialRoutesUserId()
    return !(id && routesListCache?.userId === id)
  })
  const [error, setError] = useState<string | null>(null)
  const [mapPreviewRoute, setMapPreviewRoute] = useState<Route | null>(null)
  const [mapPreviewPortalReady, setMapPreviewPortalReady] = useState(false)
  const [mapPreviewLoadingRouteId, setMapPreviewLoadingRouteId] = useState<string | null>(null)
  const [unifyGroup, setUnifyGroup] = useState<Route[] | null>(null)
  const duplicateGroups = useMemo(() => groupRoutesByName(routes), [routes])

  useDashboardPageContentReady(!isLoading && !!user)

  const repository = useMemo(() => new SupabaseRouteRepository(), [])
  const supabase = useMemo(() => createClient(), [])

  const handleMapPreviewToggle = async (r: Route) => {
    if (mapPreviewRoute?.id === r.id) {
      setMapPreviewRoute(null)
      return
    }
    setMapPreviewLoadingRouteId(r.id)
    try {
      const full = await repository.getRouteById(r.id)
      if (full && full.trackPoints.length >= 2) {
        setMapPreviewRoute(full)
      }
    } finally {
      setMapPreviewLoadingRouteId(null)
    }
  }

  useEffect(() => {
    setMapPreviewPortalReady(true)
  }, [])

  useEffect(() => {
    if (!mapPreviewRoute) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMapPreviewRoute(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [mapPreviewRoute])

  // Cargar usuario (sesión local primero → menos espera que getUser solo)
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const supaUser = await getAuthUserOrNull()
      if (cancelled) return
      if (supaUser) setUser({ id: supaUser.id })
      else setIsLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // Cargar rutas. Si ya las vimos en esta sesión, se pintan al instante y se refrescan detrás.
  useEffect(() => {
    if (!user) return
    let cancelled = false
    const hadCache = routesListCache?.userId === user.id
    if (hadCache && routesListCache) {
      setRoutes(routesListCache.routes)
      setIsLoading(false)
    }

    const loadRoutes = async () => {
      if (!hadCache) setIsLoading(true)
      const timeout = new Promise<never>((_, reject) => {
        window.setTimeout(() => reject(new Error('Tiempo de espera al cargar rutas')), ROUTES_FETCH_TIMEOUT_MS)
      })
      try {
        const { data, error } = await Promise.race([
          supabase
            .from('routes')
            .select(
              'id, name, description, difficulty, track_type, distance_km, elevation_gain_m, elevation_loss_m, start_lat, start_lng, end_lat, end_lng, created_by, created_at, updated_at, is_public, status, preview_media_url, icon_symbol_key'
            )
            .eq('created_by', user.id)
            .order('created_at', { ascending: false }),
          timeout,
        ])
        if (cancelled) return
        if (error) throw error
        const lightRoutes: Route[] = (data || []).map((r) => ({
          id: String(r.id),
          name: String(r.name),
          description: (r.description as string | null) ?? undefined,
          difficulty: (r.difficulty as Route['difficulty']) ?? 'Beginner',
          trackType: (r.track_type as Route['trackType']) ?? 'trail',
          distanceKm: Number(r.distance_km) || 0,
          elevationGainM: r.elevation_gain_m != null ? Number(r.elevation_gain_m) : undefined,
          elevationLossM: r.elevation_loss_m != null ? Number(r.elevation_loss_m) : undefined,
          startCoord: [Number(r.start_lat), Number(r.start_lng)],
          endCoord: [Number(r.end_lat), Number(r.end_lng)],
          trackPoints: [],
          createdBy: String(r.created_by),
          createdAt: new Date(String(r.created_at)),
          updatedAt: new Date(String(r.updated_at)),
          isPublic: Boolean(r.is_public),
          status: (r.status as Route['status']) ?? 'active',
          previewMediaUrl: (r.preview_media_url as string | null) ?? null,
          iconSymbolKey:
            r.icon_symbol_key != null && String(r.icon_symbol_key).trim() !== ''
              ? String(r.icon_symbol_key)
              : null,
        }))
        let mergedRoutes = lightRoutes
        try {
          const previewMap = await fetchSampledPreviewPointsByRouteIds(supabase, lightRoutes.map((x) => x.id))
          if (cancelled) return
          mergedRoutes = lightRoutes.map((route) => ({
            ...route,
            trackPoints: previewMap.get(route.id) ?? [],
          }))
        } catch (prevErr) {
          console.error('Vista previa listado (muestreada):', prevErr)
        }
        rememberRoutes(user.id, mergedRoutes)
        setRoutes(mergedRoutes)
        setError(null)
      } catch (err) {
        if (cancelled || hadCache) return
        setError(err instanceof Error ? err.message : 'Error cargando rutas')
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    void loadRoutes()
    return () => {
      cancelled = true
    }
  }, [user, supabase])

  // Eliminar ruta
  const handleDelete = async (routeId: string) => {
    if (!confirm('¿Estás seguro de eliminar esta ruta?')) return

    try {
      await repository.deleteRoute(routeId)
      setRoutes((prev) => {
        const next = prev.filter((r) => r.id !== routeId)
        if (user) rememberRoutes(user.id, next)
        return next
      })
      setMapPreviewRoute((prev) => (prev?.id === routeId ? null : prev))
    } catch (err) {
      alert('Error eliminando la ruta')
    }
  }

  // Cambiar visibilidad
  const handleToggleVisibility = async (routeId: string, isPublic: boolean) => {
    try {
      await repository.updateRoute(routeId, { isPublic })
      setRoutes((prev) => {
        const next = prev.map((r) => (r.id === routeId ? { ...r, isPublic } : r))
        if (user) rememberRoutes(user.id, next)
        return next
      })
    } catch (err) {
      alert('Error actualizando la ruta')
    }
  }

  return (
    <DashboardPageShell
      className="gdh-immersive-page text-slate-100"
      contentMaxWidth="7xl"
      header={
        <DashboardAppTopBar
        leading={
          <AnimeIconButton
            label="Menú"
            onClick={() => openSidebar()}
            className={cn(DASHBOARD_APP_TOP_BAR_ICON_BUTTON_CLASS)}
          >
            <Menu size={22} aria-hidden />
          </AnimeIconButton>
        }
        center={
          <DashboardAppTopBarHeading
            title="Mis Rutas"
            subtitle={`${routes.length} ${routes.length === 1 ? 'ruta' : 'rutas'} creadas`}
          />
        }
        trailing={
          <DashboardAppTopBarTrailingCluster className="gap-1.5">
            <Link
              href="/dashboard/routes/create"
              className="gdh-immersive-cta inline-flex max-w-[10.5rem] items-center gap-1.5 truncate rounded-xl px-3 py-2 text-sm font-semibold transition hover:brightness-110 sm:max-w-none sm:gap-2"
            >
              <Plus size={18} aria-hidden className="shrink-0" />
              <span className="truncate">Crear Ruta</span>
            </Link>
          </DashboardAppTopBarTrailingCluster>
        }
        />
      }
    >
      {!user || isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <RouteCardSkeleton key={i} />
          ))}
        </div>
      ) : (
      <main>
        {error ? (
          <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-center">
            <p className="text-red-400">{error}</p>
          </div>
        ) : routes.length === 0 ? (
          <EmptyState
            icon={<MapPin size={24} />}
            title="No tienes rutas creadas"
            description="Crea tu primera ruta dibujándola en el mapa o grabándola en tiempo real"
            action={
              <Link
                href="/dashboard/routes/create"
                className="px-6 py-3 rounded-xl border border-gdh-brand/30 bg-gdh-brand/20 text-white hover:bg-gdh-brand/30 transition-colors flex items-center gap-2 font-semibold"
              >
                <Plus size={20} />
                Crear Ruta
              </Link>
            }
          />
        ) : (
          <>
            {duplicateGroups.length > 0 ? (
              <div className="mb-4 space-y-2">
                {duplicateGroups.map((group) => (
                  <div
                    key={group.map((route) => route.id).join('-')}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gdh-brand-highlight/30 bg-gdh-brand/10 px-4 py-3"
                  >
                    <p className="text-sm text-slate-100">
                      <span className="font-semibold">{group[0]?.name}</span> está repetida {group.length} veces.
                      Puedes compararlas y dejar solo una.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setMapPreviewRoute(null)
                        setUnifyGroup(group)
                      }}
                      className="rounded-lg bg-[#1E6296] px-3 py-2 text-sm font-semibold text-white"
                    >
                      Unificar
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {routes.map((route) => (
                <RouteCard
                  key={route.id}
                  route={route}
                  onDelete={handleDelete}
                  onToggleVisibility={handleToggleVisibility}
                  onMapPreview={handleMapPreviewToggle}
                  mapPreviewOpen={mapPreviewRoute?.id === route.id}
                  mapPreviewLoading={mapPreviewLoadingRouteId === route.id}
                />
              ))}
            </div>
            {mapPreviewPortalReady &&
              mapPreviewRoute &&
              mapPreviewRoute.trackPoints.length >= 2 &&
              createPortal(
                <div
                  className="fixed inset-0 z-[2147483645] flex items-start justify-center bg-black/70 p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:p-6"
                  role="presentation"
                  onClick={() => setMapPreviewRoute(null)}
                >
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="route-map-preview-title"
                    className="relative w-full max-w-2xl max-h-[min(85dvh,720px)] overflow-y-auto rounded-2xl border border-slate-600/80 bg-gdh-card p-4 shadow-2xl"
                    style={{ zIndex: 2147483646 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div className="min-w-0">
                        <h2
                          id="route-map-preview-title"
                          className="text-lg font-semibold text-white truncate"
                        >
                          Vista previa: {mapPreviewRoute.name}
                        </h2>
                        <p className="text-sm text-slate-400">Trazado sobre mapa</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMapPreviewRoute(null)}
                        className="shrink-0 p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                        aria-label="Cerrar vista previa"
                      >
                        <X size={18} />
                      </button>
                    </div>
                    <SelectedRoutePreviewMap route={mapPreviewRoute} />
                  </div>
                </div>,
                document.body
              )}
          </>
        )}
        {unifyGroup ? (
          <UnifyDuplicateRoutesModal
            routes={unifyGroup}
            onClose={() => setUnifyGroup(null)}
            onUnified={(keepId, dropIds) => {
              const kept = unifyGroup.find((route) => route.id === keepId)
              setRoutes((prev) => {
                const next = prev.filter((route) => !dropIds.includes(route.id))
                if (user) rememberRoutes(user.id, next)
                return next
              })
              setUnifyGroup(null)
              toast.success(
                'Ruta unificada',
                kept
                  ? `Quedó una sola «${kept.name}». Las bajadas de las copias pasaron a esa.`
                  : 'Quedó una sola ruta con ese nombre.'
              )
            }}
          />
        ) : null}
      </main>
      )}
    </DashboardPageShell>
  )
}
