/**
 * Kill switch de producto: WebLLM y globos de navegación del coach
 * solo en replay modo coach. El resto del dashboard no descarga el modelo
 * ni muestra burbujas no controladas.
 */
export const GUIDE_LLM_RUNTIME_ENABLED = false

export function isReplayCoachScreen(pathname: string | null | undefined): boolean {
  if (!pathname) return false
  return pathname.includes('/dashboard/routes/attempt-replay')
}

/** ¿Se puede mostrar globo / arrancar WebLLM en esta pantalla? */
export function isGuideCoachRuntimeAllowed(pathname: string | null | undefined): boolean {
  return GUIDE_LLM_RUNTIME_ENABLED && isReplayCoachScreen(pathname)
}
