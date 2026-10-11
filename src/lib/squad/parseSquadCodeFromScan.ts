import { parseSquadQr } from '@/lib/squad/offlineSquad'

const SQUAD_CODE_RE = /^[A-Z2-9]{6}$/

export function normalizeSquadCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 6)
}

/** Extrae un código de squad de un QR (código plano, URL o enlace con `?squad=`). */
export function parseSquadCodeFromScan(payload: string): string | null {
  const text = payload.trim()
  if (!text) return null

  const offline = parseSquadQr(text)
  if (offline) return offline.code

  try {
    const base =
      typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
    const url = new URL(text, base)
    const squad = url.searchParams.get('squad')
    if (squad) {
      const code = normalizeSquadCode(squad)
      if (SQUAD_CODE_RE.test(code)) return code
    }
  } catch {
    // ignore malformed URLs
  }

  const relativeMatch = text.match(/(?:^|[?&#])squad=([A-Za-z2-9]{6})/i)
  if (relativeMatch?.[1]) {
    const code = normalizeSquadCode(relativeMatch[1])
    if (SQUAD_CODE_RE.test(code)) return code
  }

  const compact = text.replace(/\s/g, '')
  if (compact.length <= 8) {
    const direct = normalizeSquadCode(compact)
    if (SQUAD_CODE_RE.test(direct)) return direct
  }

  return null
}
