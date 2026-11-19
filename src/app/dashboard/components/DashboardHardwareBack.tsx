'use client'

import { useCallback, useEffect, useRef } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { useDashboardSidebar } from '@/lib/dashboard/DashboardSidebarContext'
import { dashboardBackHref, isDashboardRootTab } from '@/lib/dashboard/dashboardBack'
import { readHistory, writeHistory, clearHistory } from '@/lib/dashboard/navigationHistory'
import { useNavigationHistory } from '@/lib/dashboard/navigationHistory'

/** Vuelve a la pantalla padre sin `history.back()` (en el APK eso recarga y deja la app pegada). */
export function useDashboardBack() {
  const router = useRouter()
  const pathname = usePathname() || ''
  return useCallback(() => {
    const search = typeof window !== 'undefined' ? window.location.search : ''
    const fullPath = search ? `${pathname}?${search}` : pathname
    const history = readHistory()
    // Remover entrada actual
    if (history.length > 0 && history[history.length - 1] === fullPath) {
      history.pop()
    }
    const prev = history[history.length - 1]
    if (prev) {
      writeHistory(history)
      router.replace(prev)
    } else {
      clearHistory()
      router.replace(dashboardBackHref(pathname, search))
    }
  }, [pathname, router])
}

/** Botón atrás de Android: cierra el menú o vuelve a la pantalla padre sin recargar el WebView. */
export function DashboardHardwareBack() {
  const router = useRouter()
  const pathname = usePathname() || ''
  const search = useSearchParams()
  // Rastrear historial de navegación para back confiable.
  useNavigationHistory()
  const { open, closeSidebar } = useDashboardSidebar()
  const searchKey = search.toString()
  const openRef = useRef(open)
  const pathnameRef = useRef(pathname)
  const searchRef = useRef(searchKey)
  openRef.current = open
  pathnameRef.current = pathname
  searchRef.current = searchKey

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const listener = App.addListener('backButton', () => {
      if (openRef.current) {
        closeSidebar()
        return
      }
      if (isDashboardRootTab(pathnameRef.current)) {
        void App.exitApp()
        return
      }
      const currentPath = pathnameRef.current
      const currentSearch = searchRef.current
      const fullPath = currentSearch ? `${currentPath}?${currentSearch}` : currentPath
      const history = readHistory()
      if (history.length > 0 && history[history.length - 1] === fullPath) {
        history.pop()
      }
      const prev = history[history.length - 1]
      if (prev) {
        writeHistory(history)
        router.replace(prev)
      } else {
        clearHistory()
        router.replace(dashboardBackHref(currentPath, currentSearch))
      }
    })
    return () => {
      void listener.then((handle) => handle.remove())
    }
  }, [closeSidebar, router])

  return null
}
