'use client'

import { useCallback, useEffect, useRef } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

/**
 * Historial de navegación manual para back navigation confiable.
 *
 * Evita `history.back()` / `router.back()` en el APK (recarga el WebView).
 * Mantiene una pila de rutas visitadas y al volver, navega con `router.replace`
 * a la entrada anterior de la pila (sin recargar).
 */

const HISTORY_KEY = 'patt:nav-history-v1'
const MAX_HISTORY = 50

export function readHistory(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = sessionStorage.getItem(HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function writeHistory(history: string[]): void {
  if (typeof window === 'undefined') return
  try {
    sessionStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-MAX_HISTORY)))
  } catch {
    /* noop */
  }
}

export function clearHistory(): void {
  if (typeof window === 'undefined') return
  try {
    sessionStorage.removeItem(HISTORY_KEY)
  } catch {
    /* noop */
  }
}

/**
 * Hook que rastrea la navegación y provee `goBack()`.
 * Usar en componentes que necesitan navegación hacia atrás.
 */
export function useNavigationHistory() {
  const router = useRouter()
  const pathname = usePathname() || ''
  const searchParams = useSearchParams()
  const search = searchParams?.toString() || ''
  const fullPath = search ? `${pathname}?${search}` : pathname

  const lastPathRef = useRef<string | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const history = readHistory()
    const last = history[history.length - 1]

    // Solo agregar si es diferente al último (evitar duplicados por re-render).
    if (last !== fullPath) {
      history.push(fullPath)
      writeHistory(history)
    }
    lastPathRef.current = fullPath
  }, [fullPath])

  const goBack = useCallback(() => {
    const history = readHistory()
    // Remover la entrada actual.
    if (history.length > 0 && history[history.length - 1] === fullPath) {
      history.pop()
    }
    const prev = history[history.length - 1]
    if (prev) {
      writeHistory(history)
      router.replace(prev)
    } else {
      // Sin historial, ir al dashboard.
      clearHistory()
      router.replace('/dashboard')
    }
  }, [fullPath, router])

  const canGoBack = useCallback(() => {
    const history = readHistory()
    return history.length > 1
  }, [])

  return { goBack, canGoBack, clearHistory }
}