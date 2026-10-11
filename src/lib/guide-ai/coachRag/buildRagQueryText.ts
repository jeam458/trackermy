import { coachRagScreenTagsForPathname } from '@/lib/guide-ai/coachRag/coachRagScreenTags'
import type { GuideContext } from '@/lib/guide-ai/types'

export function buildCoachRagQueryText(input: {
  context: Pick<
    GuideContext,
    | 'pathname'
    | 'screenKind'
    | 'currentRoute'
    | 'attemptSummary'
    | 'riderCoachingSpectrum'
    | 'activitySummary'
  >
  coachingLens?: string | null
}): string {
  const parts: string[] = []
  const screenTags = coachRagScreenTagsForPathname(input.context.pathname)
  if (screenTags.length) parts.push(`pantalla: ${screenTags.join(', ')}`)
  if (input.context.screenKind) parts.push(`modo: ${input.context.screenKind}`)
  const lens = (input.coachingLens || '').trim()
  if (lens) parts.push(`foco técnico: ${lens}`)

  const level = input.context.riderCoachingSpectrum?.suggested_coach_level
  if (level && level !== 'sin_datos') parts.push(`nivel rider: ${level}`)

  const route = input.context.currentRoute
  if (route?.name) {
    parts.push(`ruta: ${route.name}`)
    if (route.difficulty) parts.push(`dificultad: ${route.difficulty}`)
    if (route.elevationGainM != null) parts.push(`desnivel ${Math.round(route.elevationGainM)} m`)
  }

  const att = input.context.attemptSummary
  if (att) {
    if (att.routeName) parts.push(`bajada: ${att.routeName}`)
    if (att.maxSpeedKmh != null) parts.push(`v máx ${att.maxSpeedKmh.toFixed(0)} km/h`)
    if (att.avgSpeedKmh != null) parts.push(`v media ${att.avgSpeedKmh.toFixed(0)} km/h`)
  }

  const act = input.context.activitySummary
  if (act && act.attemptsLast7Days > 0) {
    parts.push(`${act.attemptsLast7Days} bajadas últimos 7 días`)
  }

  const terrain = input.context.riderCoachingSpectrum?.route_terrain_hint_es
  if (terrain) parts.push(terrain)

  if (!parts.length) return 'coaching MTB downhill técnica línea frenos ritmo postura'
  return parts.join('. ')
}
