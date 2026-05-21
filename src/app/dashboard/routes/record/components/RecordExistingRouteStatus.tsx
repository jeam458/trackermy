'use client'

import { motion } from 'framer-motion'
import { GPS_WEAK_SIGNAL_ACCURACY_M } from '@/lib/gpsQualityConstants'
import {
  ROUTE_ATTEMPT_OFF_ROUTE_CONSECUTIVE_FIXES,
} from '@/lib/routeAttemptConstants'
import { effectiveGateRadiusM } from '@/lib/routeAttemptValidation'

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
            El cronómetro empieza al estar a ≤ {gateRadiusM} m del inicio (radio base {startEndRadiusM}{' '}
            m, ajustado por precisión GPS).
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
      {!awaitingStartGate && distanceMetersToEnd != null && (
        <p className="px-1 text-xs text-slate-300 drop-shadow">
          Dist. a la meta: {Math.round(distanceMetersToEnd)} m (detén a ≤{gateRadiusM} m)
        </p>
      )}
    </motion.div>
  )
}
