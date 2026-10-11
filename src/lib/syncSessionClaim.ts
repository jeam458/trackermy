const claims = new Set<string>()

/** Evita subir la misma bajada dos veces si el guardado y el sincronizador coinciden. */
export function tryClaimSyncSession(id: string): boolean {
  if (claims.has(id)) return false
  claims.add(id)
  return true
}

export function releaseSyncSession(id: string): void {
  claims.delete(id)
}
