'use client'

import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'
import { DASHBOARD_APP_TOP_BAR_SURFACE_CLASS } from '@/app/dashboard/components/DashboardAppTopBar'

export const mobileStyles = {
  /** Ocupa el `main` del layout; el scroll vive en `DashboardPageShell`. */
  screen: 'flex min-h-0 w-full flex-1 flex-col bg-gdh-page text-slate-100',
  stickyHeader: cn('z-40 w-full shrink-0', DASHBOARD_APP_TOP_BAR_SURFACE_CLASS),
  container: 'max-w-lg mx-auto px-3',
  /** @deprecated Usar `DashboardPageShell` para padding/scroll del cuerpo. */
  main: 'space-y-5',
  segmentedBase:
    'rounded-lg px-3 py-1.5 text-sm font-semibold transition border',
  segmentedActive: 'bg-gdh-brand/22 text-gdh-brand-highlight border-gdh-brand/40',
  segmentedIdle: 'bg-slate-800/70 text-slate-300 border-white/10 hover:bg-slate-700/70',
  card: 'rounded-xl border border-white/10 bg-slate-700/55',
}

export function MobileScreen({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return <div className={cn(mobileStyles.screen, className)}>{children}</div>
}

export function MobileHeaderShell({ children }: { children: ReactNode }) {
  return (
    <header className={mobileStyles.stickyHeader}>
      <div
        className={cn(
          mobileStyles.container,
          'pb-2 pt-[max(0.75rem,calc(env(safe-area-inset-top)+0.25rem))]',
        )}
      >
        {children}
      </div>
    </header>
  )
}

/** Contenedor de secciones (sin padding global; el shell lo aplica). */
export function MobileMain({ children }: { children: ReactNode }) {
  return <div className={mobileStyles.main}>{children}</div>
}

export function SegmentedButton({
  active,
  children,
  onClick,
}: {
  active: boolean
  children: ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${mobileStyles.segmentedBase} ${
        active ? mobileStyles.segmentedActive : mobileStyles.segmentedIdle
      }`}
    >
      {children}
    </button>
  )
}
