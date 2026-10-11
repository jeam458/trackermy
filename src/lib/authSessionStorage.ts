import type { User } from '@supabase/supabase-js'

/** Lee el usuario guardado por Supabase en cookie o localStorage (`sb-…-auth-token`). */
export function userFromSupabaseAuthStorage(raw: string): User | null {
  const text = decodeAuthStorageValue(raw)
  if (!text) return null
  try {
    const parsed = JSON.parse(text) as { user?: User }
    if (parsed?.user && typeof parsed.user.id === 'string') return parsed.user
  } catch {
    return null
  }
  return null
}

export function joinChunkedAuthCookie(parts: Array<string | undefined>): string {
  return parts.filter((part): part is string => typeof part === 'string' && part.length > 0).join('')
}

function decodeAuthStorageValue(raw: string): string | null {
  let value = raw.trim()
  if (!value) return null
  try {
    value = decodeURIComponent(value)
  } catch {
    /* ya decodificado */
  }
  if (value.startsWith('base64-')) {
    try {
      const b64 = value.slice('base64-'.length)
      if (typeof atob === 'function') return atob(b64)
      return null
    } catch {
      return null
    }
  }
  return value
}
