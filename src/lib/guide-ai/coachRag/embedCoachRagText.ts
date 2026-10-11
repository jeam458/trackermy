import { COACH_RAG_VECTOR_DIM } from '@/lib/guide-ai/coachRag/types'

export function coachRagEmbeddingsEnabled(): boolean {
  const flag = process.env.COACH_RAG_EMBEDDINGS?.trim().toLowerCase()
  return flag !== 'off' && flag !== '0' && flag !== 'false'
}

export function coachRagEmbeddingModel(): string {
  return (process.env.COACH_RAG_EMBEDDING_MODEL || 'text-embedding-3-small').trim()
}

function openAiKey(): string | null {
  const key = process.env.OPENAI_API_KEY?.trim()
  return key || null
}

type EmbeddingApiResponse = {
  data?: { embedding?: number[] }[]
  error?: { message?: string }
}

async function fetchEmbeddings(model: string, inputs: string[]): Promise<number[][]> {
  const key = openAiKey()
  if (!key) throw new Error('OPENAI_API_KEY missing')

  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model, input: inputs }),
  })

  const json = (await res.json()) as EmbeddingApiResponse
  if (!res.ok) {
    throw new Error(json.error?.message || `OpenAI embeddings HTTP ${res.status}`)
  }
  const rows = json.data ?? []
  if (rows.length !== inputs.length) {
    throw new Error('OpenAI embeddings: respuesta incompleta')
  }
  return rows.map((row, i) => {
    const emb = row.embedding
    if (!Array.isArray(emb) || emb.length !== COACH_RAG_VECTOR_DIM) {
      throw new Error(`embedding inválido en índice ${i} (dim ${emb?.length ?? 0})`)
    }
    return emb
  })
}

/** Embedding de una sola consulta RAG. */
export async function embedCoachRagQuery(text: string): Promise<number[]> {
  const model = coachRagEmbeddingModel()
  const [embedding] = await fetchEmbeddings(model, [text.slice(0, 6000)])
  return embedding
}

/** Embeddings en lote para reindex (máx. 64 por llamada). */
export async function embedCoachRagBatch(texts: string[]): Promise<number[][]> {
  if (!texts.length) return []
  const model = coachRagEmbeddingModel()
  const out: number[][] = []
  const batchSize = 32
  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize).map((t) => t.slice(0, 6000))
    const batch = await fetchEmbeddings(model, slice)
    out.push(...batch)
  }
  return out
}
