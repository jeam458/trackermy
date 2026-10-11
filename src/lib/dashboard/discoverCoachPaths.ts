/** Solo en replay del intento se muestra el control TTS (parlante). */
export function isReplayCoachTtsRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false
  return pathname.includes('/dashboard/routes/attempt-replay')
}

/** Home del dashboard = pantalla “Descubrir rutas”. */
export function isDashboardDiscoverHome(pathname: string | null | undefined): boolean {
  if (!pathname) return false
  return pathname.replace(/\/$/, '') === '/dashboard'
}

/**
 * Pantallas donde el coach vive en el slot de cabecera (`#gdh-dashboard-coach-header-slot`).
 * Excluye grabación (dock propio en la barra inferior).
 */
export function isDashboardCoachHeaderSlotRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false
  const p = pathname.replace(/\/$/, '')
  if (!p.startsWith('/dashboard')) return false
  if (p.startsWith('/dashboard/routes/record')) return false
  return true
}
