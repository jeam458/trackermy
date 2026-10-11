/**
 * Duración de bajada/intento: horas : minutos : segundos . milisegundos.
 * Siempre muestra H:MM:SS.mmm para que `0:07:45.123` no se confunda con “7 horas”.
 */
export function formatRideDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00:00.000'
  const msTotal = Math.round(totalSeconds * 1000)
  const hours = Math.floor(msTotal / 3_600_000)
  const mins = Math.floor((msTotal % 3_600_000) / 60_000)
  const secs = Math.floor((msTotal % 60_000) / 1000)
  const ms = msTotal % 1000
  return `${hours}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${ms
    .toString()
    .padStart(3, '0')}`
}

/** Alias histórico usado en grabación / rankings. */
export const formatTime = formatRideDuration
