'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Mountain, Pause, Play, Timer, Zap } from 'lucide-react'
import { APP_MAP_CANVAS_HEX } from '@/components/routes/mapTheme'
import { Map, MapControls, MapFitBounds, MapMarker, MarkerContent, MapRoute, useMap } from '@/components/ui/map'
import {
  type ReplayGpsPoint,
  interpolateReplayFrame,
  gpsTimeMsFromVideoTime,
} from '@/lib/attemptReplayGps'
import { publishPetReplayTick, publishReplayGuideSignal } from '@/lib/guide-ai/guideUiTelemetry'
import { computeReplayVerticalContext } from '@/lib/replay/replayVerticalContext'
import { enrichTerrainGridPack } from '@/lib/terrain/enrichTerrainGridPack'
import type { TerrainGridPack } from '@/lib/terrain/types'
import {
  TERRAIN_CAMERA_MODES,
  bearingAlongTrack,
  cameraViewportForMode,
  isReplayAtFinish,
  offsetLngLatAlongBearing,
  replayProgress01,
  type TerrainCameraMode,
} from '@/lib/terrain/replayCameraModes'
import { ReplayCyclistMarker } from '@/components/routes/terrain/ReplayCyclistMarker'
import { ReplayFinishConfetti } from '@/components/routes/terrain/ReplayFinishConfetti'
import { TerrainMinimalScene } from '@/components/routes/terrain/TerrainMinimalScene'
import { cn } from '@/lib/utils'

const CARTO_DARK_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'

function formatKmh(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return `${n.toFixed(1)} km/h`
}

function formatAlt(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return `${Math.round(n)} m`
}

function TerrainCameraRig({
  points,
  t0,
  tGpsMs,
  playing,
  cameraMode,
  fitDone,
  atFinish,
}: {
  points: ReplayGpsPoint[]
  t0: number
  tGpsMs: number
  playing: boolean
  cameraMode: TerrainCameraMode
  fitDone: boolean
  atFinish: boolean
}) {
  const { map, isLoaded } = useMap()
  const orbitRef = useRef(0)

  useEffect(() => {
    if (!map || !isLoaded || !fitDone) return
    const frame = interpolateReplayFrame(points, tGpsMs, t0)
    const bearing = bearingAlongTrack(points, tGpsMs, t0)
    if (playing && cameraMode === 'orbit') orbitRef.current += 0.012
    const cam = cameraViewportForMode(
      cameraMode,
      frame.lng,
      frame.lat,
      bearing,
      orbitRef.current,
      atFinish
    )
    const [centerLng, centerLat] = offsetLngLatAlongBearing(
      frame.lng,
      frame.lat,
      bearing,
      cam.offsetForwardM
    )

    map.easeTo({
      center: [centerLng, centerLat],
      bearing: cam.bearing,
      pitch: cam.pitch,
      zoom: cam.zoom,
      duration: playing ? 220 : 0,
      essential: true,
    })
  }, [map, isLoaded, fitDone, points, t0, tGpsMs, playing, cameraMode, atFinish])

  return null
}

export type AttemptReplayTerrain3DProps = {
  points: ReplayGpsPoint[]
  gridPack: TerrainGridPack
  videoUrl: string | null
  videoGpsOffsetMs: number
  riderAvatarUrl?: string | null
  riderDisplayName?: string | null
  onReady?: () => void
}

