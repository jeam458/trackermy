'use client'

import { useEffect, useState } from 'react'

import { AppInitialLoadScreenShell } from '@/components/ui/AppInitialLoadScreen'
import { BrandLogoLoader } from '@/components/ui/BrandLogoLoader'
import {
  bootstrapRuntimeOnce,
  type RuntimeBootstrapStatus,
} from '@/lib/runtimeBootstrap'

/** Evita bloquear la app si Supabase/IndexedDB tarda o falla. */
const BOOTSTRAP_GATE_TIMEOUT_MS = 12_000

/** Evita un flash de “círculo vacío” cuando el bootstrap ya está en caché. */
const MIN_BOOTSTRAP_LOADER_MS = 600

const BOOTSTRAP_UI_READY_KEY = 'patt:bootstrap-ui-ready'

const initialStatus: RuntimeBootstrapStatus = {
  running: false,
  done: false,
  stage: 'idle',
  message: 'Iniciando…',
}

/** Si esta sesión del WebView ya pasó el arranque, un return no debe volver a tapar la app. */
function bootstrapUiAlreadyReady(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return sessionStorage.getItem(BOOTSTRAP_UI_READY_KEY) === '1'
  } catch {
    return false
  }
}

function markBootstrapUiReady() {
  try {
    sessionStorage.setItem(BOOTSTRAP_UI_READY_KEY, '1')
  } catch {
    /* almacenamiento bloqueado */
  }
}

function waitMs(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

export function AppBootstrapGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<RuntimeBootstrapStatus>(initialStatus)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    const startedAt = Date.now()
    const skipLoader = bootstrapUiAlreadyReady()
    if (skipLoader) setReady(true)

    const timeoutId = window.setTimeout(() => {
      if (!cancelled) {
        markBootstrapUiReady()
        setReady(true)
      }
    }, BOOTSTRAP_GATE_TIMEOUT_MS)

    void bootstrapRuntimeOnce((next) => {
      if (!cancelled) setStatus(next)
    }).then(async (finalStatus) => {
      if (cancelled) return
      if (finalStatus.done || finalStatus.stage === 'error') {
        window.clearTimeout(timeoutId)
        if (!skipLoader) {
          const elapsed = Date.now() - startedAt
          const remain = Math.max(0, MIN_BOOTSTRAP_LOADER_MS - elapsed)
          if (remain > 0) await waitMs(remain)
        }
        if (!cancelled) {
          markBootstrapUiReady()
          setReady(true)
        }
      }
    })

    return () => {
      cancelled = true
      window.clearTimeout(timeoutId)
    }
  }, [])

  if (!ready) {
    const progress =
      typeof status.progressPct === 'number'
        ? Math.max(2, Math.min(100, status.progressPct))
        : null

    return (
      <AppInitialLoadScreenShell>
        <BrandLogoLoader label={status.message || 'Preparando recursos…'} compact />
        <p className="mt-4 text-lg font-semibold text-gdh-brand-highlight">
          Preparando IA local y datos offline
        </p>
        {progress != null ? (
          <div className="mt-4 h-2 w-full max-w-sm overflow-hidden rounded-full bg-black/35">
            <div
              className="h-full rounded-full bg-gradient-to-r from-gdh-brand to-gdh-brand-highlight transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        ) : null}
        {status.modelId ? (
          <p className="mt-2 text-center text-xs text-gdh-muted">Modelo local: {status.modelId}</p>
        ) : null}
        {status.modelLoadNote ? (
          <p className="mt-2 max-h-24 overflow-y-auto text-center text-[11px] leading-snug text-amber-200/90">
            {status.modelLoadNote}
          </p>
        ) : null}
        {status.stage === 'error' ? (
          <p className="mt-2 text-center text-xs text-rose-300">
            Error: {status.error || 'falló bootstrap inicial'}
          </p>
        ) : null}
      </AppInitialLoadScreenShell>
    )
  }

  return <>{children}</>
}
