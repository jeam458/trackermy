import {
  ROUTE_ATTEMPT_ARM_MAX_DISTANCE_CEILING_M,
  ROUTE_ATTEMPT_ARM_MAX_DISTANCE_M,
} from '@/lib/routeAttemptConstants'

/**
 * Zona de armado (Iniciar / Play GoPro) según precisión GPS.
 * Con ±25–35 m de error, un rider “en el partidor” no debe quedar bloqueado.
 */
export function effectiveArmMaxDistanceM(accuracyM: number | null | undefined): number {
  const base = ROUTE_ATTEMPT_ARM_MAX_DISTANCE_M
  if (accuracyM == null || !Number.isFinite(accuracyM) || accuracyM <= 0) {
    return base
  }
  const inflated = base + 1.15 * Math.min(accuracyM, 40)
  return Math.min(ROUTE_ATTEMPT_ARM_MAX_DISTANCE_CEILING_M, Math.max(base, inflated))
}

/**
 * ¿Puede armar? Usa cota optimista: dist − k·accuracy (el rider puede estar más cerca
 * de lo que dice el fix).
 */
export function isCloseEnoughToArmStart(
  distanceToStartM: number | null | undefined,
  accuracyM: number | null | undefined
): { ok: boolean; armMaxM: number; optimisticDistM: number | null } {
  const armMaxM = effectiveArmMaxDistanceM(accuracyM)
  if (distanceToStartM == null || !Number.isFinite(distanceToStartM)) {
    return { ok: false, armMaxM, optimisticDistM: null }
  }
  const acc = accuracyM != null && Number.isFinite(accuracyM) && accuracyM > 0 ? accuracyM : 12
  const optimisticDistM = Math.max(0, distanceToStartM - 0.85 * acc)
  const ok = optimisticDistM <= armMaxM || distanceToStartM <= armMaxM
  return { ok, armMaxM, optimisticDistM }
}