export function AttemptReplayTerrain3D({
  points,
  gridPack: gridPackIn,
  videoUrl,
  videoGpsOffsetMs,
  riderAvatarUrl,
  riderDisplayName,
  onReady,
}: AttemptReplayTerrain3DProps) {
  const gridPack = useMemo(() => enrichTerrainGridPack(gridPackIn), [gridPackIn])

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const t0 = points[0]?.t ?? 0
  const tEnd = points[points.length - 1]?.t ?? t0
  const gpsSpanSec = Math.max(0.001, (tEnd - t0) / 1000)

  const [tGpsMs, setTGpsMs] = useState(() => t0)
  const [sliderSec, setSliderSec] = useState(0)
  const [durationSec, setDurationSec] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [cameraMode, setCameraMode] = useState<TerrainCameraMode>('follow')
  const [mapFitDone, setMapFitDone] = useState(false)
  const playingRef = useRef(playing)
  playingRef.current = playing
  const gpsOnlyAnchorRef = useRef<{ wall: number; gpsMs: number } | null>(null)
  const rafGpsOnlyRef = useRef<number | null>(null)
  const lastPetTickWallRef = useRef(0)
  const readyOnceRef = useRef(false)
  const seekGuideTimerRef = useRef<number | null>(null)
  const prevPlayingForGuideRef = useRef(playing)
  const didMountGuideRef = useRef(false)

  const lineLngLat = useMemo<[number, number][]>(
    () => points.map((p) => [p.lng, p.lat] as [number, number]),
    [points]
  )

  const frame = useMemo(() => interpolateReplayFrame(points, tGpsMs, t0), [points, tGpsMs, t0])
  const riderBearing = useMemo(
    () => bearingAlongTrack(points, tGpsMs, t0),
    [points, tGpsMs, t0]
  )
  const verticalCtx = useMemo(
    () => computeReplayVerticalContext(points, tGpsMs, t0),
    [points, tGpsMs, t0]
  )
  const replayProgress = useMemo(() => replayProgress01(points, tGpsMs, t0), [points, tGpsMs, t0])
  const atFinish = isReplayAtFinish(replayProgress)
  const showConfetti = atFinish && playing
  const cyclistView = atFinish ? 'front' : 'rear'
  const markerRotation = atFinish ? riderBearing + 180 : riderBearing

  const applyVideoTime = useCallback(
    (videoSeconds: number) => {
      const tGps = gpsTimeMsFromVideoTime(t0, videoSeconds, videoGpsOffsetMs)
      setTGpsMs(tGps)
      setSliderSec(Math.max(0, videoSeconds))
    },
    [t0, videoGpsOffsetMs]
  )

  const applyGpsOnlyElapsed = useCallback(
    (elapsedSecFromStart: number) => {
      const tGps = t0 + elapsedSecFromStart * 1000
      setTGpsMs(tGps)
      setSliderSec(Math.max(0, Math.min(elapsedSecFromStart, gpsSpanSec)))
    },
    [t0, gpsSpanSec]
  )

  const flushSeekGuideSignal = useCallback(
    (sec: number) => {
      if (videoUrl) {
        const tMs = gpsTimeMsFromVideoTime(t0, sec, videoGpsOffsetMs)
        const fr = interpolateReplayFrame(points, tMs, t0)
        publishReplayGuideSignal({
          action: 'seek',
          elapsed_sec: fr.elapsedSec,
          speed_kmh: fr.speedKmh,
          altitude_m: fr.altitudeM ?? null,
          playing: playingRef.current,
        })
      } else {
        const fr = interpolateReplayFrame(points, t0 + sec * 1000, t0)
        publishReplayGuideSignal({
          action: 'seek',
          elapsed_sec: fr.elapsedSec,
          speed_kmh: fr.speedKmh,
          altitude_m: fr.altitudeM ?? null,
          playing: playingRef.current,
        })
      }
    },
    [videoUrl, t0, videoGpsOffsetMs, points]
  )

  const scheduleSeekGuideSignal = useCallback(
    (sec: number) => {
      if (seekGuideTimerRef.current != null) window.clearTimeout(seekGuideTimerRef.current)
      seekGuideTimerRef.current = window.setTimeout(() => {
        seekGuideTimerRef.current = null
        flushSeekGuideSignal(sec)
      }, 700)
    },
    [flushSeekGuideSignal]
  )

  useEffect(() => {
    return () => {
      if (seekGuideTimerRef.current != null) window.clearTimeout(seekGuideTimerRef.current)
    }
  }, [])

  const publishCoachSyncTickRef = useRef<(playingNow: boolean) => void>(() => {})
  publishCoachSyncTickRef.current = (playingNow: boolean) => {
    const vert = computeReplayVerticalContext(points, tGpsMs, t0)
    publishPetReplayTick({
      speed_kmh: frame.speedKmh,
      altitude_m: frame.altitudeM ?? null,
      elapsed_sec: frame.elapsedSec,
      playing: playingNow,
      grade_pct_est: vert.grade_pct_est,
      vertical_mode: vert.vertical_mode,
      uphill_pedaling_likely: vert.uphill_pedaling_likely,
    })
  }

  useEffect(() => {
    if (lineLngLat.length < 2) return
    const t = window.setTimeout(() => setMapFitDone(true), 400)
    return () => window.clearTimeout(t)
  }, [lineLngLat])

  useEffect(() => {
    if (!readyOnceRef.current && lineLngLat.length >= 2 && mapFitDone) {
      readyOnceRef.current = true
      onReady?.()
    }
  }, [lineLngLat.length, mapFitDone, onReady])

  useEffect(() => {
    const now = Date.now()
    if (playing) {
      if (now - lastPetTickWallRef.current < 110) return
      lastPetTickWallRef.current = now
      publishCoachSyncTickRef.current(true)
      return
    }
    publishCoachSyncTickRef.current(false)
  }, [playing, frame.elapsedSec, frame.speedKmh, frame.altitudeM, points, tGpsMs, t0])

  useEffect(() => {
    if (!playing) return
    let raf = 0
    const loop = () => {
      const now = Date.now()
      if (now - lastPetTickWallRef.current >= 95) {
        lastPetTickWallRef.current = now
        if (videoUrl) {
          const v = videoRef.current
          if (v && !v.paused) applyVideoTime(v.currentTime)
        }
        publishCoachSyncTickRef.current(true)
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playing, videoUrl, applyVideoTime])

  useEffect(() => {
    const vid = videoRef.current
    if (!vid || !videoUrl) return
    const onTime = () => applyVideoTime(vid.currentTime)
    const onMeta = () => setDurationSec(Number.isFinite(vid.duration) ? vid.duration : 0)
    const onPlay = () => setPlaying(true)
    const onPause = () => setPlaying(false)
    vid.addEventListener('timeupdate', onTime)
    vid.addEventListener('loadedmetadata', onMeta)
    vid.addEventListener('play', onPlay)
    vid.addEventListener('pause', onPause)
    onMeta()
    return () => {
      vid.removeEventListener('timeupdate', onTime)
      vid.removeEventListener('loadedmetadata', onMeta)
      vid.removeEventListener('play', onPlay)
      vid.removeEventListener('pause', onPause)
    }
  }, [videoUrl, applyVideoTime])

  useEffect(() => {
    if (videoUrl) return
    if (!playing) {
      if (rafGpsOnlyRef.current != null) cancelAnimationFrame(rafGpsOnlyRef.current)
      return
    }
    const loop = () => {
      const anchor = gpsOnlyAnchorRef.current
      if (anchor) {
        const elapsed = (performance.now() - anchor.wall) / 1000
        let nextSec = (anchor.gpsMs - t0) / 1000 + elapsed
        if (nextSec >= gpsSpanSec) {
          nextSec = gpsSpanSec
          setPlaying(false)
          gpsOnlyAnchorRef.current = null
        }
        applyGpsOnlyElapsed(nextSec)
      }
      rafGpsOnlyRef.current = requestAnimationFrame(loop)
    }
    rafGpsOnlyRef.current = requestAnimationFrame(loop)
    return () => {
      if (rafGpsOnlyRef.current != null) cancelAnimationFrame(rafGpsOnlyRef.current)
    }
  }, [playing, videoUrl, t0, gpsSpanSec, applyGpsOnlyElapsed])

  useEffect(() => {
    if (!didMountGuideRef.current) {
      didMountGuideRef.current = true
      prevPlayingForGuideRef.current = playing
      return
    }
    if (prevPlayingForGuideRef.current === playing) return
    prevPlayingForGuideRef.current = playing
    publishReplayGuideSignal({
      action: playing ? 'play' : 'pause',
      elapsed_sec: frame.elapsedSec,
      speed_kmh: frame.speedKmh,
      altitude_m: frame.altitudeM ?? null,
      playing,
    })
  }, [playing, frame.elapsedSec, frame.speedKmh, frame.altitudeM])

  const maxSlider = videoUrl ? Math.max(durationSec, 0.01) : gpsSpanSec

  const togglePlay = () => {
    if (videoUrl) {
      const v = videoRef.current
      if (!v) return
      if (v.paused) void v.play()
      else v.pause()
      return
    }
    if (playing) {
      setPlaying(false)
      gpsOnlyAnchorRef.current = null
      return
    }
    gpsOnlyAnchorRef.current = { wall: performance.now(), gpsMs: t0 + sliderSec * 1000 }
    setPlaying(true)
  }

  const mapCenter = lineLngLat[0] ?? [0, 0]
  const contourCount = gridPack.contourGeoJson?.features.length ?? 0

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {TERRAIN_CAMERA_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setCameraMode(m.id)}
            className={cn(
              'rounded-lg border px-3 py-1.5 text-[11px] font-medium transition-colors',
              cameraMode === m.id
                ? 'border-gdh-brand/50 bg-gdh-brand/20 text-gdh-brand-highlight'
                : 'border-white/10 text-slate-400 hover:text-slate-200'
            )}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div
        className="relative h-[min(56vh,480px)] w-full overflow-hidden rounded-xl border border-white/10"
        style={{ background: APP_MAP_CANVAS_HEX }}
      >
        <Map
          className="map-dark-ui map-terrain-replay h-full min-h-[300px] w-full"
          theme="dark"
          forceStyle={CARTO_DARK_STYLE}
          center={mapCenter}
          zoom={14}
          pitch={58}
          bearing={0}
        >
          <MapFitBounds
            lngLats={lineLngLat}
            maxZoom={15.5}
            padding={56}
            enabled={lineLngLat.length >= 2}
          />
          <TerrainMinimalScene contourGeoJson={gridPack.contourGeoJson} />
          <TerrainCameraRig
            points={points}
            t0={t0}
            tGpsMs={tGpsMs}
            playing={playing}
            cameraMode={cameraMode}
            fitDone={mapFitDone}
            atFinish={atFinish}
          />
          <MapRoute
            id="terrain-replay-track"
            coordinates={lineLngLat}
            color="#fbbf24"
            width={4}
            opacity={0.92}
          />
          <MapControls position="bottom-right" showZoom showCompass showLocate={false} showFullscreen />
          <MapMarker
            longitude={frame.lng}
            latitude={frame.lat}
            anchor="bottom"
            offset={[0, 0]}
            rotation={markerRotation}
            rotationAlignment="map"
            pitchAlignment="viewport"
          >
            <MarkerContent>
              <ReplayCyclistMarker
                playing={playing}
                viewAngle={cyclistView}
                gradePct={verticalCtx.grade_pct_est}
                avatarUrl={riderAvatarUrl}
                displayName={riderDisplayName}
              />
            </MarkerContent>
          </MapMarker>
        </Map>

        <ReplayFinishConfetti active={showConfetti} />

        <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1.5 rounded-lg border border-white/10 bg-slate-950/85 px-2.5 py-2 text-[11px] text-slate-200 backdrop-blur-sm">
          <span className="flex items-center gap-1.5 font-mono tabular-nums">
            <Timer size={12} className="text-slate-400" aria-hidden />
            T+{Math.floor(frame.elapsedSec / 60)}:{String(Math.floor(frame.elapsedSec % 60)).padStart(2, '0')}
          </span>
          <span className="flex items-center gap-1.5 font-mono tabular-nums">
            <Zap size={12} className="text-amber-400/90" aria-hidden />
            {formatKmh(frame.speedKmh)}
          </span>
          <span className="flex items-center gap-1.5 font-mono tabular-nums">
            <Mountain size={12} className="text-sky-400/90" aria-hidden />
            {formatAlt(frame.altitudeM)}
          </span>
        </div>

      </div>

      {videoUrl ? (
        <video ref={videoRef} src={videoUrl} playsInline preload="metadata" className="hidden" />
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-gdh-brand text-white"
          aria-label={playing ? 'Pausa' : 'Play'}
        >
          {playing ? <Pause size={22} /> : <Play size={22} className="ml-0.5" />}
        </button>
        <input
          type="range"
          min={0}
          max={maxSlider}
          step={0.05}
          value={Math.min(sliderSec, maxSlider)}
          onChange={(e) => {
            const s = Number(e.target.value)
            if (videoUrl && videoRef.current) {
              videoRef.current.currentTime = s
              applyVideoTime(s)
            } else {
              setPlaying(false)
              gpsOnlyAnchorRef.current = null
              applyGpsOnlyElapsed(s)
            }
            scheduleSeekGuideSignal(s)
          }}
          className="min-w-[120px] flex-1 accent-[var(--gdh-brand)]"
        />
        <span className="font-mono text-xs text-slate-400 tabular-nums">
          T+{Math.floor(frame.elapsedSec / 60)}:{String(Math.floor(frame.elapsedSec % 60)).padStart(2, '0')}
        </span>
      </div>

      <p className="text-[11px] text-slate-500">
        Vista topográfica 3D · {contourCount} curvas cada {gridPack.contourIntervalM ?? '—'} m · elevación{' '}
        {Math.round(gridPack.elevationMinM)}–{Math.round(gridPack.elevationMaxM)} m · cuadrícula{' '}
        {gridPack.gridWidth}×{gridPack.gridHeight} (cache BD). Pulsa play para escuchar al coach en el recorrido.
      </p>
    </div>
  )
}