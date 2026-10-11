'use client'

import { usePathname } from 'next/navigation'

import { useDashboardPageChrome } from '@/lib/dashboard/DashboardPageChromeContext'
import { cn } from '@/lib/utils'

/**
 * Contenedor del `main`: si la página usa `DashboardPageShell`, el scroll va en el shell;
 * si no, scroll aquí (páginas legacy).
 */
export function DashboardMainScrollPadding({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || ''
  const { pageShellActive } = useDashboardPageChrome()
  const hideBottomReserve = pathname.startsWith('/dashboard/routes/record')

  if (pageShellActive) {
    return <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">{children}</div>
  }

  return (
    <div
      className={cn(
        'min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain',
        hideBottomReserve ? 'pb-0' : 'pb-[max(6.5rem,calc(env(safe-area-inset-bottom)+5.5rem))]',
      )}
      data-dashboard-scroll-region
    >
      {children}
    </div>
  )
}
