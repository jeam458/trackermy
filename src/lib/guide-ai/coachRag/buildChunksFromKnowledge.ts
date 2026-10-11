import type { CoachKnowledgeNode } from '@/lib/guide-ai/coachKnowledgeTree.types'
import { coachingLensFromTags } from '@/lib/guide-ai/coachRag/coachRagScreenTags'
import type { CoachRagChunkRow } from '@/lib/guide-ai/coachRag/types'

export function coachRagEmbedTextForChunk(chunk: Pick<CoachRagChunkRow, 'title_es' | 'body_es' | 'tags'>): string {
  const tagHint = chunk.tags.length ? ` Tags: ${chunk.tags.join(', ')}.` : ''
  return `${chunk.title_es}. ${chunk.body_es}${tagHint}`.trim()
}

export function knowledgeNodeToRagChunk(node: CoachKnowledgeNode): CoachRagChunkRow {
  const cues = node.practice_cues_es.slice(0, 3).join(' ')
  const body = [node.summary_es, cues].filter(Boolean).join(' ')
  const lens = coachingLensFromTags(node.tags)
  return {
    id: `knowledge:${node.id}`,
    source_kind: 'knowledge_node',
    source_id: node.id,
    title_es: node.title_es,
    body_es: body,
    tags: node.tags,
    coaching_lens: lens.length ? lens : null,
    is_active: true,
  }
}

export function mapDbChunkRow(row: {
  id: string
  source_kind: string
  source_id: string
  title_es: string
  body_es: string
  tags: string[] | null
  coaching_lens: string[] | null
  is_active: boolean
}): CoachRagChunkRow | null {
  const kind = row.source_kind
  if (kind !== 'knowledge_node' && kind !== 'technique' && kind !== 'glossary') return null
  return {
    id: row.id,
    source_kind: kind,
    source_id: row.source_id,
    title_es: row.title_es,
    body_es: row.body_es,
    tags: Array.isArray(row.tags) ? row.tags : [],
    coaching_lens: Array.isArray(row.coaching_lens) ? row.coaching_lens : null,
    is_active: row.is_active,
  }
}
