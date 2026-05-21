'use client'

import type { ReactNode } from 'react'

/**
 * Sin AnimatePresence ni key pathname: evita desmontar la pagina en cada tab.
 */
export function DashboardPageTransition({ children }: { children: ReactNode }) {
  return <div className="flex min-h-0 flex-1 flex-col">{children}</div>
}
