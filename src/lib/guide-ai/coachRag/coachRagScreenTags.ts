/** Tags de pantalla alineados con `coachKnowledgeTree.screenTagsForPathname`. */
export function coachRagScreenTagsForPathname(pathname: string): string[] {
  const p = pathname.toLowerCase()
  const tags: string[] = []
  if (p.includes('attempt-replay')) tags.push('replay_coach')
  if (p.includes('attempt-stats')) tags.push('attempt_stats')
  if (p.includes('/dashboard/activity')) tags.push('activity_coach')
  if (p.includes('/dashboard/routes/record')) tags.push('record_coach')
  return tags
}

export function shouldRetrieveCoachRag(pathname: string): boolean {
  return coachRagScreenTagsForPathname(pathname).length > 0
}

export const COACH_RAG_LENS_TAGS = [
  'linea_freno',
  'ritmo_desnivel',
  'postura_manos',
  'habitos_constancia',
] as const

export function coachingLensFromTags(tags: string[]): string[] {
  const set = new Set(COACH_RAG_LENS_TAGS)
  return tags.filter((t) => set.has(t as (typeof COACH_RAG_LENS_TAGS)[number]))
}
