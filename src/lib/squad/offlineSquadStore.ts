import type { OfflineSquadCard } from '@/lib/squad/offlineSquad'

export const OFFLINE_SQUAD_STORAGE_KEY = 'patt:offline-squad-card-v1'

export function readOfflineSquadCard(): OfflineSquadCard | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(OFFLINE_SQUAD_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as OfflineSquadCard
    if (!parsed?.code || !parsed.localId) return null
    return parsed
  } catch {
    return null
  }
}

export function writeOfflineSquadCard(card: OfflineSquadCard | null): boolean {
  if (typeof localStorage === 'undefined') return false
  try {
    if (!card) {
      localStorage.removeItem(OFFLINE_SQUAD_STORAGE_KEY)
      return true
    }
    const raw = JSON.stringify(card)
    localStorage.setItem(OFFLINE_SQUAD_STORAGE_KEY, raw)
    return localStorage.getItem(OFFLINE_SQUAD_STORAGE_KEY) === raw
  } catch {
    return false
  }
}
