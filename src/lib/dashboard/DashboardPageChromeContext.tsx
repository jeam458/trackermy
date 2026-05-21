'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

type DashboardPageChromeContextValue = {
  /** Cuando es false, no se muestra el coach/pet (carga de página o datos). */
  contentReady: boolean
  setContentReady: (ready: boolean) => void
  registerPageShell: () => () => void
  pageShellActive: boolean
}

const DashboardPageChromeContext = createContext<DashboardPageChromeContextValue | null>(null)

export function DashboardPageChromeProvider({ children }: { children: ReactNode }) {
  const [contentReady, setContentReady] = useState(true)
  const [pageShellCount, setPageShellCount] = useState(0)

  const registerPageShell = useCallback(() => {
    setPageShellCount((n) => n + 1)
    return () => setPageShellCount((n) => Math.max(0, n - 1))
  }, [])

  const value = useMemo(
    () => ({
      contentReady,
      setContentReady,
      registerPageShell,
      pageShellActive: pageShellCount > 0,
    }),
    [contentReady, registerPageShell, pageShellCount],
  )

  return (
    <DashboardPageChromeContext.Provider value={value}>{children}</DashboardPageChromeContext.Provider>
  )
}

export function useDashboardPageChrome() {
  const ctx = useContext(DashboardPageChromeContext)
  if (!ctx) {
    throw new Error('useDashboardPageChrome debe usarse dentro de DashboardPageChromeProvider')
  }
  return ctx
}

/** Oculta coach/pet mientras `ready` es false (p. ej. durante fetch inicial). */
export function useDashboardPageContentReady(ready: boolean) {
  const { setContentReady } = useDashboardPageChrome()
  useEffect(() => {
    setContentReady(ready)
    return () => setContentReady(true)
  }, [ready, setContentReady])
}
