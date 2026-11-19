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
 *
 * Armado / cronómetro: el radio de incertidumbre del GPS se usa para NO bloquear
 * al rider ni inventar tiempos (lookback acotado; cruce ≥ momento de armar).
 */

/** Radio base partida/meta (cronómetro y detener). Se amplía con `accuracy` vía `effectiveGateRadiusM`. */
export const ROUTE_ATTEMPT_START_END_RADIUS_M = 15

/** Tope de radio efectivo partida/meta con GPS muy impreciso. */
export const ROUTE_ATTEMPT_START_END_RADIUS_MAX_M = 40

/**
 * Máximo “nominal” para pulsar Iniciar / Play GoPro cerca del partidor.
 * Se amplía con la precisión reportada (`effectiveArmMaxDistanceM`).
 */
export const ROUTE_ATTEMPT_ARM_MAX_DISTANCE_M = 55

/** Tope absoluto de zona de armado aunque el GPS reporte ±40 m. */
export const ROUTE_ATTEMPT_ARM_MAX_DISTANCE_CEILING_M = 85

/**
 * Distancia perpendicular máxima a la polilínea publicada (fix crudo).
 * Por debajo de esto se considera “en ruta”.
 */
export const ROUTE_ATTEMPT_MAX_OFF_ROUTE_M = 55

/** Tope de umbral fuera de ruta si la precisión reportada es mala. */
export const ROUTE_ATTEMPT_MAX_OFF_ROUTE_CEILING_M = 90

/** Fixes consecutivos fuera de umbral antes de marcar intento inválido (~4 s a 1 Hz). */
export const ROUTE_ATTEMPT_OFF_ROUTE_CONSECUTIVE_FIXES = 4

/** Retroceso máximo (m) del arco antes de marcar backtracking. */
export const ROUTE_ATTEMPT_BACKTRACK_MAX_M = 200

/** Bins saltados consecutivos antes de marcar atajo. */
export const ROUTE_ATTEMPT_SKIPPED_BINS_CONSECUTIVE = 2

/** Velocidad máxima razonable en MTB (m/s) para validación de plausibilidad. */
export const ROUTE_ATTEMPT_MAX_PLAUSIBLE_SPEED_MPS = 20

/** Precisión GPS media máxima (m) para considerar el intento fiable. */
export const ROUTE_ATTEMPT_MAX_AVG_ACCURACY_M = 35

/** Factor de inflado del umbral off-route por velocidad (m por m/s). */
export const ROUTE_ATTEMPT_OFF_ROUTE_SPEED_FACTOR = 0.5

/** Tiempo mínimo entre CPs consecutivos (ms) para evitar trampa de velocidad. */
export const ROUTE_ATTEMPT_CP_MIN_TIME_MS = 5000

/** Diferencia máxima de distancia recorrida vs ruta publicada para no marcar atajo (%). */
export const ROUTE_ATTEMPT_SHORTCUT_DISTANCE_RATIO = 0.85

/** Progreso mínimo sobre la polilínea para auto-detener al cruzar la meta. */
export const ROUTE_ATTEMPT_MIN_PATH_PROGRESS_FOR_FINISH = 0.86

/** Progreso mínimo (arco acumulado / longitud ruta) para permitir guardar el intento. */
export const ROUTE_ATTEMPT_MIN_PATH_PROGRESS_TO_SAVE = 0.72

/**
 * Lookback máximo al estimar cruce de salida si el primer fix ya está dentro del radio.
 * Evita regalar segundos (extrapolación agresiva) o castigar por ruido GPS.
 * Solo se aplica cuando el rider venía rodando (velocidad confirmada).
 */
export const ROUTE_ATTEMPT_FAIR_START_LOOKBACK_MAX_SEC = 2.5

/**
 * Factores para el umbral DINÁMICO de movimiento en el gate de salida.
 * El umbral real se calcula en runtime a partir del ruido GPS medido
 * y la velocidad reciente del rider. Estos son factores de la fórmula.
 */
