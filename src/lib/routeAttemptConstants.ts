/**
 * Reglas de validación al recorrer una ruta publicada.
 *
 * Referencias (map-matching / GPS móvil):
 * - Newson & Krumm (2009): HMM para map-matching (emisión ~ σ de error GPS).
 * - CE95 típico en exterior: ~5–15 m; en bosque/urbano: 15–35 m.
 *
 * Principio: partida/meta y “fuera de ruta” usan siempre el **fix GPS crudo**
 * (no el punto proyectado en mapa). Kalman/HMM en vivo solo mejoran visualización
 * y trazo guardado; no relajan las comprobaciones de integridad.
 */

/** Radio base partida/meta (cronómetro y detener). Se amplía con `accuracy` vía `effectiveGateRadiusM`. */
export const ROUTE_ATTEMPT_START_END_RADIUS_M = 15

/** Tope de radio efectivo partida/meta con GPS muy impreciso. */
export const ROUTE_ATTEMPT_START_END_RADIUS_MAX_M = 32

/** Máximo para pulsar «Iniciar ruta» / armar grabación (acercarse al partidor). */
export const ROUTE_ATTEMPT_ARM_MAX_DISTANCE_M = 45

/**
 * Distancia perpendicular máxima a la polilínea publicada (fix crudo).
 * Por debajo de esto se considera “en ruta”.
 */
export const ROUTE_ATTEMPT_MAX_OFF_ROUTE_M = 55

/** Tope de umbral fuera de ruta si la precisión reportada es mala. */
export const ROUTE_ATTEMPT_MAX_OFF_ROUTE_CEILING_M = 90

/** Fixes consecutivos fuera de umbral antes de marcar intento inválido (~4 s a 1 Hz). */
export const ROUTE_ATTEMPT_OFF_ROUTE_CONSECUTIVE_FIXES = 4

/** Progreso mínimo sobre la polilínea para auto-detener al cruzar la meta. */
export const ROUTE_ATTEMPT_MIN_PATH_PROGRESS_FOR_FINISH = 0.86

/** Progreso mínimo (arco acumulado / longitud ruta) para permitir guardar el intento. */
export const ROUTE_ATTEMPT_MIN_PATH_PROGRESS_TO_SAVE = 0.72
