/**
 * Rutas de dashboard permitidas por voz (anti open-redirect / path traversal).
 */
import { PET_FEATURE_ENABLED } from '@/lib/pet/petRuntimeConfig'

const EXACT = new Set<string>([
  '/dashboard',
  '/dashboard/activity',
  '/dashboard/routes',
  '/dashboard/profile',
  '/dashboard/ranking',
  '/dashboard/notifications',
  ...(PET_FEATURE_ENABLED ? ['/dashboard/pet-gallery'] : []),
])

export function normalizeNavPath(path: string): string {
  let p = path.trim()
  if (p !== '/dashboard' && p.endsWith('/')) p = p.replace(/\/+$/, '')
  if (p === '/dashboard/') p = '/dashboard'
  return p
}

export function isVoiceNavPathAllowed(path: string): boolean {
  const p = normalizeNavPath(path)
  if (!p.startsWith('/dashboard')) return false
  if (p.includes('..') || p.includes('//')) return false
  if (p.includes('?') || p.includes('#')) return false
  return EXACT.has(p)
}
