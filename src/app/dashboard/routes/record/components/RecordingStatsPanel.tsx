'use client'

import { Clock, TrendingUp, Navigation, Gauge, MapPin, Mountain } from 'lucide-react'
import { useMemo } from 'react'
import { formatTime, formatDistance, formatSpeed, type MapPoint } from '@/hooks/useGPSRecorder'
import { computeLiveTrackTelemetry } from '@/lib/gpsVectorPathSmooth'

export function RecordingStatsPanel({
  points,
  elapsedTime,
  currentSpeed,
  maxSessionSpeedMps,
  currentAccuracy,
  user,
  mapAvatarUrl,
  isPaused,
  awaitingStartGate,
  finishCrossed = false,
  clipCount = 0,
  controlsDocked = false,
}: {
  points: MapPoint[]
  elapsedTime: number
  currentSpeed: number | null
  maxSessionSpeedMps: number | null
  currentAccuracy: number | null
  user: { id: string; fullName: string; avatarUrl?: string } | null
  mapAvatarUrl: string | null
  isPaused: boolean
  awaitingStartGate: boolean
  finishCrossed?: boolean
  clipCount?: number
  /** Barra de controles en flujo (Grabar bajada), no fija sobre el nav. */
  controlsDocked?: boolean
}) {
  const telem = useMemo(() => computeLiveTrackTelemetry(points), [points])
  const distanceM = telem.distanceM
  const avgSpeed = elapsedTime > 0 && distanceM > 0 ? distanceM / elapsedTime : 0
  const statsBottomClass = controlsDocked
    ? 'bottom-[calc(4.35rem+env(safe-area-inset-bottom))]'
    : 'bottom-[5.1rem]'
  const gridBottomClass = controlsDocked
    ? 'bottom-[calc(3.6rem+env(safe-area-inset-bottom))] sm:bottom-[calc(3.5rem+env(safe-area-inset-bottom))]'
    : 'bottom-[4.35rem] sm:bottom-[4.25rem]'

  const gradeLabel =
    telem.gradePct == null
      ? '--'
      : `${telem.gradePct > 0 ? '+' : ''}${telem.gradePct.toFixed(1)}%`

  return (
    <>
      <div
        className={`fixed left-3 right-3 z-[1055] mx-auto flex w-[min(calc(100vw-1.5rem),100%)] items-center gap-3 rounded-2xl border border-white/10 bg-gdh-card/95 px-3 py-2.5 shadow-xl ${statsBottomClass}`}
      >
        <div className="w-10 h-10 rounded-full bg-slate-700 overflow-hidden border border-white/10 shrink-0">
          {mapAvatarUrl || user?.avatarUrl ? (
            <img src={mapAvatarUrl || user?.avatarUrl || ''} alt="" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs font-bold text-slate-400">
              {user?.fullName.slice(0, 1).toUpperCase()}
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-gdh-brand-highlight truncate">
            {isPaused
              ? 'Pausado'
              : finishCrossed
              ? 'Meta cruzada'
              : awaitingStartGate
              ? 'Validando...'
              : 'Grabando recorrido'}
          </p>
          <p className="text-[10px] text-slate-400">
            {finishCrossed
              ? 'Cronómetro detenido · GoPro sigue grabando'
              : awaitingStartGate
              ? 'Validación de velocidad en salida'
              : 'GPS vectorial · telemetría en vivo'}
            {clipCount > 0 && (
              <span className="ml-1.5 text-gdh-brand-highlight">· {clipCount} clip{clipCount > 1 ? 's' : ''}</span>
            )}
          </p>
        </div>
        <Gauge className="text-gdh-muted shrink-0" size={24} />
      </div>

      <div className={`pointer-events-none fixed left-2 right-2 z-[1060] max-h-[38vh] overflow-y-auto ${gridBottomClass}`}>
        <div className="pointer-events-auto grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 rounded-xl border border-white/10 bg-[#0d1114]/92 p-2 shadow-xl backdrop-blur-md">
          <div className="bg-slate-900/50 rounded-xl p-4 border border-slate-800">
            <div className="flex items-center gap-2 text-blue-400 mb-2">
              <Clock size={18} /><span className="text-sm">Tiempo</span>
            </div>
            <p className="text-2xl font-bold text-white font-mono tabular-nums">{formatTime(elapsedTime)}</p>
            <p className="text-[10px] text-slate-500 mt-1">h:mm:ss.mmm</p>
          </div>
          <div className="bg-slate-900/50 rounded-xl p-4 border border-slate-800">
            <div className="flex items-center gap-2 text-amber-400 mb-2">
              <TrendingUp size={18} /><span className="text-sm">Distancia</span>
            </div>
            <p className="text-2xl font-bold text-white tabular-nums">{formatDistance(distanceM)}</p>
          </div>
          <div className="bg-slate-900/50 rounded-xl p-4 border border-slate-800">
            <div className="flex items-center gap-2 text-emerald-400 mb-2">
              <Mountain size={18} /><span className="text-sm">Pendiente</span>
            </div>
            <p className="text-2xl font-bold text-white font-mono tabular-nums">{gradeLabel}</p>
            <p className="text-[10px] text-slate-500 mt-1">
              {telem.netElevM != null
                ? `Δ ${telem.netElevM > 0 ? '+' : ''}${telem.netElevM.toFixed(0)} m`
                : 'sin cota GPS'}
            </p>
          </div>
          <div className="bg-slate-900/50 rounded-xl p-4 border border-slate-800">
            <div className="flex items-center gap-2 text-green-400 mb-2">
              <Navigation size={18} /><span className="text-sm">Ahora</span>
            </div>
            <p className="text-2xl font-bold text-white tabular-nums">{currentSpeed != null ? formatSpeed(currentSpeed) : '--'}</p>
            {avgSpeed > 0 && (
              <p className="text-xs text-slate-500 mt-1" title="Distancia recorrida ÷ tiempo transcurrido">
                Media trayecto: {formatSpeed(avgSpeed)}
              </p>
            )}
          </div>
          <div className="bg-slate-900/50 rounded-xl p-4 border border-slate-800">
            <div className="flex items-center gap-2 text-gdh-brand-highlight mb-2">
              <Gauge size={18} /><span className="text-sm">Máx. pico</span>
            </div>
            <p className="text-2xl font-bold text-white">
              {maxSessionSpeedMps != null && maxSessionSpeedMps > 0 ? formatSpeed(maxSessionSpeedMps) : '--'}
            </p>
            <p className="text-[10px] text-slate-500 mt-1">GPS + tramo</p>
          </div>
          <div className="bg-slate-900/50 rounded-xl p-4 border border-slate-800">
            <div className="flex items-center gap-2 text-gdh-brand-highlight mb-2">
              <MapPin size={18} /><span className="text-sm">Puntos</span>
            </div>
            <p className="text-2xl font-bold text-white">{points.length}</p>
            {currentAccuracy && <p className="text-xs text-gray-400 mt-1">±{currentAccuracy.toFixed(1)}m</p>}
          </div>
        </div>
      </div>
    </>
  )
}
