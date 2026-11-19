'use client'

import { motion } from 'framer-motion'
import { GPS_WEAK_SIGNAL_ACCURACY_M } from '@/lib/gpsQualityConstants'
import {
  ROUTE_ATTEMPT_OFF_ROUTE_CONSECUTIVE_FIXES,
} from '@/lib/routeAttemptConstants'
import type { RouteCheckpointLiveStatus } from '@/lib/routeCheckpoints'
import { effectiveGateRadiusM } from '@/lib/routeAttemptValidation'

function formatEta(sec: number | null): string {
  if (sec == null || !Number.isFinite(sec)) return '—'
  if (sec < 60) return `${Math.max(1, Math.round(sec))} s`
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

type Props = {
  visible: boolean
  awaitingStartGate: boolean
  distanceMetersToStart: number | null
  routeAttemptOffRoute: boolean
  stopGateError: string | null
  distanceMetersToEnd: number | null
  startEndRadiusM: number
  maxOffRouteM: number
  gpsAccuracyM: number | null
  checkpointStatus?: RouteCheckpointLiveStatus | null
}

export function RecordExistingRouteStatus({
  visible,
  awaitingStartGate,
  distanceMetersToStart,
  routeAttemptOffRoute,
  stopGateError,
  distanceMetersToEnd,
  startEndRadiusM,
  maxOffRouteM,
  gpsAccuracyM,
  checkpointStatus = null,
}: Props) {
  if (!visible) return null

  const weakSignal =
    gpsAccuracyM != null && gpsAccuracyM > GPS_WEAK_SIGNAL_ACCURACY_M
  const gateRadiusM = Math.round(effectiveGateRadiusM(gpsAccuracyM, startEndRadiusM))

  return (
    <motion.div className="absolute left-3 right-3 top-16 z-[1090] max-h-[38vh] space-y-2 overflow-y-auto sm:top-20">
      {weakSignal && (
        <motion.div className="rounded-xl border border-amber-500/35 bg-amber-500/12 p-3 text-sm text-amber-100 shadow-lg backdrop-blur-sm">
          <p className="font-semibold text-white">Señal GPS débil</p>
          <p className="mt-0.5 text-amber-100/90">
            Precisión ±{Math.round(gpsAccuracyM)} m. Espera unos segundos al aire libre; la distancia
            al partidor usa tu posición real.
          </p>
        </motion.div>
      )}
      {awaitingStartGate && (
        <div className="bg-gdh-sun/15 border border-gdh-sun/35 rounded-xl p-3 text-sm text-gdh-sun shadow-lg backdrop-blur-sm">
          <p className="font-semibold text-white">Línea de salida</p>
          <p>
            El cronómetro empieza al estar a ≤ {gateRadiusM} m del inicio <strong>y al detectar
            movimiento</strong> (radio base {startEndRadiusM} m, ajustado por precisión GPS). Si ya
            estás en la zona, empuja para arrancar.
            {distanceMetersToStart != null && (
              <>
                {' '}
                Distancia a la salida: <strong>{Math.round(distanceMetersToStart)} m</strong>
              </>
            )}
          </p>
        </div>
      )}
      {routeAttemptOffRoute && !awaitingStartGate && (
        <div className="bg-red-500/15 border border-red-500/40 rounded-xl p-3 text-sm text-red-200 shadow-lg backdrop-blur-sm">
          <strong>Fuera de ruta:</strong> te alejaste más de {maxOffRouteM} m del trazado publicado
          durante {ROUTE_ATTEMPT_OFF_ROUTE_CONSECUTIVE_FIXES} lecturas seguidas. No podrás guardar
          este intento.
        </div>
      )}
      {stopGateError && (
        <div className="bg-amber-500/15 border border-amber-500/35 rounded-xl p-3 text-sm text-amber-100 shadow-lg backdrop-blur-sm">
          {stopGateError}
        </div>
      )}
      {!awaitingStartGate && checkpointStatus && checkpointStatus.total > 0 && (
        <div className="rounded-xl border border-sky-500/35 bg-sky-500/12 p-3 text-sm text-sky-50 shadow-lg backdrop-blur-sm">
          <p className="font-semibold text-white">
            Controles {checkpointStatus.crossedCount}/{checkpointStatus.total}
            {checkpointStatus.nextLabel ? ` · siguiente ${checkpointStatus.nextLabel}` : ' · listo para meta'}
          </p>
          <p className="mt-0.5 text-sky-100/90">
            ETA al CP: {formatEta(checkpointStatus.etaNextSec)}
            {checkpointStatus.distanceToNextM != null && (
              <> · ~{Math.round(checkpointStatus.distanceToNextM)} m</>
            )}
            {' · '}
            ETA meta: {formatEta(checkpointStatus.etaFinishSec)}
          </p>
          {checkpointStatus.tipEs && (
            <p className="mt-1 text-xs text-sky-100/85">{checkpointStatus.tipEs}</p>
          )}
        </div>
      )}
      {!awaitingStartGate && distanceMetersToEnd != null && (
        <p className="px-1 text-xs text-slate-300 drop-shadow">
          Dist. a la meta: {Math.round(distanceMetersToEnd)} m (detén a ≤{gateRadiusM} m)
          {checkpointStatus && !checkpointStatus.readyForFinish
            ? ' · pasa más controles del trazado'
            : ''}
        </p>
      )}
    </motion.div>
  )
}
