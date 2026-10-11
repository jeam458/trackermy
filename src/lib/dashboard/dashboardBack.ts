import { resolveRouteViewBackHref, normalizeRouteViewFrom } from '@/lib/routeViewNavigation'

const ROOT_TABS = new Set([
  '/dashboard',
  '/dashboard/activity',
  '/dashboard/routes',
  '/dashboard/ranking',
  '/dashboard/profile',
  '/dashboard/gopro',
])

export function isDashboardRootTab(pathname: string): boolean {
  const path = pathname.replace(/\/$/, '') || '/'
  return ROOT_TABS.has(path)
}

/**
 * Destino explícito al volver. Evita `history.back()` en el APK: el WebView
 * recarga el HTML anterior y la app se queda en el arranque.
 */
export function dashboardBackHref(pathname: string, search = ''): string {
  const path = pathname.replace(/\/$/, '') || '/'
  const params = new URLSearchParams(search.replace(/^\?/, ''))
  const routeId = (params.get('routeId') || params.get('id') || '').trim()

  if (path.startsWith('/dashboard/routes/view')) {
    return (
      resolveRouteViewBackHref(normalizeRouteViewFrom(params.get('from')), routeId || null, {
        attemptId: params.get('attemptId'),
        replayFrom: params.get('replayFrom'),
      }) ?? '/dashboard/routes'
    )
  }

  if (path.startsWith('/dashboard/routes/record')) {
    return routeId
      ? `/dashboard/routes/view?id=${encodeURIComponent(routeId)}&from=routes`
      : '/dashboard/routes'
  }

  if (
    path.startsWith('/dashboard/routes/attempt-replay') ||
    path.startsWith('/dashboard/routes/attempt-stats') ||
    path.startsWith('/dashboard/routes/route-ranking') ||
    path.startsWith('/dashboard/routes/edit')
  ) {
    return routeId
      ? `/dashboard/routes/view?id=${encodeURIComponent(routeId)}&from=routes`
      : '/dashboard/routes'
  }

  if (path.startsWith('/dashboard/routes/')) return '/dashboard/routes'
  if (path.startsWith('/dashboard/')) return '/dashboard'
  return '/dashboard'
}
