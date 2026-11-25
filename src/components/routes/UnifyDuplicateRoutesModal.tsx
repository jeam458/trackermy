'use client'

import { useState } from 'react'
import type { Route } from '@/core/domain/Route'
import { suggestKeeperRoute } from '@/lib/routeName'
import { mergeOwnedDuplicateRoutes } from '@/lib/routeNameAvailability'
import { isDeviceOffline } from '@/lib/authSession'

export function UnifyDuplicateRoutesModal({
  routes,
  onClose,
  onUnified,
}: {
  routes: Route[]
  onClose: () => void
  onUnified: (keepId: string, dropIds: string[]) => void
}) {
  const suggested = suggestKeeperRoute(routes)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const title = routes[0]?.name ?? 'Ruta'

  const keep = async (keepId: string) => {
    const dropIds = routes.map((route) => route.id).filter((id) => id !== keepId)

    // La unificación modifica la base de datos (Supabase): requiere conexión.
    if (isDeviceOffline()) {
      setError('Sin conexión a internet. No se pueden unir rutas hasta que haya señal.')
      return
    }

    setBusyId(keepId)
    setError(null)

    const timeout = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('timeout')), 8_000)
    })

    try {
      await Promise.race([mergeOwnedDuplicateRoutes(keepId, dropIds), timeout])
      onUnified(keepId, dropIds)
      setBusyId(null)
      setError(null)
      setTimeout(() => onClose(), 800)
    } catch (err) {
      console.warn('Unificar rutas', err)
      setBusyId(null)
      setError(
        err instanceof Error && err.message === 'timeout'
          ? 'La operación tardó demasiado. Inténtalo de nuevo.'
          : 'No se pudo unificar. Revisa la conexión e inténtalo de nuevo.'
      )
    }
  }

  return (
    <div
      className="fixed inset-0 z-[999999] flex items-start justify-center bg-black p-4 pt-[max(0.75rem,env(safe-area-inset-top))]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unify-routes-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="relative z-[1000000] max-h-[min(88dvh,760px)] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/20 bg-[#12161c] p-4 shadow-2xl">
        <h3 id="unify-routes-title" className="text-base font-semibold text-white">
          Unificar {title}
        </h3>
        <p className="mt-1 text-sm text-slate-400">
          Hay {routes.length} rutas con este nombre. Elige la que se queda. Las bajadas de las
          otras pasan a esa y las copias se eliminan.
        </p>
        <div className="mt-4 space-y-3">
          {routes.map((route) => {
            const recommended = route.id === suggested?.id
            return (
              <article
                key={route.id}
                className={`rounded-xl border p-3 ${recommended ? 'border-gdh-brand-highlight/50 bg-gdh-brand/10' : 'border-white/10 bg-[#0d1114]'}`}
              >
                <div>
                  <p className="font-medium text-white">{route.name}</p>
                  <p className="text-xs text-slate-400">
                    {route.distanceKm.toFixed(2)} km · {route.trackPoints.length} puntos
                    {route.elevationGainM != null ? ` · +${Math.round(route.elevationGainM)} m` : ''}
                  </p>
                  {recommended ? (
                    <p className="mt-1 text-xs font-medium text-gdh-brand-highlight">Trazado más completo</p>
                  ) : null}
                </div>
                <button
                  type="button"
                  disabled={busyId != null}
                  onClick={() => void keep(route.id)}
                  className="mt-2 w-full shrink-0 rounded-lg bg-[#1E6296] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {busyId === route.id ? 'Unificando…' : 'Quedarme con esta'}
                </button>
              </article>
            )
          })}
        </div>
        {error ? <p className="mt-3 text-sm text-red-300">{error}</p> : null}
        <button type="button" onClick={onClose} className="mt-4 text-sm text-slate-400">
          Cerrar
        </button>
      </div>
    </div>
  )
}
