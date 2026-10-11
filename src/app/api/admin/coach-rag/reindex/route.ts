import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { assertCoachAdminRequest, getCoachAdminSecret } from '@/lib/admin/coachAdminAuth'
import { coachRagEmbeddingsEnabled } from '@/lib/guide-ai/coachRag/embedCoachRagText'
import { reindexCoachRagChunks } from '@/lib/guide-ai/coachRag/reindexCoachRagChunks'

function serviceSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !key) return null
  return createClient(url, key)
}

function mapError(e: unknown): NextResponse {
  const m = e instanceof Error ? e.message : 'error'
  if (m === 'DISABLED') {
    return NextResponse.json(
      {
        ok: false,
        code: 'ADMIN_DISABLED',
        message:
          'Definí GUIDE_COACH_ADMIN_SECRET (≥16 chars) y SUPABASE_SERVICE_ROLE_KEY en el entorno del servidor.',
      },
      { status: 503 }
    )
  }
  if (m === 'FORBIDDEN') {
    return NextResponse.json({ ok: false, code: 'FORBIDDEN', message: 'Secreto admin inválido o ausente.' }, { status: 403 })
  }
  return NextResponse.json({ ok: false, code: 'INTERNAL', message: m }, { status: 500 })
}

/**
 * Reindexa `coach_rag_chunks` (glosario + nodos de conocimiento) con embeddings OpenAI.
 *
 * Cabecera: `x-coach-admin-secret` o `Authorization: Bearer <GUIDE_COACH_ADMIN_SECRET>`.
 */
export async function POST(req: Request) {
  try {
    assertCoachAdminRequest(req)
  } catch (e) {
    return mapError(e)
  }

  if (!coachRagEmbeddingsEnabled()) {
    return NextResponse.json(
      { ok: false, code: 'RAG_DISABLED', message: 'COACH_RAG_EMBEDDINGS=off — reindex desactivado.' },
      { status: 503 }
    )
  }
  if (!process.env.OPENAI_API_KEY?.trim()) {
    return NextResponse.json(
      { ok: false, code: 'NO_OPENAI', message: 'Falta OPENAI_API_KEY en el entorno del servidor.' },
      { status: 503 }
    )
  }

  const sb = serviceSupabase()
  if (!sb) {
    return NextResponse.json({ ok: false, code: 'NO_SERVICE_KEY', message: 'Falta SUPABASE_SERVICE_ROLE_KEY.' }, { status: 503 })
  }

  const result = await reindexCoachRagChunks(sb)
  const ok = result.errors.length === 0
  return NextResponse.json(
    { ok, ...result },
    { status: ok || result.indexed > 0 ? 200 : 500 }
  )
}

/** HEAD: comprobar que el secreto, service role y OpenAI están configurados. */
export async function HEAD() {
  if (!getCoachAdminSecret()) {
    return new NextResponse(null, { status: 503 })
  }
  if (!serviceSupabase()) {
    return new NextResponse(null, { status: 503 })
  }
  if (!coachRagEmbeddingsEnabled() || !process.env.OPENAI_API_KEY?.trim()) {
    return new NextResponse(null, { status: 503 })
  }
  return new NextResponse(null, { status: 204 })
}
