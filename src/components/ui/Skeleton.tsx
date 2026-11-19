'use client'

import { cn } from '@/lib/utils'

/**
 * Skeleton loader — bloque con animación pulse que coincide con el layout.
 * Usar en lugar de spinners genéricos mientras cargan datos.
 */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-lg bg-white/5',
        className,
      )}
      aria-hidden="true"
    />
  )
}

/**
 * Skeleton para una card de ruta (thumbnail + texto + stats).
 */
export function RouteCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-[1.5rem] border border-gdh-brand/15 bg-gdh-card shadow-lg">
      <Skeleton className="h-32 w-full rounded-none" />
      <div className="space-y-3 p-4">
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
        <div className="grid grid-cols-3 gap-2 border-t border-white/10 pt-3">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
        <Skeleton className="h-9 w-full rounded-lg" />
      </div>
    </div>
  )
}