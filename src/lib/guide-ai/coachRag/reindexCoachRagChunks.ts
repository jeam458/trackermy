import type { SupabaseClient } from '@supabase/supabase-js'
import { mapCoachKnowledgeDbRow } from '@/lib/guide-ai/coachKnowledgeDb'
import {
  coachRagEmbedTextForChunk,
  knowledgeNodeToRagChunk,
  mapDbChunkRow,
} from '@/lib/guide-ai/coachRag/buildChunksFromKnowledge'
import { embedCoachRagBatch } from '@/lib/guide-ai/coachRag/embedCoachRagText'
import type { CoachRagChunkRow, CoachRagReindexResult } from '@/lib/guide-ai/coachRag/types'

type DbChunk = {
  id: string
  source_kind: string
  source_id: string
  title_es: string
  body_es: string
  tags: string[] | null
  coaching_lens: string[] | null
  is_active: boolean
}

async function loadChunksForReindex(sb: SupabaseClient): Promise<CoachRagChunkRow[]> {
  const [{ data: nodes }, { data: glossaryRows }] = await Promise.all([
    sb.from('coach_knowledge_nodes').select('*').eq('is_active', true),
    sb
      .from('coach_rag_chunks')
      .select('id, source_kind, source_id, title_es, body_es, tags, coaching_lens, is_active')
      .eq('source_kind', 'glossary')
      .eq('is_active', true),
  ])

  const out: CoachRagChunkRow[] = []
  for (const row of nodes ?? []) {
    out.push(knowledgeNodeToRagChunk(mapCoachKnowledgeDbRow(row)))
  }
  for (const row of (glossaryRows ?? []) as DbChunk[]) {
    const mapped = mapDbChunkRow(row)
    if (mapped) out.push(mapped)
  }
  return out
}

/** Reindexa glosario + nodos de conocimiento con embeddings OpenAI (service_role). */
export async function reindexCoachRagChunks(sb: SupabaseClient): Promise<CoachRagReindexResult> {
  const result: CoachRagReindexResult = { indexed: 0, skipped: 0, errors: [] }
  const chunks = await loadChunksForReindex(sb)
  if (!chunks.length) return result

  const texts = chunks.map((c) => coachRagEmbedTextForChunk(c))
  let embeddings: number[][]
  try {
    embeddings = await embedCoachRagBatch(texts)
  } catch (e) {
    result.errors.push(e instanceof Error ? e.message : 'embeddings failed')
    return result
  }

  const now = new Date().toISOString()
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]
    const embedding = embeddings[i]
    if (!embedding?.length) {
      result.skipped += 1
      continue
    }
    const { error } = await sb.from('coach_rag_chunks').upsert(
      {
        id: chunk.id,
        source_kind: chunk.source_kind,
        source_id: chunk.source_id,
        title_es: chunk.title_es,
        body_es: chunk.body_es,
        tags: chunk.tags,
        coaching_lens: chunk.coaching_lens,
        embedding,
        is_active: chunk.is_active,
        updated_at: now,
      },
      { onConflict: 'id' }
    )
    if (error) {
      result.errors.push(`${chunk.id}: ${error.message}`)
    } else {
      result.indexed += 1
    }
  }
  return result
}
