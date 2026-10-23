export type NamedRoute = { id: string; name: string }

export type RouteCompleteness = {
  id: string
  trackPoints: { length: number }
  distanceKm: number
  elevationGainM?: number
}

/** Misma clave para «Yuncaypata», «yuncaypata» y espacios de más. */
export function normalizeRouteName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase()
}

export function routeNamesMatch(a: string, b: string): boolean {
  const left = normalizeRouteName(a)
  const right = normalizeRouteName(b)
  return left.length > 0 && left === right
}

/** Grupos del mismo dueño que comparten nombre. */
export function groupRoutesByName<T extends NamedRoute>(routes: T[]): T[][] {
  const groups = new Map<string, T[]>()
  for (const route of routes) {
    const key = normalizeRouteName(route.name)
    if (!key) continue
    const list = groups.get(key)
    if (list) list.push(route)
    else groups.set(key, [route])
  }
  return [...groups.values()].filter((group) => group.length > 1)
}

/** Más puntos, más distancia y desnivel: el trazado más útil para quedarse. */
export function routeCompletenessScore(route: RouteCompleteness): number {
  const points = route.trackPoints.length
  const distance = route.distanceKm > 0.02 ? route.distanceKm : 0
  const elevation = Math.min(route.elevationGainM ?? 0, 3000)
  return points * 10 + distance * 8 + elevation / 50
}

export function suggestKeeperRoute<T extends RouteCompleteness>(routes: T[]): T | null {
  if (routes.length === 0) return null
  return [...routes].sort((a, b) => routeCompletenessScore(b) - routeCompletenessScore(a))[0] ?? null
}
