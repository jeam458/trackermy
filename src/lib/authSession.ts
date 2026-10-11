import type { User } from '@supabase/supabase-js'
import { createClient } from '@/core/infrastructure/supabase/client'
import { joinChunkedAuthCookie, userFromSupabaseAuthStorage } from '@/lib/authSessionStorage'

const AUTH_LOCAL_TIMEOUT_MS = 1_500
const AUTH_NETWORK_TIMEOUT_MS = 4_000

export function isDeviceOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('auth-timeout')), ms)
    promise.then(
      (value) => {
        clearTimeout(id)
        resolve(value)
      },
      (error) => {
        clearTimeout(id)
        reject(error)
      }
    )
  })
}

/** Sesión ya persistida (cookie `sb-*-auth-token` o localStorage), sin red. */
export function readCachedAuthUser(): User | null {
  if (typeof document === 'undefined') return null
  try {
    const chunks = new Map<string, string[]>()
    for (const part of document.cookie.split(';')) {
      const trimmed = part.trim()
      if (!trimmed) continue
      const eq = trimmed.indexOf('=')
      if (eq < 0) continue
      const name = decodeURIComponent(trimmed.slice(0, eq))
      const value = trimmed.slice(eq + 1)
      const match = name.match(/^(sb-.+-auth-token)(?:\.(\d+))?$/)
      if (!match) continue
      const base = match[1]!
      const index = match[2] ? Number(match[2]) : 0
      const bucket = chunks.get(base) ?? []
      bucket[index] = value
      chunks.set(base, bucket)
    }

    if (typeof localStorage !== 'undefined') {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (!key || !/^sb-.+-auth-token$/.test(key)) continue
        const raw = localStorage.getItem(key)
        if (raw) chunks.set(key, [raw])
      }
    }

    for (const parts of chunks.values()) {
      const user = userFromSupabaseAuthStorage(joinChunkedAuthCookie(parts))
      if (user) return user
    }
  } catch {
    return null
  }
  return null
}

/**
 * Usuario autenticado.
 * Si ya hay sesión en el teléfono, se usa al instante para no frenar la navegación.
 * Sin copia local, `getSession` / `getUser` validan con la red y con tope de espera.
 */
export async function getAuthUserOrNull(): Promise<User | null> {
  const cached = readCachedAuthUser()
  if (cached) return cached

  const offline = isDeviceOffline()

  const supabase = createClient()

  try {
    const {
      data: { session },
    } = await withTimeout(supabase.auth.getSession(), offline ? AUTH_LOCAL_TIMEOUT_MS : AUTH_NETWORK_TIMEOUT_MS)
    if (session?.user) return session.user
  } catch {
    if (cached) return cached
  }

  if (offline) return cached

  try {
    const {
      data: { user },
    } = await withTimeout(supabase.auth.getUser(), AUTH_NETWORK_TIMEOUT_MS)
    return user ?? cached
  } catch {
    return cached
  }
}
