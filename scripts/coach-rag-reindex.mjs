#!/usr/bin/env node
/**
 * Reindexa coach_rag_chunks (glosario + coach_knowledge_nodes) vía API admin.
 *
 * Uso:
 *   GUIDE_COACH_ADMIN_SECRET=… NEXT_PUBLIC_SITE_URL=http://localhost:3000 \
 *     node scripts/coach-rag-reindex.mjs
 */
const base = (process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
const secret = process.env.GUIDE_COACH_ADMIN_SECRET?.trim()

if (!secret || secret.length < 16) {
  console.error('Falta GUIDE_COACH_ADMIN_SECRET (≥16 chars).')
  process.exit(1)
}

const res = await fetch(`${base}/api/admin/coach-rag/reindex`, {
  method: 'POST',
  headers: {
    'x-coach-admin-secret': secret,
    'Content-Type': 'application/json',
  },
})

const json = await res.json().catch(() => ({}))
console.log(JSON.stringify(json, null, 2))
if (!res.ok || json.ok === false) process.exit(1)
