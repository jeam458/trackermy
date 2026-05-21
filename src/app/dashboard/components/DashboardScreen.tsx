'use client'

import type { ReactNode } from 'react'

import { DashboardPageShell } from '@/app/dashboard/components/DashboardPageShell'
import { MobileScreen } from '@/components/ui/mobile-primitives'
import { cn } from '@/lib/utils'

type DashboardScreenProps = {
  header: ReactNode
  children: ReactNode
  contentMaxWidth?: 'lg' | '4xl' | '7xl' | 'full'
  contentClassName?: string
  className?: string
}

/**
 * Pantalla dashboard estándar: cabecera fija arriba, scroll solo en el cuerpo, pet en `DashboardCoachHeaderSlot`.
 */
export function DashboardScreen({
  header,
  children,
  contentMaxWidth = 'lg',
  contentClassName,
  className,
}: DashboardScreenProps) {
  return (
    <MobileScreen className={cn('text-slate-100', className)}>
      <DashboardPageShell
        header={header}
        contentMaxWidth={contentMaxWidth}
        contentClassName={contentClassName}
      >
        {children}
      </DashboardPageShell>
    </MobileScreen>
  )
}
