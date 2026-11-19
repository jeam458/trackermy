/**
 * Umbrales dinámicos para la validación de cumplimiento de ruta.
 *
 * En vez de constantes estáticas (2.5 m/s, 4.0 m/s, 0.9 m/s), calculamos
 * los umbrales a partir de la distribución de velocidad del rider durante
 * el recorrido. Esto evita falsos positivos con riders lentos y falsos
 * negativos con riders rápidos.
 */

export type SpeedDistribution = {
  median: number
  p90: number
  p10: number
  max: number
  min: number
  count: number
}

/**
 * Calcula la distribución de velocidad a partir de muestras (m/s).
 * Devuelve null si hay menos de 5 muestras.
 */
export function computeSpeedDistribution(speeds: number[]): SpeedDistribution | null {
  const valid = speeds.filter((s) => Number.isFinite(s) && s >= 0)
  if (valid.length < 5) return null
  const sorted = [...valid].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 === 0
    ? (sorted[mid - 1]! + sorted[mid]!) / 2
    : sorted[mid]!
  const p10 = sorted[Math.floor(sorted.length * 0.1)]!
  const p90 = sorted[Math.floor(sorted.length * 0.9)]!
  return {
    median,
    p90,
    p10,
    max: sorted[sorted.length - 1]!,
    min: sorted[0]!,
    count: sorted.length,
  }
}

/**
 * Velocidad mínima para evaluar desalineación along-track.
 * Dinámico: 50% de la mediana del rider, con piso de 1.0 m/s.
 */
export function dynamicMisalignMinSpeed(dist: SpeedDistribution | null): number {
  if (!dist) return 2.5 // fallback estático
  return Math.max(1.0, dist.median * 0.5)
}

/**
 * Velocidad pico mínima para considerar una "caída".
 * Dinámico: 80% del percentil 90 del rider, con piso de 2.0 m/s.
 */
export function dynamicFallMinPeakSpeed(dist: SpeedDistribution | null): number {
  if (!dist) return 4.0 // fallback estático
  return Math.max(2.0, dist.p90 * 0.8)
}

/**
 * Umbral "casi parado" para detección de caída.
 * Dinámico: 50% del percentil 10 del rider, con piso de 0.5 m/s.
 */
export function dynamicFallMaxSpeed(dist: SpeedDistribution | null): number {
  if (!dist) return 0.9 // fallback estático
  return Math.max(0.5, dist.p10 * 0.5)
}

/**
 * Número de fixes consecutivos para desalineación.
 * Dinámico: escala con la tasa de fixes (más fixes = más estricto).
 * A 1 Hz: 5 fixes. A 2 Hz: 8 fixes. A 0.5 Hz: 3 fixes.
 */
export function dynamicMisalignConsecutiveFixes(fixRateHz: number): number {
  return Math.max(3, Math.round(5 * fixRateHz))
}