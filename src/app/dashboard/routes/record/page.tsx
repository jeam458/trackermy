'use client'

import { useState, useEffect, useLayoutEffect, useRef, useId, useMemo, useCallback, Suspense } from 'react'
import { Capacitor } from '@capacitor/core'
import { animate } from 'animejs'
import dynamic from 'next/dynamic'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { User } from '@/core/domain/User'
import type { Route } from '@/core/domain/Route'
import { RouteMapEditorDynamic } from '@/components/routes/MapWrapper'
import {
  useGPSRecorder,
  formatTime,
  formatDistance,
  formatSpeed,
  type MapPoint,
} from '@/hooks/useGPSRecorder'
import { SupabaseRouteRepository } from '@/core/infrastructure/repositories/SupabaseRouteRepository'
import { ProfileRepository } from '@/core/infrastructure/repositories/ProfileRepository'
import { MAP_AVATAR_THUMB_IMG_CLASS } from '@/components/routes/mapTheme'
import {
  ensureLocationForRecording,
  getQuickPosition,
  haversineMeters,
  openAppLocationSettings,
  openSystemLocationSettings,
  type LocationPreflightResult,
} from '@/services/recordingLocationPreflight'
import {
  ensureNativeRideReadiness,
  openRideBatterySettings,
  requestRideBatteryExemption,
} from '@/services/nativeRideReadiness'
import { toast } from '@/lib/toast'
import { getAuthUserOrNull } from '@/lib/authSession'
import { dashboardBackHref } from '@/lib/dashboard/dashboardBack'
import { logRouteTrackDiagnostics } from '@/lib/routeTrackDiagnostics'
import { PageLoadingShimmer } from '@/components/ui/PageLoadingShimmer'
import { routeViewUrl } from '@/lib/routeViewNavigation'
import { tryPersistRouteIconFromLocalAi } from '@/lib/refineRouteIconWithLocalAi'
import { snapGpsToPolylineIfClose } from '@/lib/gpsPositionSnap'
import { GpsWeakSignalHint } from '@/components/gps/GpsWeakSignalHint'
import {
  ROUTE_ATTEMPT_ARM_MAX_DISTANCE_M,
  ROUTE_ATTEMPT_MAX_OFF_ROUTE_M,
  ROUTE_ATTEMPT_START_END_RADIUS_M,
} from '@/lib/routeAttemptConstants'
import { isCloseEnoughToArmStart } from '@/lib/startArmProximity'
import { resolveNearbyRouteForArm } from '@/lib/resolveNearbyRouteForArm'
import {
  burstSmoothDistanceM,
  createDistanceSmoother,
} from '@/lib/distanceToStartSmooth'
import { liveRideJournal, peekLiveRide } from '@/lib/liveRide/liveRideJournal'
import { routeNameTaken } from '@/lib/routeNameAvailability'
import {
  confirmSealedFreeRide,
  savePrivateFreeRide,
} from '@/lib/saveRecordedFreeRide'
import { suggestFreeRideNameFromSource } from '@/lib/recordedRouteOutcome'
import { savePublishedRouteAttempt } from '@/lib/savePublishedRouteAttempt'
import { processGoProClipsAfterAttempt } from '@/services/gopro/processGoProClipsAfterAttempt'
import { resolveGpsT0EpochMs } from '@/services/gopro/computeVideoGpsOffsetMs'
import { OpenGoPro } from '@/plugins/openGoPro'
import { readPreferredGoProDevice } from '@/services/gopro/goproPreferredDevice'
import { useSquadSession } from '@/hooks/useSquadSession'
import { useGpsInactivityPause } from '@/hooks/useGpsInactivityPause'
import { useSquadLivePositions } from '@/hooks/useSquadLivePositions'
import { useGoProSession } from '@/hooks/useGoProSession'
import type { RouteAttemptGatesConfig } from '@/hooks/useGPSRecorder'
import type { RouteTrackType } from '@/core/domain/Route'
import type { GPSPoint } from '@/services/RoutePerformanceService'
import { RecordRouteSelectionPanel } from './components/RecordRouteSelectionPanel'
import { RecordingControlsBar } from './components/RecordingControlsBar'
import { RecordExistingRouteStatus } from './components/RecordExistingRouteStatus'
import { RecordSaveModal } from './components/RecordSaveModal'
import { CountdownOverlay } from './components/CountdownOverlay'
import { EntryChoiceModal } from './components/EntryChoiceModal'
import { SquadLobbyModal } from './components/SquadLobbyModal'
import { SquadPauseIndicator } from './components/SquadPauseIndicator'
import { GoProPickerModal } from './components/GoProPickerModal'
import { GoProStatusChip } from './components/GoProStatusChip'
import { BackgroundRideHint } from '@/components/recording/BackgroundRideHint'
import { RecordingStatsPanel } from './components/RecordingStatsPanel'
import { RouteSetupPanel } from './components/RouteSetupPanel'
import { CreateRouteModal } from './components/CreateRouteModal'
import { DASHBOARD_BOTTOM_NAV_Z_INDEX } from '@/app/dashboard/components/DashboardBottomNav'
import {
  DashboardAppTopBar,
  DashboardAppTopBarHeading,
  DASHBOARD_APP_TOP_BAR_ICON_BUTTON_CLASS,
  DashboardAppTopBarTrailingCluster,
} from '@/app/dashboard/components/DashboardAppTopBar'
import { DashboardPageShell } from '@/app/dashboard/components/DashboardPageShell'
import { MobileScreen } from '@/components/ui/mobile-primitives'
import {
  clearRecordDeepLinkCache,
  RECORD_DEEP_LINK_CACHE_KEY,
  RECORD_SCREEN_ENTRY_QUERY,
} from '@/lib/recordScreenEntry'
import { cn } from '@/lib/utils'
import { downloadTileRegion, listOfflineTileRegions } from '@/lib/tileOfflineCache'
import {
  PlusCircle,
  X,
  Navigation,
  Crosshair,
  Users,
} from 'lucide-react'

const SelectedRoutePreviewMap = dynamic(
  () =>
    import('@/components/routes/SelectedRoutePreviewMap').then((m) => ({
      default: m.SelectedRoutePreviewMap,
    })),
  {
    ssr: false,
    loading: () => (
      <div className="h-32 rounded-xl border border-white/10 bg-gdh-card flex items-center justify-center text-sm text-slate-500">
        Cargando vista previa del mapa…
      </div>
    ),
  }
)

/** Distancia máxima nominal al partidor; el armado real usa precisión GPS (`isCloseEnoughToArmStart`). */
const COUNTDOWN_STROKE_LEN = 264

/** Longitud del trazado en km si la BD viene en 0 o vacía */
function routePathKmFromTrack(r: Route): number {
  const pts = r.trackPoints
  if (pts.length < 2) return 0
  let m = 0
  for (let i = 1; i < pts.length; i++) {
    m += haversineMeters(
      pts[i - 1].latitude,
      pts[i - 1].longitude,
      pts[i].latitude,
      pts[i].longitude
    )
  }
  return m / 1000
}

function routeDisplayKm(r: Route): number {
  const fromTrack = routePathKmFromTrack(r)
  if (r.distanceKm > 0) return r.distanceKm
  return fromTrack
}

/** Longitud del trazado GPS en km (misma lógica que la UI de grabación). */
function pathLengthKmFromPoints(points: MapPoint[]): number {
  if (points.length < 2) return 0
  let totalM = 0
  const R = 6371000
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    const dLat = ((b.latitude - a.latitude) * Math.PI) / 180
    const dLng = ((b.longitude - a.longitude) * Math.PI) / 180
    const h =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((a.latitude * Math.PI) / 180) *
        Math.cos((b.latitude * Math.PI) / 180) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2)
    const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
    totalM += R * c
  }
  return totalM / 1000
}

function suggestFreeRouteName(now = new Date()): string {
  const dd = String(now.getDate()).padStart(2, '0')
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const hh = String(now.getHours()).padStart(2, '0')
  const mi = String(now.getMinutes()).padStart(2, '0')
  return `Ruta libre ${dd}/${mm} ${hh}:${mi}`
}

function exportedToGpsPoints(exported: MapPoint[]): GPSPoint[] {
  const out: GPSPoint[] = new Array(exported.length)
  let lastMs = Date.now()
  let prevLat = 0
  let prevLng = 0
  let prevMs = lastMs
  for (let i = 0; i < exported.length; i++) {
    const p = exported[i]!
    const timestamp = p.timestamp ?? new Date(lastMs + (i === 0 ? 0 : 1000))
    const ms = timestamp.getTime()
    lastMs = ms
    let speed: number | null = null
    if (i > 0) {
      const dt = (ms - prevMs) / 1000
      if (dt > 0) {
        speed = haversineMeters(prevLat, prevLng, p.latitude, p.longitude) / dt
      }
    }
    out[i] = {
      latitude: p.latitude,
      longitude: p.longitude,
      altitude: p.altitude ?? null,
      speed,
      timestamp,
      accuracy: p.accuracy,
    }
    prevLat = p.latitude
    prevLng = p.longitude
    prevMs = ms
  }
  return out
}

/**
 * El GPS puede estar activo pero aún sin fix. Eso NO debe abrir ajustes ni
 * bloquear la bajada: solo los permisos denegados o el GPS apagado lo hacen.
 */
function notifyLocationPreflight(loc: LocationPreflightResult): void {
  if (loc.ok) {
    if (loc.message) toast.info('GPS', loc.message, { duration: 8500 })
    return
  }
  toast.warning('Activa tu GPS', loc.message, { duration: 8500 })
  if (loc.openLocationSettings) void openSystemLocationSettings()
  else if (loc.openSettings) void openAppLocationSettings()
}

type RecordPresetFromUrlProps = {
  routes: Route[]
  routesLoading: boolean
  pickRecordingRoute: (r: Route, source: 'list' | 'url') => Promise<boolean>
  onDeepLinkPresetApplied: () => void
  onUrlRouteIdChange: (routeId: string | null) => void
}

/**
 * Desde ficha de ruta: `/dashboard/routes/record?routeId=…` → misma selección que al elegir ruta en el buscador.
 */
function RecordPresetFromUrl({
  routes,
  routesLoading,
  pickRecordingRoute,
  onDeepLinkPresetApplied,
  onUrlRouteIdChange,
}: RecordPresetFromUrlProps) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const routeIdFromUrl = (searchParams.get('routeId') ?? '').trim() || null
  const lastHandledRef = useRef<string | null>(null)

  useEffect(() => {
    if (!routeIdFromUrl) {
      lastHandledRef.current = null
      return
    }
    if (lastHandledRef.current && lastHandledRef.current !== routeIdFromUrl) {
      lastHandledRef.current = null
    }
    onUrlRouteIdChange(routeIdFromUrl)
  }, [routeIdFromUrl, onUrlRouteIdChange])

  useEffect(() => {
    if (!routeIdFromUrl) {
      lastHandledRef.current = null
      return
    }
    if (routesLoading) return

    const run = async () => {
      if (lastHandledRef.current === routeIdFromUrl) return
      lastHandledRef.current = routeIdFromUrl

      // Siempre rehidratar con GET por id:
      // - evitamos depender de `routes` parcial (a veces llega sin trackPoints completos)
      // - dejamos el `routeId` en la URL para que el page pueda mantener el estado.
      try {
        const repo = new SupabaseRouteRepository()
        const fetched = await repo.getRouteById(routeIdFromUrl)
        if (!fetched) {
          toast.error('Error', 'No se pudo cargar la ruta para grabación.')
          return
        }
        if (process.env.NODE_ENV === 'development') {
          logRouteTrackDiagnostics('RecordPresetFromUrl/fetch-always', fetched)
        }
        const ok = await pickRecordingRoute(fetched, 'url')
        if (ok) {
          onDeepLinkPresetApplied()
        }
      } catch {
        toast.error('Error', 'No se pudo cargar la ruta para grabación.')
      }
    }

    void run()
  }, [
    routes,
    routesLoading,
    routeIdFromUrl,
    pickRecordingRoute,
    router,
    onDeepLinkPresetApplied,
    onUrlRouteIdChange,
  ])

  return null
}

