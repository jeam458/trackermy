/** Precisión horizontal (m) por encima de la cual mostramos aviso de señal débil. */
export const GPS_WEAK_SIGNAL_ACCURACY_M = 25

/** Referencia para ponderar R del Kalman en vivo (accuracy ≈ base → R nominal). */
export const GPS_KALMAN_ACCURACY_BASE_M = 8

/** Ventana de puntos para HMM en vivo sobre la polilínea de la ruta. */
export const GPS_LIVE_HMM_WINDOW_SIZE = 12
