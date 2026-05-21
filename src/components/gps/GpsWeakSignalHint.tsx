'use client'

import { GPS_WEAK_SIGNAL_ACCURACY_M } from '@/lib/gpsQualityConstants'

export function GpsWeakSignalHint({
  accuracyM,
  className = '',
}: {
  accuracyM: number | null
  className?: string
}) {
  if (accuracyM == null || accuracyM <= GPS_WEAK_SIGNAL_ACCURACY_M) return null

  return (
    <p
      className={`rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100 ${className}`}
      role="status"
    >
      Señal GPS débil (±{Math.round(accuracyM)} m). Espera unos segundos al aire libre para mejor
      precisión.
    </p>
  )
}
