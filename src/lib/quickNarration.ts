/**
 * Genera un texto narrativo rápido estilo Strava a partir de los datos de una attempt.
 * Usa la información del AttemptRow de la BD (distancia, tiempo, velocidades, puntuación).
 * 
 * @param attempt Datos básicos de la attempt desde la BD.
 * @param maxSpeedKmh Velocidad máxima calculada (km/h). Si es null, se omite.
 * @returns Cadena de texto lista para compartir.
 */
export function quickNarration(
  attempt: {
    id: string
    total_time: number
    distance: number
    max_speed: number | null
    avg_speed: number | null
    overall_score: number | null
  },
  maxSpeedKmh?: number
): string {
  const km = (attempt.distance / 1000).toFixed(1)
  const mins = Math.floor(attempt.total_time / 60)
  const secs = attempt.total_time % 60
  const timeStr = `${mins}:${secs < 10 ? '0' : ''}${secs}`
  const speedPart = maxSpeedKmh != null ? ` – **${maxSpeedKmh.toFixed(0)} km/h** máx` : ''
  const scorePart = attempt.overall_score != null ? ` – ${attempt.overall_score}/100` : ''

  return `🚴‍♂️ **${km} km** en **${timeStr}**${speedPart}${scorePart} #BLU3 #Ride`
}