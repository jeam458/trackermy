export { buildCoachRagQueryText } from '@/lib/guide-ai/coachRag/buildRagQueryText'
export {
  coachRagEmbedTextForChunk,
  knowledgeNodeToRagChunk,
  mapDbChunkRow,
} from '@/lib/guide-ai/coachRag/buildChunksFromKnowledge'
export {
  coachRagScreenTagsForPathname,
  coachingLensFromTags,
  shouldRetrieveCoachRag,
} from '@/lib/guide-ai/coachRag/coachRagScreenTags'
export {
  coachRagEmbeddingsEnabled,
  coachRagEmbeddingModel,
  embedCoachRagBatch,
  embedCoachRagQuery,
} from '@/lib/guide-ai/coachRag/embedCoachRagText'
export { reindexCoachRagChunks } from '@/lib/guide-ai/coachRag/reindexCoachRagChunks'
export { retrieveCoachRagEvidence } from '@/lib/guide-ai/coachRag/retrieveCoachRagEvidence'
export type {
  CoachRagChunkRow,
  CoachRagEvidenceItem,
  CoachRagEvidencePacket,
  CoachRagMatchRow,
  CoachRagReindexResult,
  CoachRagSourceKind,
} from '@/lib/guide-ai/coachRag/types'
export { COACH_RAG_VECTOR_DIM } from '@/lib/guide-ai/coachRag/types'
