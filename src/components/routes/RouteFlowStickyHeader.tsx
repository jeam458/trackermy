'use client'

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'
import {
  DASHBOARD_APP_TOP_BAR_SURFACE_CLASS,
  DashboardCoachHeaderSlot,
} from '@/app/dashboard/components/DashboardAppTopBar'
import {
  DASHBOARD_FLOW_BACK_LINK_CLASS,
  DASHBOARD_FLOW_META_CLASS,
  DASHBOARD_FLOW_PAGE_SUBTITLE_CLASS,
  DASHBOARD_FLOW_PAGE_TITLE_CLASS,
} from '@/app/dashboard/components/dashboardTypography'

/**
 * Cabecera fija en flujos de ruta / intento (dentro de `DashboardPageShell`; el scroll es solo el cuerpo).
 */
export function RouteFlowStickyHeader({
  backHref,
  backLabel,
  trailing,
  title,
  subtitle,
  meta,
  /** Dentro de `MobileMain` con padding: compensa el `p-4` para que la barra llegue al borde de la tarjeta. */
  bleedInline = false,
}: {
  backHref: string
  backLabel: string
  /** Botones o enlaces a la derecha (p. ej. estadísticas, compartir). */
  trailing?: ReactNode
  title?: ReactNode
  subtitle?: ReactNode
  meta?: ReactNode
  bleedInline?: boolean
}) {
  return (
    <header
      className={cn(
        'z-40 w-full shrink-0',
        DASHBOARD_APP_TOP_BAR_SURFACE_CLASS,
        bleedInline && '-mx-4',
      )}
    >
      <div className="mx-auto max-w-lg px-3 pb-1.5 pt-[max(0.5rem,calc(env(safe-area-inset-top)+0.2rem))]">
        <div className="flex w-full flex-nowrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <Link href={backHref} className={DASHBOARD_FLOW_BACK_LINK_CLASS}>
              <ArrowLeft size={16} className="shrink-0" aria-hidden />
              <span className="truncate">{backLabel}</span>
            </Link>
          </div>
          <div className="flex shrink-0 flex-nowrap items-center justify-end gap-1">
            <DashboardCoachHeaderSlot />
            {trailing}
          </div>
        </div>
        {title != null && title !== '' ? (
          <div className="mt-2 border-t border-white/5 pt-2">
            <h1 className={DASHBOARD_FLOW_PAGE_TITLE_CLASS}>{title}</h1>
            {subtitle ? <div className={cn('mt-0.5', DASHBOARD_FLOW_PAGE_SUBTITLE_CLASS)}>{subtitle}</div> : null}
            {meta ? <div className={cn('mt-0.5', DASHBOARD_FLOW_META_CLASS)}>{meta}</div> : null}
          </div>
        ) : null}
      </div>
    </header>
  )
}
