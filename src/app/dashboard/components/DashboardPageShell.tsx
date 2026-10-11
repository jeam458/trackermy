'use client'

import { useEffect, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'

import { useDashboardPageChrome } from '@/lib/dashboard/DashboardPageChromeContext'
import { cn } from '@/lib/utils'

type DashboardPageShellProps = {
  header: ReactNode
  children: ReactNode
  contentMaxWidth?: 'lg' | '4xl' | '7xl' | 'full'
  contentClassName?: string
  className?: string
}

const maxWidthClass = {
  lg: 'max-w-lg',
  '4xl': 'max-w-4xl',
  '7xl': 'max-w-7xl',
  full: 'max-w-none',
} as const

export function DashboardPageShell({
  header,
  children,
  contentMaxWidth = 'lg',
  contentClassName,
  className,
}: DashboardPageShellProps) {
  const pathname = usePathname() || ''
  const hideBottomReserve = pathname.startsWith('/dashboard/routes/record')
  const immersiveMapScreen = hideBottomReserve
  const { registerPageShell, setContentReady } = useDashboardPageChrome()

  useEffect(() => {
    const unregister = registerPageShell()
    setContentReady(false)
    return () => {
      unregister()
      setContentReady(true)
    }
  }, [registerPageShell, setContentReady])

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col', className)}>
      <div className="relative z-40 w-full shrink-0">{header}</div>
      <div
        className={cn(
          'min-h-0 w-full flex-1',
          immersiveMapScreen
            ? 'flex flex-col overflow-hidden'
            : 'overflow-x-hidden overflow-y-auto overscroll-y-contain [-webkit-overflow-scrolling:touch]',
        )}
        data-dashboard-scroll-region
      >
        <div
          className={cn(
            immersiveMapScreen ? 'flex min-h-0 w-full max-w-none flex-1 flex-col' : 'mx-auto',
            !immersiveMapScreen && 'space-y-3.5 p-3',
            !immersiveMapScreen && maxWidthClass[contentMaxWidth],
            hideBottomReserve ? (immersiveMapScreen ? 'pb-0' : 'pb-6') : 'pb-[max(6.5rem,calc(env(safe-area-inset-bottom)+5.5rem))]',
            contentClassName,
          )}
        >
          {children}
        </div>
      </div>
    </div>
  )
}
