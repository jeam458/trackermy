/** Pestañas principales del bottom nav: priorizan pintura rápida sobre coach LLM. */
const MAIN_TAB_PREFIXES = [
  '/dashboard/activity',
  '/dashboard/profile',
  '/dashboard/routes',
] as const

export function isRouteDetailViewPath(pathname: string): boolean {
  return (pathname || '').toLowerCase().includes('/dashboard/routes/view')
}

export function isAttemptReplayPath(pathname: string): boolean {
  return (pathname || '').toLowerCase().includes('/dashboard/routes/attempt-replay')
}

export function isDashboardMainTabPath(pathname: string): boolean {
  const p = (pathname || '').toLowerCase().replace(/\/$/, '') || '/dashboard'
  if (p === '/dashboard') return true
  return MAIN_TAB_PREFIXES.some((prefix) => {
    if (prefix === '/dashboard/routes') {
      if (!p.startsWith(prefix)) return false
      return (
        !p.includes('/view') &&
        !p.includes('/attempt') &&
        !p.includes('/record') &&
        !p.includes('/edit') &&
        !p.includes('/route-ranking')
      )
    }
    return p.startsWith(prefix)
  })
}

/** Espera antes de getContext/LLM tras navegar (ms). Si el usuario sale antes, se cancela. */
export const NAV_COACH_CONTEXT_DEFER_MS = 900

/** Solo en pantallas “profundas” (ficha, replay, stats…). */
export const NAV_COACH_LLM_DEFER_MS = 1600

export function scheduleAfterPaint(task: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  let cancelled = false
  const run = () => {
    if (!cancelled) task()
  }
  requestAnimationFrame(() => {
    requestAnimationFrame(run)
  })
  return () => {
    cancelled = true
  }
}

export function scheduleIdle(task: () => void, timeoutMs: number): () => void {
  if (typeof window === 'undefined') return () => {}
  let cancelled = false
  const wrapped = () => {
    if (!cancelled) task()
  }
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(wrapped, { timeout: timeoutMs })
    return () => {
      cancelled = true
      cancelIdleCallback(id)
    }
  }
  const t = window.setTimeout(wrapped, Math.min(timeoutMs, 1200))
  return () => {
    cancelled = true
    window.clearTimeout(t)
  }
}
