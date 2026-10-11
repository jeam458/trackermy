/** Query en `/dashboard/routes/record` para saltar el modal inicial y aplicar el modo elegido (p. ej. desde el FAB del nav). */
export const RECORD_SCREEN_ENTRY_QUERY = 'entry' as const

/**
 * Caché temporal del `routeId` al entrar desde ficha de ruta.
 * No debe reaplicarse tras salir al Play global (ruta libre / nueva / etc.).
 */
export const RECORD_DEEP_LINK_CACHE_KEY = 'record:deep-link-route-id'

export type RecordScreenEntryValue = 'free' | 'new' | 'existing' | 'squad'

export function recordScreenPathWithEntry(mode: RecordScreenEntryValue): string {
  const qs = new URLSearchParams({ [RECORD_SCREEN_ENTRY_QUERY]: mode })
  return `/dashboard/routes/record?${qs.toString()}`
}

export function clearRecordDeepLinkCache(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(RECORD_DEEP_LINK_CACHE_KEY)
  } catch {
    /* noop */
  }
}
