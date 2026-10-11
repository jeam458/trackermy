export const COACH_RAG_VECTOR_DIM = 1536

export type CoachRagSourceKind = 'knowledge_node' | 'technique' | 'glossary'

export type CoachRagChunkRow = {
  id: string
  source_kind: CoachRagSourceKind
  source_id: string
  title_es: string
  body_es: string
  tags: string[]
  coaching_lens: string[] | null
  is_active: boolean
}

export type CoachRagMatchRow = {
  id: string
  source_kind: CoachRagSourceKind
  source_id: string
  title_es: string
  body_es: string
  tags: string[] | null
  coaching_lens: string[] | null
  similarity: number
}

export type CoachRagEvidenceItem = {
  id: string
  source_kind: CoachRagSourceKind
  source_id: string
  title_es: string
  body_es: string
  tags: string[]
  coaching_lens: string[] | null
  similarity: number
}

export type CoachRagEvidencePacket = {
  query_text: string
  embedding_model: string
  usage_hint_es: string
  chunks: CoachRagEvidenceItem[]
}

export type CoachRagReindexResult = {
  indexed: number
  skipped: number
  errors: string[]
}
