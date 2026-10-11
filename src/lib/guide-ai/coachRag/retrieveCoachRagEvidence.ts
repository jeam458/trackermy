import type { SupabaseClient } from '@supabase/supabase-js'
import { buildCoachRagQueryText } from '@/lib/guide-ai/coachRag/buildRagQueryText'
import { coachRagScreenTagsForPathname, shouldRetrieveCoachRag } from '@/lib/guide-ai/coachRag/coachRagScreenTags'
import {
  coachRagEmbeddingsEnabled,
  coachRagEmbeddingModel,
  embedCoachRagQuery,
} from '@/lib/guide-ai/coachRag/embedCoachRagText'
import type { CoachRagEvidencePacket, CoachRagMatchRow } from '@/lib/guide-ai/coachRag/types'
import type { GuideContext } from '@/lib/guide-ai/types'

const MAX_CHUNKS = 5

export async function retrieveCoachRagEvidence(
  supabase: SupabaseClient,
  input: {
    context: GuideContext
    coachingLens?: string | null
  }
): Promise<CoachRagEvidencePacket | null> {
  if (!coachRagEmbeddingsEnabled()) return null
  if (!shouldRetrieveCoachRag(input.context.pathname)) return null

  const queryText = buildCoachRagQueryText({
    context: input.context,
    coachingLens: input.coachingLens,
  })

  try {
    const embedding = await embedCoachRagQuery(queryText)
    const screenTags = coachRagScreenTagsForPathname(input.context.pathname)
    const lens = (input.coachingLens || '').trim()
    const filterLens = lens ? [lens] : null

    const { data, error } = await supabase.rpc('match_coach_chunks', {
      query_embedding: embedding,
      match_count: MAX_CHUNKS,
      filter_tags: screenTags.length ? screenTags : null,
      filter_lens: filterLens,
    })

    if (error) return null
    const rows = (data ?? []) as CoachRagMatchRow[]
    if (!rows.length) return null

    return {
      query_text: queryText,
      embedding_model: coachRagEmbeddingModel(),
      usage_hint_es:
        'Chunks semánticos del corpus MTB/DH (glosario + biblioteca). Enlazá como máximo UNA idea al dato del rider; no copies literal si no encaja.',
      chunks: rows.map((r) => ({
        id: r.id,
        source_kind: r.source_kind,
        source_id: r.source_id,
        title_es: r.title_es,
        body_es: r.body_es,
        tags: Array.isArray(r.tags) ? r.tags : [],
        coaching_lens: Array.isArray(r.coaching_lens) ? r.coaching_lens : null,
        similarity: Number(r.similarity),
      })),
    }
  } catch {
    return null
  }
}
