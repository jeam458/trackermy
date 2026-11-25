'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, WifiOff, Wifi } from 'lucide-react'
import { syncManager, type SyncState } from '@/services/SyncManager'

/**
 * Banner de estado de conexión y sincronización.
 * Solo se renderiza cuando hay algo que comunicar (offline, pendientes o sincronizando).
 * No modifica ningún flujo existente: solo lee de `syncManager`.
 */
export function ConnectionStatusBanner() {
  const [state, setState] = useState<SyncState>(syncManager.getState())

  const forceSync = useCallback(() => {
    void syncManager.forceSync()
  }, [])

  useEffect(() => {
    // Se suscribe a los cambios de conexión/sync sin duplicar listeners
    // (SyncManagerInit ya arrancó el gestor; aquí solo nos registramos para recibir estado).
    syncManager.init({ onStateChange: setState })
    return () => {
      // No removemos listeners: SyncManagerInit los sigue necesitando.
    }
  }, [])

  const { isOnline, pendingSessions, pendingPoints, error } = state
  // `as string` evita que TypeScript haga narrowing de flujo sobre syncStatus
  // y declare imposible el valor 'syncing' tras el return null anterior.
  const status: string = state.syncStatus

  // Nada que mostrar: online y sin pendientes
  const isIdleAndSynced = isOnline && status === 'idle' && pendingSessions === 0
  if (isIdleAndSynced) {
    return null
  }

  if (!isOnline) {
    return (
      <div className="fixed top-[60px] left-0 right-0 z-[50] px-4 py-2 flex items-center justify-center gap-2">
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 shadow-lg">
          <WifiOff size={14} strokeWidth={2} />
          <span>Modo offline</span>
          <span className="text-amber-400">· Tus rutas se guardan en el teléfono</span>
        </div>
      </div>
    )
  }

  if (status === 'syncing') {
    return (
      <div className="fixed top-[60px] left-0 right-0 z-[50] px-4 py-2 flex items-center justify-center gap-2">
        <div className="flex items-center gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-xs font-medium text-blue-200 shadow-lg">
          <Loader2 size={14} className="animate-spin" strokeWidth={2} />
          <span>Sincronizando…</span>
          <span className="text-blue-400">{pendingSessions} ruta(s)</span>
        </div>
      </div>
    )
  }

  // Online con pendientes: banner accionable
  return (
    <div className="fixed top-[62px] left-0 right-0 z-[50] px-4 py-2 flex items-center justify-center gap-2">
      <div className="flex items-center gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-xs font-medium text-blue-200 shadow-lg">
        <RefreshCw size={14} strokeWidth={2} />
        <span>{pendingSessions} ruta(s) pendiente(s)</span>
        <button
          onClick={forceSync}
          disabled={status === 'syncing'}
          className="ml-1.5 inline-flex items-center gap-1 rounded bg-blue-500/20 px-2 py-1 text-[10px] font-semibold text-blue-400 hover:bg-blue-500/30 disabled:opacity-50 transition-colors"
        >
          Sincronizar
        </button>
      </div>
    </div>
  )
}
