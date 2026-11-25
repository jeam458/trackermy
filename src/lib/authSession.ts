import type { User } from '@supabase/supabase-js'
import { createClient } from '@/core/infrastructure/supabase/client'
import { joinChunkedAuthCookie, userFromSupabaseAuthStorage } from '@/lib/authSessionStorage'

const AUTH_LOCAL_TIMEOUT_MS = 1_500
const AUTH_NETWORK_TIMEOUT_MS = 4_000

/** Usuario invitado creado localmente cuando no hay conexión ni sesión previa. */
const GUEST_USER_KEY = 'blu3:guest-user-v1'

type GuestUserData = {
  id: string
  name: string
  createdAt: string
}

function readGuestUser(): GuestUserData | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(GUEST_USER_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as GuestUserData
    if (!parsed?.id) return null
    return parsed
  } catch {
    return null
  }
}

function writeGuestUser(data: GuestUserData): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(GUEST_USER_KEY, JSON.stringify(data))
  } catch {
    /* el teléfono puede rechazar la cuota; seguimos sin usuario invitado */
  }
}

function createGuestUser(): GuestUserData {
  const randomId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `local-${Date.now()}`
  const data: GuestUserData = {
    id: `guest-${randomId}-${Math.random().toString(36).slice(2, 8)}`,
    name: 'Ciclista',
    createdAt: new Date().toISOString(),
  }
  writeGuestUser(data)
  return data
}

function guestToSupabaseUser(g: GuestUserData): User {
  return {
    id: g.id,
    aud: 'offline',
    confirmation_sent_at: null,
    confirmation_token: null,
    email: null,
    email_change: null,
    email_change_token_current: null,
    email_change_token_new: null,
    email_change_confirm_status: 0,
    email_change_sent_at: null,
    email_verified: false,
    instance_id: '',
    is_anonymous: true,
    phone: null,
    phone_change: '',
    phone_change_token: '',
    phone_change_sent_at: null,
    phone_verified: false,
    recovery_token: null,
    reauthentication_token: null,
    role: 'authenticated',
    created_at: g.createdAt,
    updated_at: g.createdAt,
    user_metadata: { fullName: g.name, provider: 'guest', is_guest: true },
    app_metadata: { provider: 'guest', is_guest: true },
    identities: [],
    otp: null,
    oauth: null,
    saml: null,
    factor_count: 0,
    session_id: null,
    is_sso_user: false,
    deleted_at: null,
    is_super_admin: false,
    ban_until: null,
    tenant_id: null,
    last_sign_in_at: null,
  } as unknown as User
}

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

  if (offline) {
    // Sin conexión y sin sesión de Supabase: usar la app como ciclocomputador
    // con un usuario invitado persistido en el teléfono. Todo lo que grabe
    // se guarda en IndexedDB y se asocia a su cuenta real cuando inicie sesión.
    const guest = readGuestUser() ?? createGuestUser()
    return guestToSupabaseUser(guest)
  }

  try {
    const {
      data: { user },
    } = await withTimeout(supabase.auth.getUser(), AUTH_NETWORK_TIMEOUT_MS)
    return user ?? cached
  } catch {
    return cached
  }
}

/**
 * Detecta si el usuario es un invitado local (sin cuenta de Supabase real).
 * Los invitados se crean cuando no hay conexión ni sesión previa.
 */
export function isGuestUser(user: User | null): boolean {
  if (!user) return false
  return Boolean(
    user.app_metadata?.provider === 'guest' ||
      user.user_metadata?.provider === 'guest' ||
      user.is_anonymous === true
  )
}

/**
 * Devuelve el id de usuario que se usa para guardar datos localmente.
 * Si es invitado, devuelve su id local; si es real, el id de Supabase.
 */
export function getCurrentUserId(user: User | null): string | null {
  if (!user) return null
  return user.id
}

/**
 * Clave en sessionStorage para recordar el guestId antes de ir al login.
 * El login real lee esta clave y migra los datos del invitado a la cuenta real.
 */
export const PENDING_GUEST_MIGRATION_KEY = 'blu3:pending-guest-migration'

/**
 * Guarda el guestId para migrarlo después del login real.
 */
export function setPendingGuestMigration(guestUserId: string): void {
  if (typeof sessionStorage === 'undefined') return
  try {
    sessionStorage.setItem(PENDING_GUEST_MIGRATION_KEY, guestUserId)
  } catch {
    /* ignore */
  }
}

/**
 * Lee y borra el guestId pendiente de migración.
 */
export function popPendingGuestMigration(): string | null {
  if (typeof sessionStorage === 'undefined') return null
  try {
    const raw = sessionStorage.getItem(PENDING_GUEST_MIGRATION_KEY)
    sessionStorage.removeItem(PENDING_GUEST_MIGRATION_KEY)
    return raw || null
  } catch {
    return null
  }
}

/**
 * Migra todas las sesiones offline del usuario invitado al usuario real.
 * Actualiza el `userId` en IndexedDB para que los recorridos grabados como
 * invitado queden asociados a la cuenta de Supabase al sincronizar.
 */
export async function migrateGuestDataToUser(
  guestUserId: string,
  realUserId: string
): Promise<void> {
  if (!guestUserId || !realUserId || guestUserId === realUserId) return

  const { indexedDBService } = await import('@/services/IndexedDBService')
  const sessions = await indexedDBService.getAllSessions()

  let migrated = 0
  for (const session of sessions) {
    if (session.userId === guestUserId) {
      session.userId = realUserId
      session.updatedAt = new Date().toISOString()
      await indexedDBService.saveSession(session)
      migrated++
    }
  }

  if (migrated > 0) {
    console.log(
      `[guest migration] ${migrated} sesión(es) migradas de ${guestUserId} a ${realUserId}`
    )
  }
}