export default function RecordRoutePage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const squadCodeFromUrl = (searchParams.get('squad') ?? '').trim().toUpperCase() || null
  const countdownGradientId = useId().replace(/:/g, '')
  const recordingTargetRef = useRef<'new' | { routeId: string }>('new')
  const rideSessionIdRef = useRef(`ride-${Date.now()}`)
  const recordingStartedAtRef = useRef(0)
  const squadT0HandledRef = useRef<number | null>(null)
  const handleStartRef = useRef<(options?: { forceFree?: boolean }) => Promise<void>>(
    async () => {}
  )
  const isRecordingRef = useRef(false)
  const isPausedRef = useRef(false)
  const armBusyRef = useRef(false)
  /** Suavizado distancia→partida (evita saltos 15↔40 m). */
  const distanceToStartSmoothRef = useRef(createDistanceSmoother())
  const [user, setUser] = useState<User | null>(null)
  /** 3 → 2 → 1 → inicia grabación */
  const [armCountdown, setArmCountdown] = useState<number | null>(null)
  const [showSaveModal, setShowSaveModal] = useState(false)
  const [routeName, setRouteName] = useState('')
  const [routeDescription, setRouteDescription] = useState('')
  const [createRouteModalOpen, setCreateRouteModalOpen] = useState(false)
  const [newRouteNameError, setNewRouteNameError] = useState<string | null>(null)
  const [checkingRouteName, setCheckingRouteName] = useState(false)
  const [entryChoiceModalOpen, setEntryChoiceModalOpen] = useState(false)
  const [squadLobbyOpen, setSquadLobbyOpen] = useState(false)
  const [goproPickerOpen, setGoproPickerOpen] = useState(false)
  const [newRouteDraftName, setNewRouteDraftName] = useState('')
  const [newRouteDraftDescription, setNewRouteDraftDescription] = useState('')
  const entryChoiceShownRef = useRef(false)
  const [newRouteSelectedName, setNewRouteSelectedName] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [stopGateError, setStopGateError] = useState<string | null>(null)
  const [goproProgress, setGoproProgress] = useState<{
    phase: string
    current: number
    total: number
    /** bytes = progreso nativo por archivo; files = clips procesados. */
    unit?: 'bytes' | 'files'
  } | null>(null)
  const [trackType, setTrackType] = useState<RouteTrackType>('trail')
  const [useOsmRoadSnap, setUseOsmRoadSnap] = useState(false)
  const [useOsmTrailSnap, setUseOsmTrailSnap] = useState(false)
  const [routes, setRoutes] = useState<Route[]>([])
  const [routesLoading, setRoutesLoading] = useState(true)
  const routesRef = useRef<Route[]>([])
  routesRef.current = routes
  const routesLoadingRef = useRef(routesLoading)
  routesLoadingRef.current = routesLoading
  /** null = nueva ruta libre */
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null)
  /** Snapshot estable de la ruta elegida para grabar (evita perder preview si se refresca el listado). */
  const [selectedRouteSnapshot, setSelectedRouteSnapshot] = useState<Route | null>(null)
  /** Llegada desde ficha con `?routeId=` → UI compacta sin buscador. */
  const [recordingEntryFromDetail, setRecordingEntryFromDetail] = useState(false)
  /** Mientras la URL lleva `?routeId=` (preset en curso o lista aún cargando). */
  const [urlRecordRouteId, setUrlRecordRouteId] = useState<string | null>(null)

  /** Sync inmediato con ?routeId= antes del modal de entrada (evita condición de carrera con RecordPresetFromUrl). */
  useLayoutEffect(() => {
    if (typeof window === 'undefined') return
    if (!pathname?.includes('/dashboard/routes/record')) return
    const id = (new URLSearchParams(window.location.search).get('routeId') ?? '').trim()
    if (!id) return
    setUrlRecordRouteId(id)
    setRecordingEntryFromDetail(true)
    setEntryChoiceModalOpen(false)
    entryChoiceShownRef.current = true
    try {
      window.sessionStorage.setItem(
        RECORD_DEEP_LINK_CACHE_KEY,
        JSON.stringify({ id, ts: Date.now() })
      )
    } catch {
      /* noop */
    }
  }, [pathname])

  useEffect(() => {
    if (!urlRecordRouteId) return
    setEntryChoiceModalOpen(false)
    entryChoiceShownRef.current = true
  }, [urlRecordRouteId])

  const [recordingPickQuery, setRecordingPickQuery] = useState('')
  const [recordingSearchHits, setRecordingSearchHits] = useState<Route[]>([])
  const [recordingSearchBusy, setRecordingSearchBusy] = useState(false)
  const [recordingPickFocused, setRecordingPickFocused] = useState(false)
  /** Tras pulsar «Centrar mapa en mi GPS»: mostrar marcador con foto del rider (no en la carga inicial silenciosa). */
  const [mapShowsRiderAvatar, setMapShowsRiderAvatar] = useState(false)
  /** Panel de búsqueda / OSM: mapa a pantalla casi completa. */
  const [routeSetupOpen, setRouteSetupOpen] = useState(false)
  /** Modo compacto: solo buscador + selector de ruta existente. */
  const [routeSetupExistingOnly, setRouteSetupExistingOnly] = useState(false)
  const [distanceToStartM, setDistanceToStartM] = useState<number | null>(null)
  const [checkingPosition, setCheckingPosition] = useState(false)
  const [startingArm, setStartingArm] = useState(false)
  /** Copia al detener grabación para el modal (evita leer solo ref en JSX). */
  const [saveContext, setSaveContext] = useState<
    'new' | { routeId: string } | { kind: 'free_ride'; sourceRouteId?: string }
  >('new')
  /** Primer GPS para centrar mapa antes de grabar */
  const [mapBootstrapPos, setMapBootstrapPos] = useState<[number, number] | null>(null)
  const [mapBootstrapAccuracy, setMapBootstrapAccuracy] = useState<number | null>(null)
  const [mapFlyBump, setMapFlyBump] = useState(0)
  /** Icono pequeño para mapa al grabar (map_avatar_url del perfil). */
  const [mapAvatarUrl, setMapAvatarUrl] = useState<string | null>(null)
  const [bikeMapIconUrl, setBikeMapIconUrl] = useState<string | null>(null)
  const [bikeColorHex, setBikeColorHex] = useState<string | null>(null)
  /** Polilínea de OSM descargada (prioridad para map-matching bajo "Nueva ruta") */
  const [osmMapPath, setOsmMapPath] = useState<Array<{ latitude: number; longitude: number }> | null>(
    null
  )
  const [osmMapLoading, setOsmMapLoading] = useState(false)
  const [osmMapError, setOsmMapError] = useState<string | null>(null)
  const [tileDownloadBusy, setTileDownloadBusy] = useState(false)
  const [tileDownloadProgress, setTileDownloadProgress] = useState<{ done: number; total: number } | null>(null)
  const [offlineTileRegionsCount, setOfflineTileRegionsCount] = useState(0)

  const selectedRouteForPreview = useMemo(() => {
    if (!selectedRouteId) return null
    const fromList = routes.find((x) => x.id === selectedRouteId) ?? null
    const snap =
      selectedRouteSnapshot && selectedRouteSnapshot.id === selectedRouteId
        ? selectedRouteSnapshot
        : null
    if (!fromList && !snap) return null
    if (!fromList) return snap
    if (!snap) return fromList
    const lc = fromList.trackPoints?.length ?? 0
    const sc = snap.trackPoints?.length ?? 0
    const listOk = lc >= 2
    const snapOk = sc >= 2
    if (snapOk && !listOk) return snap
    if (listOk && !snapOk) return fromList
    if (listOk && snapOk) return sc >= lc ? snap : fromList
    return sc >= lc ? snap : fromList
  }, [selectedRouteId, routes, selectedRouteSnapshot])

  const mapMatchPath = useMemo(() => {
    if (selectedRouteForPreview && selectedRouteForPreview.trackPoints.length >= 2) {
      return selectedRouteForPreview.trackPoints.map((p) => ({
        latitude: p.latitude,
        longitude: p.longitude,
      }))
    }
    if (osmMapPath && osmMapPath.length >= 2) {
      return osmMapPath
    }
    return null
  }, [selectedRouteForPreview, osmMapPath])

  const routeAttemptGates = useMemo((): RouteAttemptGatesConfig | null => {
    const r = selectedRouteForPreview
    if (!r || r.trackPoints.length < 2) return null
    const sorted = [...r.trackPoints].sort((a, b) => a.orderIndex - b.orderIndex)
    return {
      startLat: r.startCoord[0],
      startLng: r.startCoord[1],
      endLat: r.endCoord[0],
      endLng: r.endCoord[1],
      startEndRadiusM: ROUTE_ATTEMPT_START_END_RADIUS_M,
      maxOffRouteM: ROUTE_ATTEMPT_MAX_OFF_ROUTE_M,
      referencePath: sorted.map((p) => ({ latitude: p.latitude, longitude: p.longitude })),
    }
  }, [selectedRouteForPreview])

  const onRecordingStoppedRef = useRef<
    (pts: MapPoint[], meta?: { gateTiming: import('@/lib/routeAttemptGateTiming').RouteAttemptGateTiming | null }) => void
  >(() => {})
  const savedAttemptIdRef = useRef<string | null>(null)
  const finalizeInFlightRef = useRef(false)

  // Hook de grabación GPS
  const {
    isRecording,
    isPaused,
    points,
    elapsedTime,
    currentAccuracy,
    currentSpeed,
    maxSessionSpeedMps,
    error: gpsError,
    awaitingStartGate,
    routeAttemptOffRoute,
    distanceMetersToStart,
    distanceMetersToEnd,
    routeAttemptGateTiming,
    startGateCrossed,
    finishCrossed,
    getTrackerState,
    restoreTrackerState,
    recordingPauseIntervals,
    lastStopReason,
    recordedDistanceM,
    checkpointStatus,
    startRecording,
    stopRecording,
    pauseRecording,
    resumeRecording,
    clearRecording,
    exportPoints,
    adoptLiveRide,
    abandonLiveResume,
  } = useGPSRecorder({
    recordingInterval: 1000,
    minAccuracy: 22,
    minDistance: 2,
    maxSpeedMps: 40,
    minBearingChangeForAcceptDeg: 6,
    stallResampleAfterMs: 5000,
    mapMatchPath: mapMatchPath && mapMatchPath.length >= 2 ? mapMatchPath : null,
    routeAttemptGates: routeAttemptGates,
    liveKalmanEnabled: true,
    hardRejectAccuracyM: 20,
    liveReferenceSnapMaxM: 45,
    liveReferenceHmmEnabled: true,
    liveReferenceHmmWindow: 12,
    kalmanAccuracyWeighted: true,
    onRecordingStopped: (pts, meta) => onRecordingStoppedRef.current(pts, meta),
    onOffRouteAbort: () => {
      toast.warning(
        'Fuera de ruta',
        'Te alejaste de la ruta trazada. La bajada se cancelará automáticamente.',
        { duration: 9000 }
      )
    },
    onCheckpointCrossed: ({ label, tipEs }) => {
      toast.success(
        label,
        tipEs ?? 'Control del trazado marcado. Sigue la línea.',
        { duration: 5500 }
      )
    },
  })

  isRecordingRef.current = isRecording
  const squadAutoPausedRef = useRef(false)
  const inactivityAutoPausedRef = useRef(false)

  isPausedRef.current = isPaused
  armBusyRef.current = armCountdown !== null || startingArm

  /** Toasts: GPS de la app on/off (sin diálogos; solo aviso). */
  const wasGpsRecordingRef = useRef(false)
  useEffect(() => {
    if (isRecording && !wasGpsRecordingRef.current) {
      toast.info('GPS', 'Seguimiento activado', { duration: 2800 })
    } else if (!isRecording && wasGpsRecordingRef.current) {
      toast.info('GPS', 'Seguimiento desactivado', { duration: 2800 })
    }
    wasGpsRecordingRef.current = isRecording
  }, [isRecording])

  const squadRouteName =
    routes.find((route) => route.id === selectedRouteId)?.name ??
    (selectedRouteSnapshot?.id === selectedRouteId ? selectedRouteSnapshot.name : null)

  const squadSession = useSquadSession({
    routeId: selectedRouteId,
    routeName: squadRouteName,
    userId: user?.id ?? null,
    hostName: user?.fullName ?? null,
  })

  // Pedir ubicación al entrar a Grabar para que, al iniciar desde la GoPro, no espere permisos.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    void ensureLocationForRecording().catch(() => {})
  }, [])

  const goPro = useGoProSession(
    {
      gpsRecording: isRecording,
      gpsPaused: isPaused,
      startGateCrossed,
      hasPublishedGates: Boolean(routeAttemptGates),
      finishCrossed,
    },
    {
      onRemotePause: () => {
        if (isRecordingRef.current && !isPausedRef.current) pauseRecording()
      },
      onRemoteResume: () => {
        if (isRecordingRef.current && isPausedRef.current) resumeRecording()
      },
      onRemoteStartRecording: () => {
        if (isRecordingRef.current || armBusyRef.current) return
        // REC físico en la cámara = inicio explícito de ruta libre, sin auto-detectar circuitos.
        toast.info('GoPro REC', 'Arrancando ruta libre con cronómetro…', { duration: 3500 })
        void handleStartRef.current({ forceFree: true })
      },
      onRemoteStopRecording: () => {
        const attemptId = savedAttemptIdRef.current
        if (attemptId && goProConnectedRef.current) {
          toast.info('GoPro detenida', 'Descargando el vídeo de la bajada…', { duration: 6000 })
          void runGoProAfterSaveRef.current(attemptId)
        }
      },
    },
  )
  const importGoProClipsRef = useRef(goPro.importClips)
  importGoProClipsRef.current = goPro.importClips
  const goProOffsetRef = useRef(goPro.getVideoGpsOffsetMs)
  goProOffsetRef.current = goPro.getVideoGpsOffsetMs
  const goProConnectedRef = useRef(goPro.isConnected)
  goProConnectedRef.current = goPro.isConnected
  const goProClipCountRef = useRef(goPro.clipCount)
  goProClipCountRef.current = goPro.clipCount

  // --- Flujo inteligente: GoPro stop/play no interrumpe el GPS de la app ---
  // Mapeo de estados: detectamos cambios pero priorizamos que el GPS de la app
  // siempre continúe grabando cuando la ruta está activa.
  useEffect(() => {
    let lastGoProState = goPro.state
    const stateHistory = [lastGoProState]

    const monitorGoProState = () => {
      const currentState = goPro.state
      // Agregamos al historial pero NO cambiamos isRecordingRef.current
      // para que el GPS de la app siempre continúe grabando
      stateHistory.push(currentState)

      // LÓGICA CLAVE:
      // Si la GoPro cambia de estado, solo avisamos, pero NO detenemos el GPS
      // El usuario quiere que la ruta continúe siempre que isRecordingRef esté true

      // Cuando la GoPRO hace stop: solo avisamos, el GPS sigue
      if (currentState === 'idle' && lastGoProState === 'recording') {
        // goPro stopped, pero app continúa - solo avisamos
        // No toca isRecordingRef.current, GPS sigue grabando
      }

      // Cuando la GoPRO hace play: solo avisamos, GPS sigue
      if (currentState === 'recording' && lastGoProState === 'idle') {
        // goPro play, app continúa - solo avisamos
        // No tocamos isRecordingRef.current, GPS sigue grabando
      }

      lastGoProState = currentState
    }

    // Revisar cada 3 segundos el estado de la GoPro
    const intervalId = setInterval(monitorGoProState, 3000)
    return () => clearInterval(intervalId)
  }, [goPro.state, isRecordingRef, armBusyRef])

  // Reconectar cámara preferida al entrar a Grabar (si hay vínculo guardado).
  useEffect(() => {
    if (goPro.isConnected) return
    const pref = readPreferredGoProDevice()
    if (!pref) return
    void goPro.reconnectPreferred().then((ok) => {
      if (ok) {
        toast.success('GoPro lista', pref.name, { duration: 3500 })
      }
    })
    // solo al montar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const squadLivePosition = useMemo(() => {
    if (!isRecording) return null
    const last = points.length > 0 ? points[points.length - 1]! : null
    if (last) {
      return {
        latitude: last.latitude,
        longitude: last.longitude,
        speedMps: currentSpeed,
        accuracyM: currentAccuracy,
      }
    }
    if (mapBootstrapPos) {
      return {
        latitude: mapBootstrapPos[0],
        longitude: mapBootstrapPos[1],
        speedMps: currentSpeed,
        accuracyM: currentAccuracy,
      }
    }
    return null
  }, [isRecording, points, mapBootstrapPos, currentSpeed, currentAccuracy])

  const { peerMarkers: squadPeerMarkers } = useSquadLivePositions({
    sessionId: squadSession.sessionId,
    currentUserId: user?.id ?? null,
    position: squadLivePosition,
    enabled: isRecording && Boolean(squadSession.sessionId),
  })


  // Sincronización de pausa/resume grupal por proximidad.
  // Cuando el líder pausa, los miembros cercanos (≤100m) se pausan automáticamente.
  // Los resagados siguen su cronómetro y se pausan cuando alcanzan al grupo.
  useEffect(() => {
    if (!squadSession.isInSquad || squadSession.isHost) return
    if (!isRecording) return

    const status = squadSession.sessionStatus
    const hostUserId = squadSession.lobby?.session.host_user_id

    // Encontrar posición del líder.
    const leaderMarker = hostUserId
      ? squadPeerMarkers.find((m) => m.userId === hostUserId)
      : null

    // Posición actual del rider.
    const currentPos = squadLivePosition
    if (!currentPos) return

    if (status === 'paused') {
      // Si el líder está cerca (≤100m) y no estamos pausados → auto-pause.
      if (leaderMarker && !isPaused) {
        const dist = haversineMeters(
          currentPos.latitude,
          currentPos.longitude,
          leaderMarker.latitude,
          leaderMarker.longitude,
        )
        if (dist <= 100) {
          pauseRecording()
          squadAutoPausedRef.current = true
        }
      }
      // Resagado: si algún miembro pausado está cerca (≤50m) → auto-pause.
      if (!isPaused) {
        const nearPaused = squadPeerMarkers.some((m) => {
          const dist = haversineMeters(
            currentPos.latitude,
            currentPos.longitude,
            m.latitude,
            m.longitude,
          )
          return dist <= 50
        })
        if (nearPaused) {
          pauseRecording()
          squadAutoPausedRef.current = true
        }
      }
    } else if (status === 'recording') {
      // Si estábamos auto-pausados y el líder reanuda → auto-resume (si cerca).
      if (squadAutoPausedRef.current && isPaused) {
        if (leaderMarker) {
          const dist = haversineMeters(
            currentPos.latitude,
            currentPos.longitude,
            leaderMarker.latitude,
            leaderMarker.longitude,
          )
          if (dist <= 100) {
            resumeRecording()
            squadAutoPausedRef.current = false
          }
        } else {
          // Sin posición del líder, reanudar de todas formas.
          resumeRecording()
          squadAutoPausedRef.current = false
        }
      }
    }
  }, [
    squadSession.sessionStatus,
    squadSession.isInSquad,
    squadSession.isHost,
    squadPeerMarkers,
    squadLivePosition,
    isRecording,
    isPaused,
    pauseRecording,
    resumeRecording,
  ])

  const linkSquadAttemptIfNeeded = useCallback(
    async (attemptId: string | undefined) => {
      if (!attemptId) return
      await squadSession.attachAttempt(attemptId)
    },
    [squadSession]
  )

  /** Progreso real de descarga (bytes) emitido por el plugin nativo GoPro. */
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let cancelled = false
    let handle: { remove: () => Promise<void> } | undefined
    void OpenGoPro.addListener('downloadProgress', (event) => {
      if (cancelled) return
      if (!event || !Number.isFinite(event.current) || !Number.isFinite(event.total)) return
      if (event.total <= 0) return
      setGoproProgress({
        phase: 'download',
        current: Math.max(0, event.current),
        total: event.total,
        unit: 'bytes',
      })
    })
      .then((h) => {
        handle = h
        if (cancelled) void h.remove()
      })
      .catch(() => {
        /* plugin no disponible en web */
      })
    return () => {
      cancelled = true
      void handle?.remove()
    }
  }, [])

  const tryGoProPostSave = useCallback(
    async (attemptId?: string | null) => {
      if (!user) return []
      if (!goProConnectedRef.current && goProClipCountRef.current <= 0) return []
      const rideSessionId = rideSessionIdRef.current
      const gpsT0 =
        routeAttemptGateTiming?.startCrossingEpochMs ??
        recordingStartedAtRef.current ??
        Date.now()
      // Ceder un instante tras confirmar el GPS; la descarga corre aún en esta pantalla.
      await new Promise((resolve) => window.setTimeout(resolve, 400))
      const offsetMs = goProOffsetRef.current(gpsT0)
      try {
        squadSession.noteRideMedia(rideSessionId, offsetMs)
        const clips = await processGoProClipsAfterAttempt({
          importClips: (rid, aid, onProgress) => importGoProClipsRef.current(rid, aid, onProgress),
          rideSessionId,
          attemptId: attemptId ?? null,
          userId: user.id,
          videoGpsOffsetMs: offsetMs,
          onProgress: (phase, current, total) => {
            setGoproProgress({ phase, current, total, unit: 'files' })
          },
        })
        setTimeout(() => setGoproProgress(null), 2000)
        return clips
      } catch {
        setGoproProgress(null)
        return []
      }
    },
    [user, routeAttemptGateTiming, squadSession]
  )

  /** Tras guardar el recorrido: si hay GoPro, descarga el vídeo antes de salir de la pantalla. */
  const runGoProAfterSaveRef = useRef<(attemptId?: string | null) => Promise<void>>(async () => {})
  const restoreClipWindowsRef = useRef<(windows: Array<{ startedAtMs: number; endedAtMs: number | null }>, startedAt: number, endedAt: number | null) => void>(() => {})
  const runGoProAfterSave = useCallback(
    async (attemptId?: string | null) => {
      if (!goProConnectedRef.current && goProClipCountRef.current <= 0) return
      toast.info('GoPro', 'Descargando el vídeo de la bajada…', { duration: 6000 })
      try {
        const goproClips = await tryGoProPostSave(attemptId)
        if (goproClips.length === 0) {
          toast.info(
            'GoPro',
            'No se encontró vídeo nuevo de esta bajada. Revisa la cámara o la galería.',
            { duration: 7000 }
          )
          return
        }
        toast.success(
          'Vídeo GoPro',
          attemptId
            ? goproClips.length === 1
              ? 'Clip vinculado a tu bajada y copiado a la galería.'
              : `${goproClips.length} clips descargados y vinculados.`
            : goproClips.length === 1
              ? 'Clip guardado en la galería. Se vinculará al subir el recorrido.'
              : `${goproClips.length} clips en la galería. Se vincularán al subir el recorrido.`,
          { duration: 7000 }
        )
      } catch {
        toast.error(
          'GoPro',
          'No se pudo descargar el vídeo. El recorrido sí quedó guardado.',
          { duration: 8000 }
        )
      }
    },
    [tryGoProPostSave]
  )

  useEffect(() => {
    if (!user || !squadCodeFromUrl || squadSession.isInSquad) return
    setSquadLobbyOpen(true)
  }, [user, squadCodeFromUrl, squadSession.isInSquad])

  useEffect(() => {
    if (!gpsError) return
    const body = gpsError.startsWith('Error de GPS') ? gpsError : `Error de GPS: ${gpsError}`
    toast.error('Error de GPS', `${body} Revisa permisos o abre ajustes de ubicación si hace falta.`, {
      duration: 10000,
    })
  }, [gpsError])

  // Usuario: sesión local primero; perfil en segundo plano para no bloquear lista de rutas / mapa.
  useEffect(() => {
    void (async () => {
      const supaUser = await getAuthUserOrNull()
      if (!supaUser) return

      const metaAvatar = supaUser.user_metadata?.avatarUrl as string | undefined
      setUser({
        id: supaUser.id,
        email: supaUser.email || '',
        fullName:
          (supaUser.user_metadata?.fullName as string | undefined) ||
          supaUser.email?.split('@')[0] ||
          'Usuario',
        avatarUrl: metaAvatar,
      })

      void (async () => {
        let avatar: string | undefined = metaAvatar
        let mapA: string | null = null
        try {
          const profileRepo = new ProfileRepository()
          const prof = await profileRepo.getProfile(supaUser.id)
          if (prof?.avatar_url) avatar = prof.avatar_url
          mapA = prof?.map_avatar_url ?? null
          setBikeMapIconUrl(prof?.bike_map_icon_url ?? null)
          const ch = prof?.color_hex?.trim()
          setBikeColorHex(ch && /^#[0-9A-Fa-f]{6}$/.test(ch) ? ch : null)
        } catch (e) {
          console.warn('Perfil para grabación:', e)
        }
        setMapAvatarUrl(mapA)
        setUser((prev) =>
          prev && prev.id === supaUser.id
            ? {
                ...prev,
                avatarUrl: avatar ?? prev.avatarUrl,
              }
            : prev
        )
      })()
    })()
  }, [])

  useEffect(() => {
    if (!user) return
    const load = async () => {
      setRoutesLoading(true)
      try {
        const repo = new SupabaseRouteRepository()
        const [mine, pub] = await Promise.all([
          repo.getUserRoutes(user.id),
          repo.getPublicRoutes(35, 0),
        ])
        const byId = new Map<string, Route>()
        for (const r of pub) byId.set(r.id, r)
        for (const r of mine) byId.set(r.id, r)
        setRoutes(
          Array.from(byId.values()).sort((a, b) =>
            a.name.localeCompare(b.name, 'es')
          )
        )
      } catch (e) {
        console.error(e)
      } finally {
        setRoutesLoading(false)
      }
    }
    void load()
  }, [user])

  useEffect(() => {
    if (!user) return
    const q = recordingPickQuery.trim()
    if (!q) {
      setRecordingSearchHits([])
      setRecordingSearchBusy(false)
      return
    }
    setRecordingSearchBusy(true)
    const t = window.setTimeout(() => {
      const repo = new SupabaseRouteRepository()
      repo
        .searchRoutesForRecording(user.id, q, 45)
        .then(setRecordingSearchHits)
        .catch((e) => {
          console.error(e)
          setRecordingSearchHits([])
        })
        .finally(() => setRecordingSearchBusy(false))
    }, 300)
    return () => window.clearTimeout(t)
  }, [recordingPickQuery, user])

  const pickRecordingRoute = useCallback(
    async (r: Route, source: 'list' | 'url' = 'list'): Promise<boolean> => {
      if (source === 'list') {
        setRecordingEntryFromDetail(false)
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(RECORD_DEEP_LINK_CACHE_KEY)
        }
      }
      if (source === 'url') {
        // Al elegir desde la ficha, la UI debe ser la del flujo compacto (sin buscador).
        setRecordingEntryFromDetail(true)
        if (typeof window !== 'undefined') {
          const payload = JSON.stringify({ id: r.id, ts: Date.now() })
          window.sessionStorage.setItem(RECORD_DEEP_LINK_CACHE_KEY, payload)
        }
      }
      // Desde ficha (?routeId=): la ruta y el mapa deben mostrarse aunque el GPS falle al entrar;
      // el listado exige ubicación antes de elegir (comportamiento anterior).
      if (source === 'list') {
        const loc = await ensureLocationForRecording()
        notifyLocationPreflight(loc)
        if (!loc.ok) return false
      }

      setSelectedRouteId(r.id)
      setSelectedRouteSnapshot(r)
      if (process.env.NODE_ENV === 'development') {
        logRouteTrackDiagnostics(`pickRecordingRoute(${source})`, r)
      }
      setRoutes((prev) => {
        if (prev.some((x) => x.id === r.id)) return prev
        return [...prev, r].sort((a, b) => a.name.localeCompare(b.name, 'es'))
      })
      setRecordingPickQuery('')
      setRecordingSearchHits([])
      setRecordingPickFocused(false)
      setRouteSetupOpen(false)
      setNewRouteSelectedName(null)
      setOsmMapPath(null)
      setOsmMapError(null)

      if (source === 'url') {
        const loc = await ensureLocationForRecording()
        notifyLocationPreflight(loc)
      }

      try {
        const pos = await getQuickPosition()
        setMapBootstrapPos([pos.latitude, pos.longitude])
        setMapBootstrapAccuracy(pos.accuracy)
        setMapShowsRiderAvatar(true)
        setMapFlyBump((n) => n + 1)
        const d = haversineMeters(pos.latitude, pos.longitude, r.startCoord[0], r.startCoord[1])
        distanceToStartSmoothRef.current.reset()
        const smoothed = distanceToStartSmoothRef.current.push(d, pos.accuracy)
        setDistanceToStartM(smoothed)
        const arm = isCloseEnoughToArmStart(smoothed, pos.accuracy)
        if (!arm.ok) {
          toast.warning(
            'Aún lejos del partidor',
            `Estás a ~${Math.round(smoothed)} m del inicio (zona ~${Math.round(arm.armMaxM)} m${
              pos.accuracy != null ? `, GPS ±${Math.round(pos.accuracy)} m` : ''
            }). Acércate para habilitar «Iniciar ruta».`,
            { duration: 7800 }
          )
        } else {
          toast.success(
            'Ruta lista',
            `Estás a ~${Math.round(smoothed)} m del partidor${
              pos.accuracy != null ? ` (GPS ±${Math.round(pos.accuracy)} m)` : ''
            }.`
          )
        }
      } catch {
        distanceToStartSmoothRef.current.reset()
        setDistanceToStartM(null)
      }
      return true
    },
    []
  )

  const clearRecordingRouteSelection = useCallback((opts?: { force?: boolean }) => {
    const force = opts?.force === true
    if (!force) {
      const hasActiveUrlRouteId =
        !!urlRecordRouteId ||
        (typeof window !== 'undefined' &&
          !!new URL(window.location.href).searchParams.get('routeId')?.trim())
      if (hasActiveUrlRouteId) {
        return
      }
    }
    setRecordingEntryFromDetail(false)
    setSelectedRouteId(null)
    setSelectedRouteSnapshot(null)
    setNewRouteSelectedName(null)
    setRecordingPickQuery('')
    setRecordingSearchHits([])
    setRecordingPickFocused(false)
    setOsmMapPath(null)
    setOsmMapError(null)
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(RECORD_DEEP_LINK_CACHE_KEY)
    }
  }, [urlRecordRouteId])

  const handleUrlRecordRouteIdChange = useCallback((id: string | null) => {
    setUrlRecordRouteId(id)
    // Al llegar desde detalle (?routeId=...), activamos modo compacto de inmediato
    // para evitar flashes de la UI de búsqueda antes de que termine el preset.
    if (id) {
      setRecordingEntryFromDetail(true)
      if (typeof window !== 'undefined') {
        const payload = JSON.stringify({ id, ts: Date.now() })
        window.sessionStorage.setItem(RECORD_DEEP_LINK_CACHE_KEY, payload)
      }
    }
  }, [])

  useEffect(() => {
    if (!urlRecordRouteId) return
    if (selectedRouteForPreview) return
    if (!user) return

    let cancelled = false
    void (async () => {
      let r = routes.find((x) => x.id === urlRecordRouteId) ?? null
      if (!r) {
        try {
          const repo = new SupabaseRouteRepository()
          const fetched = await repo.getRouteById(urlRecordRouteId)
          if (!fetched) return
          if (process.env.NODE_ENV === 'development') {
            logRouteTrackDiagnostics('deepLinkFallback/fetch-missing', fetched)
          }
          if (fetched.trackPoints.length < 2) {
            toast.warning(
              'Trazado incompleto',
              'Esta ruta no tiene puntos suficientes para dibujarla en el mapa.'
            )
          }
          r = fetched
        } catch {
          return
        }
      }
      if (cancelled || !r) return
      setSelectedRouteId(r.id)
      setSelectedRouteSnapshot(r)
      if (process.env.NODE_ENV === 'development') {
        logRouteTrackDiagnostics('deepLinkFallback/applied', r)
      }
      setRoutes((prev) => {
        if (prev.some((x) => x.id === r.id)) return prev
        return [...prev, r].sort((a, b) => a.name.localeCompare(b.name, 'es'))
      })
      setNewRouteSelectedName(null)
      setOsmMapPath(null)
      setOsmMapError(null)
      try {
        const pos = await getQuickPosition()
        if (cancelled) return
        setMapBootstrapPos([pos.latitude, pos.longitude])
        setMapBootstrapAccuracy(pos.accuracy)
        setMapShowsRiderAvatar(true)
        setMapFlyBump((n) => n + 1)
        const d = haversineMeters(pos.latitude, pos.longitude, r.startCoord[0], r.startCoord[1])
        distanceToStartSmoothRef.current.reset()
        setDistanceToStartM(distanceToStartSmoothRef.current.push(d, pos.accuracy))
      } catch {
        if (cancelled) return
        distanceToStartSmoothRef.current.reset()
        setDistanceToStartM(null)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [urlRecordRouteId, selectedRouteForPreview, user, routes])

  /** Trazo del catálogo (intento / referencia en mapa). Sin ruta seleccionada → null (flujo “nueva ruta libre”). */
  const publishedReferencePathPoints = useMemo((): MapPoint[] | null => {
    const r = selectedRouteForPreview
    // Para sonar y marcador de salida basta con >=1 punto.
    // Para polilínea se requieren >=2 (lo maneja `RouteMapEditorDynamic` con los props).
    if (!r || r.trackPoints.length < 1) return null
    const sorted = [...r.trackPoints].sort((a, b) => a.orderIndex - b.orderIndex)
    return sorted.map((tp) => ({ latitude: tp.latitude, longitude: tp.longitude }))
  }, [selectedRouteForPreview])

  /**
   * Posición del rider en el mapa principal: con ruta elegida basta el GPS ya obtenido;
   * en trazado libre solo tras “Centrar mapa en mi GPS”.
   */
  const riderPreviewPoint = useMemo((): MapPoint | null => {
    if (isRecording || !mapBootstrapPos) return null
    const show =
      selectedRouteId != null || mapShowsRiderAvatar
    if (!show) return null

    const raw: MapPoint = {
      latitude: mapBootstrapPos[0],
      longitude: mapBootstrapPos[1],
      accuracy: mapBootstrapAccuracy ?? undefined,
    }
    if (publishedReferencePathPoints && publishedReferencePathPoints.length >= 2) {
      const snapped = snapGpsToPolylineIfClose(
        raw.latitude,
        raw.longitude,
        publishedReferencePathPoints,
        50,
        'preview'
      )
      return {
        ...raw,
        latitude: snapped.latitude,
        longitude: snapped.longitude,
      }
    }
    return raw
  }, [
    isRecording,
    mapBootstrapPos,
    mapBootstrapAccuracy,
    mapShowsRiderAvatar,
    selectedRouteId,
    publishedReferencePathPoints,
  ])

  const recordingPickList = recordingPickQuery.trim() ? recordingSearchHits : routes

  const loadOsmWaysForMapArea = useCallback(async () => {
    if (!mapBootstrapPos) {
      setOsmMapError('Primero centra el mapa en tu GPS o espera a obtener posición.')
      return
    }
    setOsmMapLoading(true)
    setOsmMapError(null)
    try {
      const pad = 0.012
      const [lat, lng] = mapBootstrapPos
      const res = await fetch('/api/osm-ways', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          minLat: lat - pad,
          minLng: lng - pad,
          maxLat: lat + pad,
          maxLng: lng + pad,
        }),
      })
      const data = (await res.json()) as {
        path?: Array<{ latitude: number; longitude: number }>
        error?: string
      }
      if (!res.ok) {
        throw new Error(data.error || 'Error al cargar')
      }
      const path = data.path ?? []
      if (path.length < 2) {
        setOsmMapPath(null)
        setOsmMapError('No se encontró una vía caminable en esta área. Prueba otro recorte o zoom.')
        return
      }
      setOsmMapPath(path)
    } catch (e) {
      setOsmMapError(e instanceof Error ? e.message : 'Error al descargar vías')
      setOsmMapPath(null)
    } finally {
      setOsmMapLoading(false)
    }
  }, [mapBootstrapPos])

  const refreshOfflineTileRegionsCount = useCallback(async () => {
    try {
      const rows = await listOfflineTileRegions()
      setOfflineTileRegionsCount(rows.length)
    } catch {
      setOfflineTileRegionsCount(0)
    }
  }, [])

  const downloadOfflineTilesForCurrentArea = useCallback(async () => {
    if (!mapBootstrapPos && !selectedRouteForPreview) {
      toast.warning('Sin referencia de área', 'Primero centra el mapa con GPS o selecciona una ruta.')
      return
    }
    setTileDownloadBusy(true)
    setTileDownloadProgress({ done: 0, total: 1 })
    try {
      let minLat: number
      let minLng: number
      let maxLat: number
      let maxLng: number
      let label: string

      if (selectedRouteForPreview && selectedRouteForPreview.trackPoints.length >= 2) {
        const pts = selectedRouteForPreview.trackPoints
        minLat = Math.min(...pts.map((p) => p.latitude))
        minLng = Math.min(...pts.map((p) => p.longitude))
        maxLat = Math.max(...pts.map((p) => p.latitude))
        maxLng = Math.max(...pts.map((p) => p.longitude))
        const pad = 0.008
        minLat -= pad
        minLng -= pad
        maxLat += pad
        maxLng += pad
        label = `Ruta: ${selectedRouteForPreview.name}`
      } else {
        const [lat, lng] = mapBootstrapPos!
        const pad = 0.015
        minLat = lat - pad
        minLng = lng - pad
        maxLat = lat + pad
        maxLng = lng + pad
        label = 'Zona local'
      }

      const region = await downloadTileRegion({
        name: label,
        minZoom: 13,
        maxZoom: 18,
        minLat,
        minLng,
        maxLat,
        maxLng,
        onProgress: (done, total) => setTileDownloadProgress({ done, total }),
      })
      await refreshOfflineTileRegionsCount()
      toast.success(
        'Zona offline',
        `${region.tileCount} tiles + vías OSM en cache (si Overpass respondió) para snap sin red.`
      )
    } catch (e) {
      toast.error('No se pudo descargar tiles', e instanceof Error ? e.message : 'Intenta nuevamente.')
    } finally {
      setTileDownloadBusy(false)
    }
  }, [mapBootstrapPos, selectedRouteForPreview, refreshOfflineTileRegionsCount])

  const refreshMapBootstrapLocation = useCallback(async (): Promise<boolean> => {
    try {
      const pos = await getQuickPosition()
      setMapBootstrapPos([pos.latitude, pos.longitude])
      setMapBootstrapAccuracy(pos.accuracy)
      setMapShowsRiderAvatar(true)
      setMapFlyBump((n) => n + 1)
      return true
    } catch {
      toast.warning(
        'Sin ubicación',
        'No se pudo obtener tu ubicación. Concede permiso a la app o abre ajustes de ubicación; también puedes usar «Centrar mapa en mi GPS».',
        { duration: 8500 }
      )
      return false
    }
  }, [])

  /** Tramo libre: limpia selección, muestra icono rider y avisa cómo iniciar grabación. */
  const handleNuevaRutaLibre = useCallback(async () => {
    const loc = await ensureLocationForRecording()
    notifyLocationPreflight(loc)
    if (!loc.ok) return

    clearRecordingRouteSelection({ force: true })
    setRouteSetupOpen(false)

    let tienePosicionParaRider = false
    if (mapBootstrapPos) {
      setMapShowsRiderAvatar(true)
      setMapFlyBump((n) => n + 1)
      tienePosicionParaRider = true
    } else {
      tienePosicionParaRider = await refreshMapBootstrapLocation()
    }

    if (tienePosicionParaRider) {
      toast.info(
        'Nueva ruta libre',
        'Tu posición se muestra en el mapa con tu icono de rider. Cuando estés listo, pulsa «Iniciar ruta».',
        { duration: 7000 }
      )
    } else {
      toast.warning(
        'Ubicación necesaria',
        'Concede permiso de ubicación o pulsa «Centrar mapa en mi GPS». Después podrás pulsar «Iniciar ruta».',
        { duration: 8500 }
      )
    }
  }, [clearRecordingRouteSelection, mapBootstrapPos, refreshMapBootstrapLocation])

  const handleCreateNewRouteDraft = useCallback(async () => {
    const name = newRouteDraftName.trim()
    if (!name) {
      toast.warning('Falta nombre', 'Ingresa el nombre para tu nueva ruta.')
      return
    }
    setCheckingRouteName(true)
    try {
      if (await routeNameTaken(name)) {
        setNewRouteNameError('Ese nombre ya existe. Elige otro.')
        return
      }
    } catch {
      toast.error('No se pudo comprobar el nombre', 'Revisa la conexión e inténtalo de nuevo.')
      return
    } finally {
      setCheckingRouteName(false)
    }
    setNewRouteNameError(null)
    setRouteName(name)
    setRouteDescription(newRouteDraftDescription.trim())
    setCreateRouteModalOpen(false)
    setNewRouteDraftName('')
    setNewRouteDraftDescription('')
    await handleNuevaRutaLibre()
    // clearRecordingRouteSelection (dentro de nueva ruta libre) borra newRouteSelectedName; lo restauramos al final.
    setNewRouteSelectedName(name)
  }, [handleNuevaRutaLibre, newRouteDraftDescription, newRouteDraftName])

  /** FAB del bottom nav u otros enlaces: `?entry=free|new|existing|squad` evita el modal inicial y aplica el modo. */
  useLayoutEffect(() => {
    const raw = (searchParams.get(RECORD_SCREEN_ENTRY_QUERY) ?? '').trim()
    if (raw !== 'free' && raw !== 'new' && raw !== 'existing' && raw !== 'squad') return

    entryChoiceShownRef.current = true
    setEntryChoiceModalOpen(false)
    // Entrada explícita desde el Play global: no reaplicar la ruta de un detalle anterior.
    clearRecordDeepLinkCache()
    setRecordingEntryFromDetail(false)

    const next = new URLSearchParams(searchParams.toString())
    next.delete(RECORD_SCREEN_ENTRY_QUERY)
    // Si venía un routeId residual en la URL junto a entry=, lo quitamos.
    next.delete('routeId')
    const qs = next.toString()
    router.replace(qs ? `/dashboard/routes/record?${qs}` : '/dashboard/routes/record', { scroll: false })

    let cancelled = false
    queueMicrotask(() => {
      if (cancelled) return
      if (raw === 'free') {
        void handleNuevaRutaLibre()
      } else if (raw === 'new') {
        setNewRouteDraftName(routeName)
        setNewRouteDraftDescription(routeDescription)
        setCreateRouteModalOpen(true)
      } else if (raw === 'squad') {
        setSquadLobbyOpen(true)
      } else {
        setRouteSetupExistingOnly(true)
        setRouteSetupOpen(true)
      }
    })

    return () => {
      cancelled = true
    }
  }, [searchParams, router, handleNuevaRutaLibre, routeName, routeDescription])

  // Si otro flujo limpia `?routeId=...` inesperadamente *durante* el flujo desde ficha,
  // rehidratar solo en ese contexto (nunca tras salir al Play global / entry=).
  useEffect(() => {
    if (urlRecordRouteId || selectedRouteId) return
    if (typeof window === 'undefined') return
    const entry = (new URLSearchParams(window.location.search).get(RECORD_SCREEN_ENTRY_QUERY) ?? '').trim()
    if (entry === 'free' || entry === 'new' || entry === 'existing' || entry === 'squad') return
    // Sin candado de detalle: no secuestrar visitas nuevas a Grabar.
    if (!recordingEntryFromDetail) {
      clearRecordDeepLinkCache()
      return
    }
    const raw = window.sessionStorage.getItem(RECORD_DEEP_LINK_CACHE_KEY)
    if (!raw) return
    try {
      const parsed = JSON.parse(raw) as { id?: string; ts?: number }
      const id = parsed.id?.trim()
      const ts = typeof parsed.ts === 'number' ? parsed.ts : 0
      if (!id) {
        window.sessionStorage.removeItem(RECORD_DEEP_LINK_CACHE_KEY)
        return
      }
      // TTL corto para no “secuestrar” la página record en visitas futuras.
      if (Date.now() - ts > 5 * 60 * 1000) {
        window.sessionStorage.removeItem(RECORD_DEEP_LINK_CACHE_KEY)
        return
      }
      router.replace(`/dashboard/routes/record?routeId=${encodeURIComponent(id)}`, {
        scroll: false,
      })
    } catch {
      window.sessionStorage.removeItem(RECORD_DEEP_LINK_CACHE_KEY)
    }
  }, [router, selectedRouteId, urlRecordRouteId, recordingEntryFromDetail])

  // Candado: si estamos en flujo desde detalle y hay ruta seleccionada,
  // nunca dejar la URL sin `routeId`.
  useEffect(() => {
    if (!selectedRouteId || !recordingEntryFromDetail) return
    if (typeof window === 'undefined') return
    const currentId = new URL(window.location.href).searchParams.get('routeId')?.trim() ?? ''
    if (currentId === selectedRouteId) return
    router.replace(
      `/dashboard/routes/record?routeId=${encodeURIComponent(selectedRouteId)}`,
      { scroll: false }
    )
  }, [router, selectedRouteId, recordingEntryFromDetail])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const pos = await getQuickPosition()
        if (!cancelled) {
          setMapBootstrapPos([pos.latitude, pos.longitude])
          setMapBootstrapAccuracy(pos.accuracy)
          setMapFlyBump((n) => n + 1)
        }
      } catch {
        /* sin permiso aún: Cusco por defecto; el usuario puede usar “Centrar en mi GPS” */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (entryChoiceShownRef.current) return
    if (isRecording) return
    if (recordingEntryFromDetail || urlRecordRouteId) return
    if (selectedRouteId) return
    entryChoiceShownRef.current = true
    setEntryChoiceModalOpen(true)
  }, [isRecording, recordingEntryFromDetail, selectedRouteId, urlRecordRouteId])

  useEffect(() => {
    if (!routeSetupOpen) return
    void refreshOfflineTileRegionsCount()
  }, [routeSetupOpen, refreshOfflineTileRegionsCount])

  const resolveRouteForDistance = useCallback((): Route | null => {
    if (!selectedRouteId) return null
    return (
      routes.find((r) => r.id === selectedRouteId) ??
      (selectedRouteSnapshot?.id === selectedRouteId ? selectedRouteSnapshot : null)
    )
  }, [selectedRouteId, routes, selectedRouteSnapshot])

  const refreshDistanceToSelectedRoute = useCallback(async () => {
    if (!selectedRouteId) {
      distanceToStartSmoothRef.current.reset()
      setDistanceToStartM(null)
      return
    }
    const route = resolveRouteForDistance()
    if (!route) return
    setCheckingPosition(true)
    try {
      distanceToStartSmoothRef.current.reset()
      const burst = await burstSmoothDistanceM({
        sampleCount: 4,
        gapMs: 260,
        smoother: distanceToStartSmoothRef.current,
        read: async () => {
          const pos = await getQuickPosition()
          setMapBootstrapPos([pos.latitude, pos.longitude])
          setMapBootstrapAccuracy(pos.accuracy)
          return {
            meters: haversineMeters(
              pos.latitude,
              pos.longitude,
              route.startCoord[0],
              route.startCoord[1]
            ),
            accuracyM: pos.accuracy,
          }
        },
      })
      setDistanceToStartM(burst.meters)
      toast.info(
        'Distancia suavizada',
        `~${Math.round(burst.meters)} m al partidor (${burst.samples} lecturas${
          burst.accuracyM != null ? `, GPS ±${Math.round(burst.accuracyM)} m` : ''
        }).`,
        { duration: 4200 }
      )
    } catch {
      distanceToStartSmoothRef.current.reset()
      setDistanceToStartM(null)
      toast.warning(
        'Sin posición',
        'No se pudo leer tu posición. Permite ubicación para compararte con el inicio de la ruta.',
        { duration: 8500 }
      )
    } finally {
      setCheckingPosition(false)
    }
  }, [selectedRouteId, resolveRouteForDistance])

  useEffect(() => {
    if (!selectedRouteId) {
      distanceToStartSmoothRef.current.reset()
      setDistanceToStartM(null)
      return
    }
    if (!resolveRouteForDistance()) return
    void refreshDistanceToSelectedRoute()
  }, [selectedRouteId, routes, selectedRouteSnapshot, resolveRouteForDistance, refreshDistanceToSelectedRoute])

  /** Con ruta elegida, GPS solo en preparación (no al guardar/descargar clips). */
  useEffect(() => {
    if (!selectedRouteId || isRecording) return
    if (isSaving || showSaveModal || goPro.busy) return
    if (typeof navigator === 'undefined' || !navigator.geolocation) return
    const route = resolveRouteForDistance()
    if (!route) return

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude
        const lng = pos.coords.longitude
        const acc =
          pos.coords.accuracy != null && Number.isFinite(pos.coords.accuracy)
            ? pos.coords.accuracy
            : null
        setMapBootstrapPos([lat, lng])
        setMapBootstrapAccuracy(acc)
        setMapShowsRiderAvatar(true)
        const raw = haversineMeters(lat, lng, route.startCoord[0], route.startCoord[1])
        setDistanceToStartM(distanceToStartSmoothRef.current.push(raw, acc))
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    )
    return () => navigator.geolocation.clearWatch(watchId)
  }, [
    selectedRouteId,
    isRecording,
    isSaving,
    showSaveModal,
    goPro.busy,
    resolveRouteForDistance,
  ])

  useEffect(() => {
    if (armCountdown === null) return
    if (armCountdown <= 1) {
      const id = window.setTimeout(() => {
        setStopGateError(null)
        const sid = `ride-${Date.now()}`
        rideSessionIdRef.current = sid
        recordingStartedAtRef.current = Date.now()
        liveRideJournal.discard()
        liveRideJournal.begin({
          sessionId: sid,
          userId: user?.id ?? null,
          recordingTarget: recordingTargetRef.current,
        })
        goPro.beginRideSession()
        startRecording()
        if (squadSession.isHost && squadSession.sessionId) {
          void squadSession.updateStatus('recording', Date.now())
        }
        setArmCountdown(null)
      }, 900)
      return () => window.clearTimeout(id)
    }
    const id = window.setTimeout(() => setArmCountdown(armCountdown - 1), 900)
    return () => window.clearTimeout(id)
  }, [armCountdown, startRecording, squadSession.isHost, squadSession.sessionId, squadSession.updateStatus, goPro.beginRideSession, user?.id])

  const liveResumeOnce = useRef(false)
  const liveMetaReady = useRef(!peekLiveRide())
  useEffect(() => {
    if (liveResumeOnce.current) return
    liveResumeOnce.current = true
    if (!peekLiveRide()) return
    void (async () => {
      const snap = await liveRideJournal.attachExisting()
      if (!snap) {
        abandonLiveResume()
        liveMetaReady.current = true
        return
      }
      recordingTargetRef.current = snap.recordingTarget
      rideSessionIdRef.current = snap.sessionId
      recordingStartedAtRef.current = snap.startedAtMs
      if (snap.recordingTarget !== 'new') {
        setSelectedRouteId(snap.recordingTarget.routeId)
      }
      wasGpsRecordingRef.current = true
      adoptLiveRide(snap)
      goPro.restoreClipWindows(
        snap.clipWindows ?? [],
        snap.shutterStartedAtMs ?? 0,
        snap.shutterEndedAtMs ?? null,
      )
      restoreTrackerState(snap.trackerState ?? null)
      liveMetaReady.current = true
      toast.info(
        'Bajada en curso',
        'Seguimos desde lo que quedó guardado en el teléfono.',
        { duration: 5500 }
      )
    })()
  }, [abandonLiveResume, adoptLiveRide])

  useEffect(() => {
    if (!isRecording || !liveMetaReady.current) return
    liveRideJournal.note({
      recordingTarget: recordingTargetRef.current,
      startGateCrossed,
      finishCrossed,
      awaitingStartGate,
      offRoute: routeAttemptOffRoute,
      gateTiming: routeAttemptGateTiming,
      pauses: recordingPauseIntervals,
      lastStopReason,
      clipWindows: goPro.getClipWindows(),
      shutterStartedAtMs: goPro.getShutterStartedAtMs(),
      shutterEndedAtMs: goPro.getShutterEndedAtMs(),
      trackerState: getTrackerState(),
    })
  }, [
    isRecording,
    startGateCrossed,
    finishCrossed,
    awaitingStartGate,
    routeAttemptOffRoute,
    routeAttemptGateTiming,
    recordingPauseIntervals,
    lastStopReason,
    goPro.clipCount,
  ])

  const distanceM = recordedDistanceM

  // Calcular velocidad promedio
  /** Media de trayecto: distancia / tiempo (no promedio de lecturas) */
  const avgSpeed = elapsedTime > 0 && distanceM > 0 ? distanceM / elapsedTime : 0

  const handleStart = async (options?: { forceFree?: boolean }) => {
    setStartingArm(true)
    try {
      const inSquad = squadSession.isInSquad
      const forceFree = options?.forceFree === true && !inSquad
      let activeRouteId = forceFree ? null : selectedRouteId
      let routeForArm = forceFree ? null : resolveRouteForDistance()
      const squadRouteId = inSquad ? squadSession.lobby?.session.route_id ?? null : undefined
      // En squad: la ruta (o libre) la define el líder. Sin UI ni detección cercana.
      const followSquadBrief = inSquad

      if (forceFree) {
        clearRecordingRouteSelection({ force: true })
        setSelectedRouteId(null)
        setSelectedRouteSnapshot(null)
        recordingTargetRef.current = 'new'
      } else if (followSquadBrief) {
        if (squadRouteId) {
          activeRouteId = squadRouteId
          let full =
            routesRef.current.find((r) => r.id === squadRouteId) ??
            (selectedRouteSnapshot?.id === squadRouteId ? selectedRouteSnapshot : null)
          if (!full || full.trackPoints.length < 2) {
            try {
              const repo = new SupabaseRouteRepository()
              const fetched = await Promise.race([
                repo.getRouteById(squadRouteId),
                new Promise<null>((resolve) => {
                  window.setTimeout(() => resolve(null), 4_000)
                }),
              ])
              if (fetched) full = fetched
            } catch {
              /* seguimos con lo que haya en memoria */
            }
          }
          if (full) {
            routeForArm = full
            setSelectedRouteId(full.id)
            setSelectedRouteSnapshot(full)
            setRoutes((prev) => {
              if (prev.some((x) => x.id === full!.id)) return prev
              return [...prev, full!].sort((a, b) => a.name.localeCompare(b.name, 'es'))
            })
            toast.success(
              'Squad',
              `Siguiendo «${full.name}», como definió el anfitrión.`,
              { duration: 4500 }
            )
          } else {
            setSelectedRouteId(squadRouteId)
            routeForArm = null
            toast.info('Squad', 'Siguiendo la ruta del anfitrión.', { duration: 4000 })
          }
        } else {
          // Líder eligió ruta libre: todos graban libre, sin enganche cercano.
          activeRouteId = null
          routeForArm = null
          setSelectedRouteId(null)
          setSelectedRouteSnapshot(null)
          toast.info('Squad', 'Ruta libre del squad. Grabando sin circuito fijo.', {
            duration: 4500,
          })
        }
      } else if (!activeRouteId) {
        // Solo / sin squad: enganchar circuito cercano o quedar en libre.
        try {
          if (routesLoadingRef.current && routesRef.current.length === 0) {
            const deadline = Date.now() + 2500
            while (routesLoadingRef.current && routesRef.current.length === 0 && Date.now() < deadline) {
              await new Promise((r) => window.setTimeout(r, 150))
            }
          }
          const pos = await getQuickPosition()
          setMapBootstrapPos([pos.latitude, pos.longitude])
          setMapBootstrapAccuracy(pos.accuracy)
          const candidates = routesRef.current
          const hit = resolveNearbyRouteForArm({
            latitude: pos.latitude,
            longitude: pos.longitude,
            accuracyM: pos.accuracy,
            routes: candidates.map((r) => ({
              id: r.id,
              name: r.name,
              startCoord: r.startCoord,
            })),
          })
          if (hit) {
            const full = candidates.find((r) => r.id === hit.id) ?? null
            if (full) {
              activeRouteId = full.id
              routeForArm = full
              setSelectedRouteId(full.id)
              setSelectedRouteSnapshot(full)
              setDistanceToStartM(hit.distanceM)
              toast.success(
                'Circuito detectado',
                `Enganchado a «${hit.name}» (~${Math.round(hit.distanceM)} m del partidor).`,
                { duration: 5500 }
              )
            }
          }
        } catch {
          /* sin GPS → ruta libre */
        }
      }

      // Ruta libre = ninguna cerca / no elegida / squad libre. No exigir proximidad.
      if (activeRouteId) {
        const route = routeForArm
        let distM = distanceToStartM
        let accM = mapBootstrapAccuracy

        // Burst corto + suavizado: fix fresco sin spike de un solo sample.
        try {
          distanceToStartSmoothRef.current.reset()
          const burst = await burstSmoothDistanceM({
            sampleCount: 3,
            gapMs: 220,
            smoother: distanceToStartSmoothRef.current,
            read: async () => {
              const fix = await getQuickPosition()
              setMapBootstrapPos([fix.latitude, fix.longitude])
              setMapBootstrapAccuracy(fix.accuracy)
              accM = fix.accuracy
              if (!route) return { meters: 0, accuracyM: fix.accuracy }
              return {
                meters: haversineMeters(
                  fix.latitude,
                  fix.longitude,
                  route.startCoord[0],
                  route.startCoord[1]
                ),
                accuracyM: fix.accuracy,
              }
            },
          })
          if (route) {
            distM = burst.meters
            setDistanceToStartM(distM)
          }
        } catch {
          /* usar última lectura en pantalla */
        }

        const arm = isCloseEnoughToArmStart(distM, accM)
        if (!arm.ok) {
          // En squad el teléfono va guardado: no bloquear. El cronómetro espera el partidor.
          if (followSquadBrief) {
            toast.info(
              'Acércate al partidor',
              `GPS activo. El tiempo oficial empieza al cruzar la salida (~${ROUTE_ATTEMPT_START_END_RADIUS_M} m).`,
              { duration: 7000 }
            )
          } else {
            const accLabel =
              accM != null && Number.isFinite(accM) ? ` · GPS ±${Math.round(accM)} m` : ''
            toast.warning(
              'Muy lejos del partidor',
              `Acércate más (ahora ~${distM != null ? Math.round(distM) : '—'} m; zona ≤ ${Math.round(arm.armMaxM)} m${accLabel}). El cronómetro no arranca al armar: espera el cruce del partidor (~${ROUTE_ATTEMPT_START_END_RADIUS_M} m, más margen si el GPS es impreciso).`,
              { duration: 9500 }
            )
            return
          }
        }
        if (accM != null && accM > 22) {
          toast.info(
            'GPS aproximado',
            `Precisión ±${Math.round(accM)} m: PATT amplía la zona de partida para no bloquearte ni castigar el tiempo.`,
            { duration: 5500 }
          )
        }
        recordingTargetRef.current = { routeId: activeRouteId }
      } else {
        recordingTargetRef.current = 'new'
      }

      const ready = await ensureNativeRideReadiness()
      if (!ready.ok) {
        toast.warning('Preparación de bajada', ready.message, { duration: 9000 })
        if (ready.openLocationSettings) void openSystemLocationSettings()
        else if (ready.openSettings) void openAppLocationSettings()
        if (ready.needsBatteryExemption) {
          void requestRideBatteryExemption()
        } else if (ready.openBatterySettings) {
          void openRideBatterySettings()
        }
        return
      }
      if (ready.locationWarning) {
        toast.info('GPS', ready.locationWarning, { duration: 8500 })
      }
      if (ready.batteryWarning) {
        toast.warning('Batería', ready.batteryWarning, { duration: 7000 })
        void requestRideBatteryExemption()
      }

      // No bloquear el countdown esperando Wi‑Fi de la GoPro.
      if (!goPro.isConnected && goPro.state !== 'connecting') {
        void goPro.reconnectPreferred().then((ok) => {
          if (ok) toast.success('GoPro reconectada', 'Sincronizada con el recorrido.')
        })
      }

      setArmCountdown(3)
    } finally {
      setStartingArm(false)
    }
  }
  handleStartRef.current = handleStart

  useEffect(() => {
    const routeId = squadSession.lobby?.session.route_id
    if (!routeId || isRecording || selectedRouteId === routeId) return
    setSelectedRouteId(routeId)
  }, [squadSession.lobby?.session.route_id, isRecording, selectedRouteId])

  useEffect(() => {
    if (!squadSession.isInSquad || squadSession.isHost) return
    const sess = squadSession.lobby?.session
    if (!sess || sess.status !== 'recording' || !sess.t0_epoch_ms) return
    if (isRecording || armCountdown !== null || startingArm) return
    if (squadT0HandledRef.current === sess.t0_epoch_ms) return
    squadT0HandledRef.current = sess.t0_epoch_ms
    toast.info('Squad en marcha', 'El anfitrión inició la bajada. Preparando tu grabación…', {
      duration: 7000,
    })
    void handleStartRef.current()
  }, [
    squadSession.isInSquad,
    squadSession.isHost,
    squadSession.lobby?.session?.status,
    squadSession.lobby?.session?.t0_epoch_ms,
    isRecording,
    armCountdown,
    startingArm,
  ])

  // Manejar pausa/reanudar
  const handlePauseResume = () => {
    if (isPaused) {
      resumeRecording()
      inactivityAutoPausedRef.current = false
      if (squadSession.isInSquad && squadSession.isHost) {
        void squadSession.resumeSession()
      }
    } else {
      pauseRecording()
      if (squadSession.isInSquad && squadSession.isHost) {
        void squadSession.pauseSession()
      }
    }
  }

  // Auto-pausa por inactividad GPS (funciona offline).
  // Cuando el rider se detiene (>5s sin movimiento), pausa automáticamente.
  // Cuando se mueve de nuevo, reanuda automáticamente.
  // El GoPro sigue automáticamente porque el shutter depende de gpsPaused.
  useGpsInactivityPause({
    isRecording,
    isPaused,
    currentSpeed,
    awaitingStartGate,
    onPause: () => {
      inactivityAutoPausedRef.current = true
      pauseRecording()
      // Si está en squad y es host, propagar pausa.
      if (squadSession.isInSquad && squadSession.isHost) {
        void squadSession.pauseSession()
      }
    },
    onResume: () => {
      inactivityAutoPausedRef.current = false
      resumeRecording()
      // Si está en squad y es host, propagar reanudación.
      if (squadSession.isInSquad && squadSession.isHost) {
        void squadSession.resumeSession()
      }
    },
    isInSquad: squadSession.isInSquad,
    autoPausedRef: inactivityAutoPausedRef,
  })

  // Manejar detención (última toma de alta presión al cerrar = trazo hasta el destino real)
  const handleStop = () => {
    setStopGateError(null)
    if (squadSession.isHost && squadSession.sessionId) {
      void squadSession.updateStatus('finished')
    }
    void stopRecording().catch((e) => {
      setStopGateError(
        e instanceof Error ? e.message : 'No se pudo finalizar la grabación'
      )
    })
  }

  const resetAfterPersist = useCallback(() => {
    savedAttemptIdRef.current = null
    setShowSaveModal(false)
    clearRecording()
    setRouteName('')
    setRouteDescription('')
    setNewRouteSelectedName(null)
    setTrackType('trail')
    setUseOsmRoadSnap(false)
    setUseOsmTrailSnap(false)
    setSaveContext('new')
    recordingTargetRef.current = 'new'
  }, [clearRecording])

  /** Tras detener: intento válido → guardado automático; incompleto / libre → modal. */
  const finalizeAfterStop = useCallback(
    async (
      finalPts: MapPoint[],
      meta?: { gateTiming: typeof routeAttemptGateTiming }
    ) => {
      if (finalizeInFlightRef.current || finalPts.length < 2) return
      finalizeInFlightRef.current = true
      setSaveError(null)

      const timingForSave = meta?.gateTiming ?? routeAttemptGateTiming
      const target = recordingTargetRef.current

      try {
        if (target !== 'new' && user) {
          setIsSaving(true)
          const result = await savePublishedRouteAttempt({
            routeId: target.routeId,
            userId: user.id,
            exportedPoints: finalPts,
            toGpsPoints: exportedToGpsPoints,
            routesInMemory: routes,
            offRouteFlag: routeAttemptOffRoute,
            startGateCrossed,
            gateTiming: timingForSave,
            pauseIntervals: recordingPauseIntervals,
            offRouteAborted: lastStopReason === 'off_route_abort',
            fallAborted: lastStopReason === 'fall_abort',
          })

          if (result.kind === 'queued_locally') {
            toast.success(
              'Bajada guardada en el teléfono',
              'BLU3 la sube sola cuando haya señal. No se perdió.',
              { duration: 7000 }
            )
            await runGoProAfterSave(null)
            resetAfterPersist()
            router.push('/dashboard/gallery/rides')
            return
          }

          if (result.kind === 'valid_attempt_saved') {
            await linkSquadAttemptIfNeeded(result.attemptId)
            toast.success(
              'Intento guardado',
              `Tu tiempo quedó registrado en «${result.routeName}».`,
              { duration: 6500 }
            )
            finalPts.length = 0
            liveRideJournal.releasePointer()
            const attemptId = result.attemptId
            const routeId = result.routeId
            savedAttemptIdRef.current = attemptId
            // Si la GoPro sigue grabando, diferir la descarga del vídeo hasta que se detenga.
            if (!goPro.encoding) {
              await runGoProAfterSave(attemptId)
            } else {
              toast.info(
                'GoPro sigue grabando',
                'El vídeo se descargará cuando detengas la GoPro.',
                { duration: 6000 }
              )
            }
            resetAfterPersist()
            // Si la GoPro ya terminó de grabar, navegamos a la galería para ver los clips descargados.
            // Si aún estaba encoding, quedamos en el intento stats y la descarga quedará pendiente.
            if (!goPro.encoding) {
              router.push('/dashboard/gallery/rides')
            } else {
              router.push(
                `/dashboard/routes/attempt-stats?attemptId=${encodeURIComponent(attemptId)}&routeId=${encodeURIComponent(routeId)}&from=record`
              )
            }
            return
          }

          if (lastStopReason === 'off_route_abort') {
            toast.info(
              'Intento no válido',
              'Saliste de la ruta publicada. Puedes guardarlo como recorrido libre en tu actividad.',
              { duration: 9000 }
            )
          } else if (lastStopReason === 'fall_abort') {
            toast.info(
              'Recorrido cerrado por caída',
              'Se guardará solo en tu actividad: no entra al ranking ni a las medias con quien llegó a meta.',
              { duration: 9000 }
            )
          }

          setIsSaving(false)
          setSaveContext({ kind: 'free_ride', sourceRouteId: target.routeId })
          setShowSaveModal(true)
          return
        }

        setSaveContext('new')
        setShowSaveModal(true)
      } catch (err) {
        // No clonar el trazo completo aquí: en bajadas largas eso tumba el WebView.
        if (target !== 'new' && user && finalPts.length > 0 && finalPts.length <= 400) {
          const gpsT0 = resolveGpsT0EpochMs(
            timingForSave,
            recordingStartedAtRef.current,
            finalPts
          )
          const sample = finalPts.length <= 200
            ? finalPts
            : finalPts.filter((_, i) => i % 2 === 0 || i === finalPts.length - 1)
          squadSession.rememberUnsyncedRide({
            routeId: target.routeId,
            userId: user.id,
            points: sample.map((point) => ({
              latitude: point.latitude,
              longitude: point.longitude,
              altitude: point.altitude,
              accuracy: point.accuracy,
              speed: point.speed,
              timestamp: point.timestamp?.toISOString(),
            })),
            offRouteFlag: routeAttemptOffRoute,
            startGateCrossed,
            gateTiming: timingForSave,
            pauseIntervals: recordingPauseIntervals,
            offRouteAborted: lastStopReason === 'off_route_abort',
            fallAborted: lastStopReason === 'fall_abort',
            rideSessionId: rideSessionIdRef.current,
            videoGpsOffsetMs: goProOffsetRef.current(gpsT0),
          })
        }
        setSaveError(err instanceof Error ? err.message : 'Error al guardar')
        setSaveContext(
          target === 'new' ? 'new' : { routeId: target.routeId }
        )
        setShowSaveModal(true)
      } finally {
        setIsSaving(false)
        finalizeInFlightRef.current = false
      }
    },
    [
      user,
      routes,
      routeAttemptOffRoute,
      startGateCrossed,
      routeAttemptGateTiming,
      recordingPauseIntervals,
      lastStopReason,
      resetAfterPersist,
      router,
      linkSquadAttemptIfNeeded,
      runGoProAfterSave,
      squadSession,
    ]
  )

  useEffect(() => {
    runGoProAfterSaveRef.current = runGoProAfterSave
  }, [runGoProAfterSave])

  useEffect(() => {
    onRecordingStoppedRef.current = finalizeAfterStop
  }, [finalizeAfterStop])

  // Manejar cancelación
  const handleCancel = () => {
    void stopRecording({ flushLastFix: false, skipRouteAttemptValidation: true }).then(() => {
      clearRecording()
      setShowSaveModal(false)
      setRouteName('')
      setRouteDescription('')
      setNewRouteSelectedName(null)
      setSaveError(null)
      setTrackType('trail')
      setUseOsmRoadSnap(false)
      setUseOsmTrailSnap(false)
      setSaveContext('new')
      recordingTargetRef.current = 'new'
    })
  }

  // Manejar guardado: intento en ruta existente o nueva ruta en BD
  const handleSave = async () => {
    if (!user) return

    const target = recordingTargetRef.current
    const isAttempt = target !== 'new'

    setIsSaving(true)
    setSaveError(null)

    try {
      // Ruta libre / nueva: confirmar la sesión ya escrita en el teléfono, sin releer todo el GPS.
      if (!isAttempt) {
        const resolvedName =
          routeName.trim() ||
          suggestFreeRideNameFromSource(undefined) ||
          suggestFreeRouteName()
        const description =
          routeDescription.trim() || 'Recorrido libre. Solo visible en tu actividad.'
        const pathKm = Math.max(0, recordedDistanceM / 1000)
        const sealed = await liveRideJournal.sealAsFreeRide({
          userId: user.id,
          routeName: resolvedName,
          description,
          trackType,
          pathLengthKm: pathKm,
        })

        let saved: Awaited<ReturnType<typeof confirmSealedFreeRide>> | Awaited<
          ReturnType<typeof savePrivateFreeRide>
        >
        if (sealed) {
          saved = await confirmSealedFreeRide({
            localSessionId: sealed.sessionId,
            userId: user.id,
            routeName: resolvedName,
          })
        } else {
          const storedPoints = await liveRideJournal.readMapPoints()
          const exportedPoints = storedPoints.length >= 2 ? storedPoints : exportPoints()
          if (exportedPoints.length < 2) {
            setSaveError('Se requieren al menos 2 puntos')
            setIsSaving(false)
            return
          }
          saved = await savePrivateFreeRide({
            userId: user.id,
            exportedPoints,
            toGpsPoints: exportedToGpsPoints,
            pathLengthKm: pathLengthKmFromPoints(exportedPoints),
            routeName: routeName.trim() || undefined,
            routeDescription: routeDescription.trim() || undefined,
            trackType,
            useOsmRoadSnap,
            useOsmTrailSnap,
            gateTiming: routeAttemptGateTiming,
            pauseIntervals: recordingPauseIntervals,
          })
          // Copia nueva en IDB: borramos la sesión live para no duplicar.
          liveRideJournal.discard()
        }

        if (saved.pendingSync) {
          toast.success(
            'Ruta guardada en el teléfono',
            'BLU3 la sube sola cuando haya señal. No se perdió.',
            { duration: 7000 }
          )
          await runGoProAfterSave(saved.attemptId ?? null)
        } else {
          void tryPersistRouteIconFromLocalAi({
            routeId: saved.routeId,
            name: saved.routeName,
            description: routeDescription.trim() || undefined,
            difficulty: 'Intermediate',
          })
          await linkSquadAttemptIfNeeded(saved.attemptId)
          toast.success('Ruta guardada', `«${saved.routeName}» ya está en tu actividad.`, {
            duration: 6500,
          })
          await runGoProAfterSave(saved.attemptId)
        }

        setIsSaving(false)
        setShowSaveModal(false)
        clearRecording()
        setRouteName('')
        setRouteDescription('')
        setNewRouteSelectedName(null)
        setTrackType('trail')
        setUseOsmRoadSnap(false)
        setUseOsmTrailSnap(false)
        setSaveContext('new')
        recordingTargetRef.current = 'new'
        if (!saved.pendingSync && saved.attemptId) {
          router.push(
            `/dashboard/routes/attempt-stats?attemptId=${encodeURIComponent(saved.attemptId)}&routeId=${encodeURIComponent(saved.routeId)}&from=record`
          )
        } else {
          router.push('/dashboard/activity')
        }
        return
      }

      // Leer puntos primero de la journal (IndexedDB + buffer) para no perder datos
      const storedPoints = await liveRideJournal.readMapPoints()

      // Si la journal tiene puntos, úsalos (tienen mejor calidad que el estado en memoria)
      const hasEnoughStoredPoints = storedPoints.length >= 2

      // Si no hay suficientes de la journal, caer de vuelta al estado en memoria (exportPoints)
      // pero asegurando un mínimo de puntos para no perder la ruta completamente
      const exportedPoints = hasEnoughStoredPoints
        ? storedPoints
        : (() => {
            const memPoints = exportPoints()
            // Si el estado en memoria también tiene pocos puntos, combinarlos con lo que haya en buffer
            if (memPoints.length < 2) {
              // Intentar obtener puntos directamente del buffer de la journal
              const bufferPoints = liveRideJournal['buffer'] || []
              const combined = [...bufferPoints, ...memPoints].filter(
                (p, idx, self) =>
                  idx === self.findIndex((t) => t.latitude === p.latitude && t.longitude === p.longitude)
              )
              return combined.length >= 2 ? combined : memPoints
            }
            return memPoints
          })()

      if (exportedPoints.length < 2) {
        setSaveError('Se requieren al menos 2 puntos')
        setIsSaving(false)
        return
      }

      const recordedPathKm = pathLengthKmFromPoints(exportedPoints)
      const routeId = target.routeId
      const attemptResult = await savePublishedRouteAttempt({
        routeId,
        userId: user.id,
        exportedPoints,
        toGpsPoints: exportedToGpsPoints,
        routesInMemory: routes,
        offRouteFlag: routeAttemptOffRoute,
        startGateCrossed,
        gateTiming: routeAttemptGateTiming,
        pauseIntervals: recordingPauseIntervals,
        offRouteAborted: lastStopReason === 'off_route_abort',
        fallAborted: lastStopReason === 'fall_abort',
      })

      if (attemptResult.kind === 'queued_locally') {
        toast.success(
          'Bajada guardada en el teléfono',
          'BLU3 la sube sola cuando haya señal. No se perdió.',
          { duration: 7000 }
        )
        exportedPoints.length = 0
        liveRideJournal.releasePointer()
        await runGoProAfterSave(null)
        setIsSaving(false)
        resetAfterPersist()
        router.push('/dashboard/activity')
        return
      }

      if (attemptResult.kind === 'valid_attempt_saved') {
        await linkSquadAttemptIfNeeded(attemptResult.attemptId)
        toast.success(
          'Intento guardado',
          `Tu tiempo quedó registrado en «${attemptResult.routeName}».`,
          { duration: 6500 }
        )
        const attemptId = attemptResult.attemptId
        exportedPoints.length = 0
        liveRideJournal.releasePointer()
        await runGoProAfterSave(attemptId)
        setIsSaving(false)
        resetAfterPersist()
        router.push(
          `/dashboard/routes/attempt-stats?attemptId=${encodeURIComponent(attemptId)}&routeId=${encodeURIComponent(routeId)}&from=record`
        )
        return
      }

      let routeForSnap = routes.find((r) => r.id === routeId)
      if (!routeForSnap || routeForSnap.trackPoints.length < 2) {
        try {
          const repo = new SupabaseRouteRepository()
          const fetched = await Promise.race([
            repo.getRouteById(routeId),
            new Promise<null>((resolve) => {
              setTimeout(() => resolve(null), 4_000)
            }),
          ])
          if (fetched && fetched.trackPoints.length >= 2) {
            routeForSnap = fetched
          }
        } catch {
          /* el nombre es opcional; el trazo ya se guarda en el teléfono */
        }
      }

      const resolvedName =
        routeName.trim() ||
        suggestFreeRideNameFromSource(routeForSnap?.name) ||
        suggestFreeRouteName()
      const sealed = await liveRideJournal.sealAsFreeRide({
        userId: user.id,
        routeName: resolvedName,
        description:
          routeDescription.trim() ||
          (routeForSnap?.name
            ? `Recorrido libre (no completó «${routeForSnap.name}»). Solo en tu actividad.`
            : 'Recorrido libre. Solo visible en tu actividad.'),
        trackType,
        pathLengthKm: recordedPathKm,
      })

      const saved = sealed
        ? await confirmSealedFreeRide({
            localSessionId: sealed.sessionId,
            userId: user.id,
            routeName: resolvedName,
          })
        : await savePrivateFreeRide({
            userId: user.id,
            exportedPoints,
            toGpsPoints: exportedToGpsPoints,
            pathLengthKm: recordedPathKm,
            routeName: routeName.trim() || undefined,
            routeDescription: routeDescription.trim() || undefined,
            trackType,
            useOsmRoadSnap,
            useOsmTrailSnap,
            sourceRouteName: routeForSnap?.name,
            gateTiming: routeAttemptGateTiming,
            pauseIntervals: recordingPauseIntervals,
          })

      exportedPoints.length = 0
      if (!sealed) liveRideJournal.discard()

      if (saved.pendingSync) {
        toast.success(
          'Ruta guardada en el teléfono',
          'BLU3 la sube sola cuando haya señal. No se perdió.',
          { duration: 7000 }
        )
        await runGoProAfterSave(saved.attemptId ?? null)
        setIsSaving(false)
        resetAfterPersist()
        router.push('/dashboard/activity')
        return
      }

      const fallMsg =
        attemptResult.outcome.reason === 'fall' || lastStopReason === 'fall_abort'
      toast.info(
        fallMsg ? 'Guardado tras caída' : 'Guardado como ruta libre',
        fallMsg
          ? 'Solo en tu actividad: no se mezcla con el ranking ni con las medias de quien llegó a meta.'
          : 'Recorrido incompleto o fuera del trazado: solo aparece en tu actividad (sin ranking público).',
        { duration: 8000 }
      )
      void tryPersistRouteIconFromLocalAi({
        routeId: saved.routeId,
        name: saved.routeName,
        description: routeDescription.trim() || undefined,
        difficulty: 'Intermediate',
      })
      await linkSquadAttemptIfNeeded(saved.attemptId)
      await runGoProAfterSave(saved.attemptId)
      resetAfterPersist()
      if (saved.attemptId) {
        router.push(
          `/dashboard/routes/attempt-stats?attemptId=${encodeURIComponent(saved.attemptId)}&routeId=${encodeURIComponent(saved.routeId)}&from=record`
        )
      } else {
        router.push('/dashboard/activity')
      }
    } catch (err) {
      console.warn('Guardado de bajada', err)
      toast.error(
        'No se pudo confirmar',
        'La bajada sigue en el teléfono. Vuelve a guardar cuando la pantalla responda.',
        { duration: 8000 }
      )
      setSaveError(err instanceof Error ? err.message : 'Error guardando')
      setIsSaving(false)
    }
  }

  const countdownRingRef = useRef<SVGCircleElement | null>(null)
  const countdownLabelRef = useRef<HTMLSpanElement | null>(null)
  const prevArmForRingAnim = useRef<number | null>(null)
  const centerMapButtonRef = useRef<HTMLButtonElement | null>(null)

  useLayoutEffect(() => {
    if (armCountdown === null) {
      prevArmForRingAnim.current = null
      return
    }
    const targetOff = COUNTDOWN_STROKE_LEN * (1 - armCountdown / 3)
    const fromOff =
      prevArmForRingAnim.current == null
        ? COUNTDOWN_STROKE_LEN
        : COUNTDOWN_STROKE_LEN * (1 - prevArmForRingAnim.current / 3)
    prevArmForRingAnim.current = armCountdown
    const ring = countdownRingRef.current
    if (ring) {
      ring.setAttribute('stroke-dashoffset', String(fromOff))
      void animate(ring, {
        strokeDashoffset: [fromOff, targetOff],
        duration: 420,
        ease: 'outCubic',
      })
    }
    const label = countdownLabelRef.current
    if (label) {
      void animate(label, { scale: [1.2, 1], opacity: [0.35, 1], duration: 280, ease: 'outCubic' })
    }
  }, [armCountdown])

  /** Entrada + pulso suave en el botón «Centrar mapa» (encima del mapa). */
  useEffect(() => {
    if (isRecording) return
    const el = centerMapButtonRef.current
    if (!el) return
    void animate(el, {
      opacity: [0.65, 1],
      translateY: [12, 0],
      duration: 520,
      ease: 'outCubic',
    })
    let intervalId: number | undefined
    const startDelay = window.setTimeout(() => {
      intervalId = window.setInterval(() => {
        const node = centerMapButtonRef.current
        if (!node) return
        void animate(node, {
          scale: [1, 1.06, 1],
          duration: 1400,
          ease: 'inOutSine',
        })
      }, 4800)
    }, 900)
    return () => {
      window.clearTimeout(startDelay)
      if (intervalId) window.clearInterval(intervalId)
    }
  }, [isRecording])

  // Centro: trazo publicado (evita mapa “vacío” un frame); grabación → último GPS; si no, tu posición o Cusco
  const mapCenter: [number, number] =
    points.length > 0
      ? isRecording
        ? [points[points.length - 1].latitude, points[points.length - 1].longitude]
        : [
            points[Math.floor(points.length / 2)].latitude,
            points[Math.floor(points.length / 2)].longitude,
          ]
      : publishedReferencePathPoints && publishedReferencePathPoints.length > 0 && !isRecording
        ? [
            publishedReferencePathPoints[0]!.latitude,
            publishedReferencePathPoints[0]!.longitude,
          ]
        : mapBootstrapPos ?? [-13.5319, -71.9675]

  if (!user) {
    return <PageLoadingShimmer label="Cargando grabación…" />
  }

  const showRecordRouteSearch = !recordingEntryFromDetail && !urlRecordRouteId
  const showRoutePresetLoading = Boolean(urlRecordRouteId) && !selectedRouteForPreview
  const showCompactRouteBand =
    Boolean(selectedRouteForPreview) &&
    (recordingEntryFromDetail || Boolean(urlRecordRouteId))
  const recordingUiModalOpen =
    routeSetupOpen ||
    createRouteModalOpen ||
    showSaveModal ||
    entryChoiceModalOpen ||
    squadLobbyOpen ||
    goproPickerOpen

  return (
    <MobileScreen className="gdh-immersive-page relative w-full text-slate-100">
      <DashboardPageShell
        contentMaxWidth="full"
        contentClassName="!max-w-none !p-0 flex min-h-0 w-full flex-1 flex-col"
        header={
          <>
      <Suspense fallback={null}>
        <RecordPresetFromUrl
          routes={routes}
          routesLoading={routesLoading}
          pickRecordingRoute={pickRecordingRoute}
          onDeepLinkPresetApplied={() => setRecordingEntryFromDetail(true)}
          onUrlRouteIdChange={handleUrlRecordRouteIdChange}
        />
      </Suspense>
      {armCountdown !== null && (
        <CountdownOverlay countdown={armCountdown} gradientId={countdownGradientId} />
      )}

      <DashboardAppTopBar
        contentMaxWidth="full"
        leading={
          <button
            type="button"
            onClick={() =>
              router.replace(
                dashboardBackHref('/dashboard/routes/record', searchParams.toString())
              )
            }
            className={cn(DASHBOARD_APP_TOP_BAR_ICON_BUTTON_CLASS)}
            aria-label="Cerrar"
          >
            <X size={20} aria-hidden />
          </button>
        }
        center={
          <DashboardAppTopBarHeading
            title="Grabar Bajada"
            titleVariant="compact"
            subtitle={null}
          />
        }
        trailing={
          <DashboardAppTopBarTrailingCluster className="max-w-[9.5rem] gap-1.5">
            <GoProStatusChip
              state={goPro.state}
              device={goPro.device}
              encoding={goPro.encoding}
              clipCount={goPro.clipCount}
              onClick={() => setGoproPickerOpen(true)}
            />
          </DashboardAppTopBarTrailingCluster>
        }
      >
        {!isRecording ? (
          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
            {squadSession.isInSquad && squadSession.sessionCode ? (
              <button
                type="button"
                onClick={() => setSquadLobbyOpen(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-500/15 sm:text-xs"
              >
                <Users size={14} className="shrink-0" aria-hidden />
                <span className="font-mono tracking-wider">{squadSession.sessionCode}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSquadLobbyOpen(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-500/15 sm:text-xs"
              >
                <Users size={14} className="shrink-0" aria-hidden />
                Squad
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void handleNuevaRutaLibre()
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-gdh-sun/35 bg-gdh-sun/10 px-2.5 py-1.5 text-[11px] font-semibold text-gdh-sun transition hover:bg-gdh-sun/15 sm:text-xs"
            >
              <Navigation size={14} className="shrink-0" aria-hidden />
              Ruta libre
            </button>
            <button
              type="button"
              onClick={() => {
                setNewRouteDraftName(routeName)
                setNewRouteDraftDescription(routeDescription)
                setCreateRouteModalOpen(true)
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-gdh-brand/35 bg-gdh-brand/10 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-gdh-brand/15 sm:text-xs"
            >
              <PlusCircle size={14} className="shrink-0 text-gdh-brand-highlight" aria-hidden />
              Nueva
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {squadSession.isInSquad && squadSession.sessionCode ? (
              <span className="rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2 py-1 font-mono text-[11px] text-cyan-100">
                {squadSession.sessionCode}
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-300">
              <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" aria-hidden />
              {isPaused ? 'Pausado' : 'Grabando'}
            </span>
          </div>
        )}
      </DashboardAppTopBar>
          </>
        }
      >
      <div className="flex min-h-0 w-full flex-1 flex-col">
      <RecordRouteSelectionPanel
        isRecording={isRecording}
        showRoutePresetLoading={showRoutePresetLoading}
        showRecordRouteSearch={showRecordRouteSearch}
        recordingPickQuery={recordingPickQuery}
        onRecordingPickQueryChange={setRecordingPickQuery}
        onPickFocus={() => setRecordingPickFocused(true)}
        onPickBlur={() => {
          window.setTimeout(() => setRecordingPickFocused(false), 200)
        }}
        recordingPickFocused={recordingPickFocused}
        routesLoading={routesLoading}
        recordingPickList={recordingPickList}
        onPickRoute={(r) => {
          void pickRecordingRoute(r)
        }}
        recordingSearchBusy={recordingSearchBusy}
        onOpenRouteSetup={() => setRouteSetupOpen(true)}
        showCompactRouteBand={showCompactRouteBand}
        selectedRouteForPreview={selectedRouteForPreview}
        onChangeSelectedRoute={() => clearRecordingRouteSelection({ force: true })}
        recordingEntryFromDetail={recordingEntryFromDetail}
        urlRecordRouteId={urlRecordRouteId}
        onNuevaRutaLibre={() => {
          void handleNuevaRutaLibre()
        }}
        newRouteSelectedName={newRouteSelectedName}
        onEditNewRouteName={() => {
          setCreateRouteModalOpen(true)
          setNewRouteDraftName(routeName)
          setNewRouteDraftDescription(routeDescription)
        }}
      />

        <RecordExistingRouteStatus
          visible={isRecording && selectedRouteId != null}
          awaitingStartGate={awaitingStartGate}
          distanceMetersToStart={distanceMetersToStart}
          routeAttemptOffRoute={routeAttemptOffRoute}
          stopGateError={stopGateError}
          distanceMetersToEnd={distanceMetersToEnd}
          startEndRadiusM={ROUTE_ATTEMPT_START_END_RADIUS_M}
          maxOffRouteM={ROUTE_ATTEMPT_MAX_OFF_ROUTE_M}
          gpsAccuracyM={currentAccuracy}
          checkpointStatus={checkpointStatus}
        />

        <div className="relative min-h-0 w-full flex-1">
          <div className="absolute inset-0 overflow-hidden [&_.maplibregl-map]:rounded-none [&_.rounded-lg]:rounded-none">
            <RouteMapEditorDynamic
              fillViewport
              startPoint={null}
              endPoint={
                isRecording && points.length >= 1 ? points[points.length - 1]! : null
              }
              trackPoints={isRecording && points.length > 1 ? points.slice(0, -1) : []}
              onPointAdd={() => {}}
              onPointRemove={() => {}}
              onStartPointSet={() => {}}
              onEndPointSet={() => {}}
              isDrawing={false}
              liveRecording={isRecording}
              mapTilePreset="dark"
              liveMapAvatarUrl={mapAvatarUrl}
              liveBikeMapIconUrl={bikeMapIconUrl}
              liveBikeColorHex={bikeColorHex}
              publishedReferencePath={publishedReferencePathPoints}
              publishedReferenceRouteId={selectedRouteId}
              riderPreviewPosition={riderPreviewPoint}
              previewRiderAvatar={!isRecording && !!riderPreviewPoint}
              center={mapCenter}
              zoom={18}
              flyToWhenReady={!isRecording ? mapBootstrapPos : null}
              flyToBump={mapFlyBump}
              squadPeerMarkers={isRecording ? squadPeerMarkers : []}
            />
          </div>

          <div className="absolute top-3 right-3 z-[1110] flex max-w-[calc(100%-1.5rem)] flex-wrap items-start justify-end gap-2 pointer-events-none">
            {!isRecording && (
              <button
                ref={centerMapButtonRef}
                type="button"
                onClick={() => {
                  const btn = centerMapButtonRef.current
                  if (btn) {
                    void animate(btn, {
                      scale: [1, 0.93, 1.04, 1],
                      duration: 480,
                      ease: 'outCubic',
                    })
                  }
                  void refreshMapBootstrapLocation()
                }}
                title="Centrar en mi GPS"
                aria-label="Centrar mapa en mi GPS"
                className="pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-gdh-card/95 text-gdh-brand-highlight shadow-lg hover:bg-white/10 disabled:pointer-events-none disabled:opacity-40"
                style={{ willChange: 'transform, opacity' }}
              >
                <Crosshair size={20} aria-hidden strokeWidth={2} />
              </button>
            )}
          </div>

          {!isRecording && selectedRouteId && !recordingUiModalOpen ? (
            <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-[1110]">
              <GpsWeakSignalHint accuracyM={mapBootstrapAccuracy} />
            </div>
          ) : null}
        </div>

        {!isRecording && !recordingUiModalOpen ? (
          <BackgroundRideHint className="mx-3 mb-2 max-h-[28vh] shrink-0 overflow-y-auto" />
        ) : null}

        <RecordingControlsBar
          hidden={recordingUiModalOpen}
          docked
          isRecording={isRecording}
          isPaused={isPaused}
          armCountdown={armCountdown}
          startingArm={startingArm}
          selectedRouteId={selectedRouteId}
          checkingPosition={checkingPosition}
          distanceToStartM={distanceToStartM}
          proximityStartM={ROUTE_ATTEMPT_ARM_MAX_DISTANCE_M}
          onStart={() => {
            void handleStart()
          }}
          onPauseResume={handlePauseResume}
          onStop={handleStop}
        />

        {isRecording && user && (
          <RecordingStatsPanel
            points={points}
            elapsedTime={elapsedTime}
            currentSpeed={currentSpeed}
            maxSessionSpeedMps={maxSessionSpeedMps}
            currentAccuracy={currentAccuracy}
            user={user}
            mapAvatarUrl={mapAvatarUrl}
            isPaused={isPaused}
            awaitingStartGate={awaitingStartGate}
            finishCrossed={finishCrossed}
            clipCount={goPro.clipCount}
            controlsDocked
          />
        )}

      <EntryChoiceModal
        open={entryChoiceModalOpen}
        onClose={() => setEntryChoiceModalOpen(false)}
        onNuevaRutaLibre={() => { setEntryChoiceModalOpen(false); void handleNuevaRutaLibre() }}
        onNewRoute={() => { setEntryChoiceModalOpen(false); setNewRouteDraftName(routeName); setNewRouteDraftDescription(routeDescription); setCreateRouteModalOpen(true) }}
        onSelectExisting={() => { setEntryChoiceModalOpen(false); setRouteSetupExistingOnly(true); setRouteSetupOpen(true) }}
        onOpenSquad={() => { setEntryChoiceModalOpen(false); setSquadLobbyOpen(true) }}
      />

      <SquadPauseIndicator
        squadStatus={squadSession.sessionStatus}
        isInSquad={squadSession.isInSquad}
        isHost={squadSession.isHost}
      />

      {goproProgress &&
        (() => {
          const pct =
            goproProgress.total > 0
              ? Math.min(100, Math.max(0, Math.round((goproProgress.current / goproProgress.total) * 100)))
              : null
          const isBytes = goproProgress.unit === 'bytes'
          const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1)
          return (
            <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[1096] rounded-xl border border-white/10 bg-gdh-card/95 px-4 py-2 shadow-xl backdrop-blur-md">
              <p className="text-xs text-slate-300">
                {goproProgress.phase === 'download' && 'Descargando vídeo…'}
                {goproProgress.phase === 'save' && 'Guardando vídeo…'}
                {goproProgress.phase === 'upload' && 'Subiendo vídeo…'}
                {isBytes && goproProgress.total > 0 && (
                  <span className="ml-2 font-mono tabular-nums text-gdh-brand-highlight">
                    {mb(goproProgress.current)} / {mb(goproProgress.total)} MB
                    {pct != null ? ` · ${pct}%` : ''}
                  </span>
                )}
                {!isBytes && goproProgress.total > 0 && (
                  <span className="ml-2 font-mono tabular-nums text-gdh-brand-highlight">
                    {goproProgress.current}/{goproProgress.total}
                  </span>
                )}
              </p>
              {pct != null && (
                <div className="mt-1.5 h-1 w-48 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gdh-brand-highlight transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
            </div>
          )
        })()}

      <SquadLobbyModal
        open={squadLobbyOpen}
        onClose={() => setSquadLobbyOpen(false)}
        overlayZIndex={DASHBOARD_BOTTOM_NAV_Z_INDEX + 20}
        lobby={squadSession.lobby}
        loading={squadSession.loading}
        error={squadSession.error}
        isInSquad={squadSession.isInSquad}
        initialJoinCode={squadCodeFromUrl}
        qrValue={squadSession.qrValue}
        pendingSync={squadSession.pendingSync}
        routeLabel={squadSession.offlineRouteName}
        hostLabel={squadSession.offlineHostName}
        departLabel={
          squadSession.offlineDepartMs
            ? new Date(squadSession.offlineDepartMs).toLocaleString()
            : null
        }
        onCreate={async () => {
          await squadSession.createSession()
          toast.success('Squad creado', 'Muestra el QR. Sin señal queda en este teléfono y se publica al volver la red.')
        }}
        onJoin={async (code) => {
          await squadSession.joinSession(code)
          toast.success('Te uniste al squad', code)
        }}
        onScanPayload={async (raw) => {
          const code = await squadSession.adoptScan(raw)
          toast.success('Te uniste al squad', code ?? '')
        }}
        onLeave={() => {
          squadSession.leaveSession()
          setSquadLobbyOpen(false)
        }}
        onKickMember={async (userId) => {
          await squadSession.kickMember(userId)
          toast.success('Miembro expulsado', 'Se eliminó del squad.')
        }}
        isHost={squadSession.isHost}
        currentUserId={user?.id ?? null}
      />

      <GoProPickerModal
        open={goproPickerOpen}
        overlayZIndex={DASHBOARD_BOTTOM_NAV_Z_INDEX + 20}
        state={goPro.state}
        devices={goPro.devices}
        device={goPro.device}
        error={goPro.error}
        busy={goPro.busy}
        mockEnabled={goPro.mockEnabled}
        encoding={goPro.encoding}
        onClose={() => setGoproPickerOpen(false)}
        onScan={() => {
          void goPro.scan()
        }}
        onConnect={(id) => {
          void goPro.connect(id).then((ok) => {
            if (!ok) return
            toast.success('GoPro lista', 'El vídeo se sincronizará con el GPS.')
            setGoproPickerOpen(false)
          })
        }}
        onDisconnect={() => {
          void goPro.disconnect()
        }}
        onEnableMock={() => {
          void goPro.enableMock()
        }}
        onDisableMock={() => {
          void goPro.disableMock()
        }}
        onContinueWithoutCamera={() => setGoproPickerOpen(false)}
      />

      <RouteSetupPanel
        open={routeSetupOpen}
        existingOnly={routeSetupExistingOnly}
        onClose={() => { setRouteSetupOpen(false); setRouteSetupExistingOnly(false) }}
        recordingPickQuery={recordingPickQuery}
        onRecordingPickQueryChange={setRecordingPickQuery}
        routesLoading={routesLoading}
        recordingPickList={recordingPickList}
        onPickRoute={(r) => { void pickRecordingRoute(r) }}
        recordingSearchBusy={recordingSearchBusy}
        selectedRouteForPreview={selectedRouteForPreview}
        distanceToStartM={distanceToStartM}
        checkingPosition={checkingPosition}
        onRefreshDistance={() => { void refreshDistanceToSelectedRoute() }}
        onNuevaRutaLibre={() => void handleNuevaRutaLibre()}
        onCreateRoute={() => { setNewRouteDraftName(routeName); setNewRouteDraftDescription(routeDescription); setCreateRouteModalOpen(true) }}
        onLoadOsmWays={() => void loadOsmWaysForMapArea()}
        osmMapLoading={osmMapLoading}
        osmMapError={osmMapError}
        mapBootstrapPos={mapBootstrapPos}
        onDownloadOfflineTiles={() => void downloadOfflineTilesForCurrentArea()}
        tileDownloadBusy={tileDownloadBusy}
        tileDownloadProgress={tileDownloadProgress}
        offlineTileRegionsCount={offlineTileRegionsCount}
      />

      <CreateRouteModal
        open={createRouteModalOpen}
        onClose={() => setCreateRouteModalOpen(false)}
        name={newRouteDraftName}
        onNameChange={(value) => {
          setNewRouteDraftName(value)
          setNewRouteNameError(null)
        }}
        nameError={newRouteNameError}
        checkingName={checkingRouteName}
        description={newRouteDraftDescription}
        onDescriptionChange={setNewRouteDraftDescription}
        onCreate={() => { void handleCreateNewRouteDraft() }}
      />

      <RouteSetupPanel
        open={routeSetupOpen}
        existingOnly={routeSetupExistingOnly}
        onClose={() => { setRouteSetupOpen(false); setRouteSetupExistingOnly(false) }}
        recordingPickQuery={recordingPickQuery}
        onRecordingPickQueryChange={setRecordingPickQuery}
        routesLoading={routesLoading}
        recordingPickList={recordingPickList}
        onPickRoute={(r) => { void pickRecordingRoute(r) }}
        recordingSearchBusy={recordingSearchBusy}
        selectedRouteForPreview={selectedRouteForPreview}
        distanceToStartM={distanceToStartM}
        checkingPosition={checkingPosition}
        onRefreshDistance={() => { void refreshDistanceToSelectedRoute() }}
        onNuevaRutaLibre={() => void handleNuevaRutaLibre()}
        onCreateRoute={() => { setNewRouteDraftName(routeName); setNewRouteDraftDescription(routeDescription); setCreateRouteModalOpen(true) }}
        onLoadOsmWays={() => void loadOsmWaysForMapArea()}
        osmMapLoading={osmMapLoading}
        osmMapError={osmMapError}
        mapBootstrapPos={mapBootstrapPos}
        onDownloadOfflineTiles={() => void downloadOfflineTilesForCurrentArea()}
        tileDownloadBusy={tileDownloadBusy}
        tileDownloadProgress={tileDownloadProgress}
        offlineTileRegionsCount={offlineTileRegionsCount}
      />

      <RecordSaveModal
        show={showSaveModal}
        saveContext={saveContext}
        distanceM={distanceM}
        elapsedTime={elapsedTime}
        points={points}
        trackType={trackType}
        onTrackTypeChange={setTrackType}
        routeName={routeName}
        onRouteNameChange={setRouteName}
        routeDescription={routeDescription}
        onRouteDescriptionChange={setRouteDescription}
        useOsmRoadSnap={useOsmRoadSnap}
        onUseOsmRoadSnapChange={setUseOsmRoadSnap}
        useOsmTrailSnap={useOsmTrailSnap}
        onUseOsmTrailSnapChange={setUseOsmTrailSnap}
        saveError={saveError}
        isSaving={isSaving}
        onCancel={handleCancel}
        onSave={() => {
          void handleSave().catch((err) => {
            console.warn('Guardado de bajada', err)
            toast.error(
              'No se pudo confirmar',
              'La bajada sigue en el teléfono. Vuelve a intentar.',
              { duration: 8000 }
            )
            setIsSaving(false)
          })
        }}
      />
      </div>
      </DashboardPageShell>
    </MobileScreen>
  )
}
