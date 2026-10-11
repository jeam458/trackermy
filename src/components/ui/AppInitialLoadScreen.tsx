'use client'

import type { ReactNode } from 'react'

import { BrandLogoLoader } from '@/components/ui/BrandLogoLoader'

type AppInitialLoadScreenProps = {
  label?: string
  subtitle?: string
  children?: ReactNode
}

/**
 * Pantalla de carga inicial BLU3 a pantalla completa (bootstrap, rutas, hidratación).
 */
export function AppInitialLoadScreen({
  label = 'Cargando…',
  subtitle,
  children,
}: AppInitialLoadScreenProps) {
  return (
    <AppInitialLoadScreenShell>
      <BrandLogoLoader label={label} />
      {subtitle ? (
        <p className="mt-4 max-w-md text-center text-sm font-semibold text-gdh-brand-highlight">{subtitle}</p>
      ) : null}
      {children}
    </AppInitialLoadScreenShell>
  )
}

export function AppInitialLoadScreenShell({ children }: { children: ReactNode }) {
  return (
    <div
      className="gdh-initial-load-screen fixed inset-0 z-[2147483646] grid min-h-[100dvh] w-full place-items-center overflow-hidden px-6 text-center"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-90"
        style={{
          background:
            'radial-gradient(ellipse 70% 55% at 50% 50%, color-mix(in srgb, var(--gdh-brand-highlight) 16%, transparent), transparent 55%), radial-gradient(ellipse 50% 40% at 50% 100%, color-mix(in srgb, var(--gdh-trail) 18%, transparent), transparent 50%)',
        }}
      />
      <div className="relative z-10 flex w-full max-w-xl flex-col items-center justify-center">
        {children}
      </div>
    </div>
  )
}