/** Piso absoluto de velocidad para considerar movimiento (m/s). ~1 km/h. */
export const ROUTE_ATTEMPT_START_MOTION_MIN_SPEED_ABSOLUTE_MPS = 0.3
/** Factor sobre el ruido GPS medido para el umbral de movimiento. */
export const ROUTE_ATTEMPT_START_MOTION_NOISE_MARGIN_FACTOR = 1.3
/** Factor sobre el ruido para considerar "ya rodando" en el primer fix. */
export const ROUTE_ATTEMPT_START_MOTION_ROLLING_FACTOR = 1.5
/** Velocidad mínima absoluta para considerar "ya rodando" (m/s). */
export const ROUTE_ATTEMPT_START_MOTION_ROLLING_MIN_MPS = 2.0
/** Factor de la velocidad reciente del rider para el umbral. */
export const ROUTE_ATTEMPT_START_MOTION_RIDER_BASELINE_FACTOR = 0.3
/** Ventana temporal (ms) de datos GPS para confirmar movimiento. */
export const ROUTE_ATTEMPT_START_MOTION_CONFIRMATION_WINDOW_MS = 2000
/** Umbral de cambio de rumbo (°) para considerar dirección consistente. */
export const ROUTE_ATTEMPT_START_MOTION_DIRECTION_CONSISTENCY_DEG = 45
/** Bonus de umbral cuando la dirección es consistente (multiplicador). */
export const ROUTE_ATTEMPT_START_MOTION_DIRECTION_BONUS_FACTOR = 0.8

/**
 * Lookahead máximo al estimar cruce de meta (si el fix aún no llegó al radio o ya está dentro).
 * Misma filosofía que la salida: precisión de milisegundos sin inventar tramos largos.
 * También tope del cierre predictivo por vector (ETA = dist/v ≤ este valor).
 */
export const ROUTE_ATTEMPT_FAIR_FINISH_LOOKAHEAD_MAX_SEC = 2.5

/** Velocidad mínima para cerrar por ETA predictivo (evita “arrastre” tras caída). */
export const ROUTE_ATTEMPT_PREDICTIVE_FINISH_MIN_SPEED_MPS = 1.6

/**
 * Caída: el rider iba a ≥ este pico reciente y luego se queda casi parado
 * varios fixes seguidos (fuera de la zona de meta).
 */
export const ROUTE_ATTEMPT_FALL_MIN_PEAK_SPEED_MPS = 4.0

/** Umbral “casi parado” tras un pico (≈ 3.2 km/h). */
export const ROUTE_ATTEMPT_FALL_MAX_SPEED_MPS = 0.9

/** Fixes bajos consecutivos antes de declarar caída (~3 s a 1 Hz). */
export const ROUTE_ATTEMPT_FALL_CONSECUTIVE_LOW_FIXES = 3

/**
 * Dentro de radio×factor no se declara caída: prioriza finish por vector/radio.
 */
export const ROUTE_ATTEMPT_FALL_NEAR_FINISH_RADIUS_FACTOR = 2.75

/**
 * Validación vectorial a lo largo de toda la polilínea (inicio → meta).
 * Bins de arco: un fix dentro del corredor marca el tramo como visitado.
 */
export const ROUTE_ATTEMPT_COVERAGE_BIN_M = 30

/** Δarco máximo entre fixes consecutivos sin contar salto ilegal (~atajo / teleport). */
export const ROUTE_ATTEMPT_MAX_ARCLENGTH_JUMP_M = 100

/** Fixes con salto ilegal seguidos antes de abortar como fuera de ruta. */
export const ROUTE_ATTEMPT_ILLEGAL_JUMP_CONSECUTIVE_FIXES = 2

/**
 * Cobertura mínima de bins visitados para auto-meta e intento público.
 * Evita ranking con solo un pico cerca del final.
 */
export const ROUTE_ATTEMPT_MIN_COVERAGE_FOR_FINISH = 0.8

/** Misma cobertura mínima al guardar como intento válido (ranking). */
export const ROUTE_ATTEMPT_MIN_COVERAGE_TO_SAVE = 0.8

/**
 * Si velocidad ≥ este umbral y la componente along respecto al tangente es ≤ 0
 * de forma sostenida, cuenta como desviación de rumbo (suave).
 */
export const ROUTE_ATTEMPT_ALONG_MISALIGN_MIN_SPEED_MPS = 2.5

/** Fixes seguidos mal alineados con el vector de pista antes de sumar off-route. */
export const ROUTE_ATTEMPT_ALONG_MISALIGN_CONSECUTIVE_FIXES = 5

/**
 * Puntos de control intermedios en rutas publicadas (entre partida y meta).
 * Se generan a fracciones iguales del arco (p. ej. 4 → 20/40/60/80 %).
 */
export const ROUTE_CHECKPOINT_INTERMEDIATE_COUNT = 4

/** Radio base para marcar un CP como cruzado (se amplía con accuracy GPS). */
export const ROUTE_CHECKPOINT_RADIUS_M = 22

/** Tope del radio de CP con GPS malo. */
export const ROUTE_CHECKPOINT_RADIUS_MAX_M = 45

/**
 * Fracción mínima de CPs intermedios cruzados (en orden) para permitir auto-meta.
 * Evita ranking con teletransporte cerca del final.
 */
export const ROUTE_CHECKPOINT_MIN_FRACTION_FOR_FINISH = 0.75
