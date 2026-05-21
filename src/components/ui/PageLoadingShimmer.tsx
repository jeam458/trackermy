'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

import { AppInitialLoadScreen } from '@/components/ui/AppInitialLoadScreen'

type Props = {
  label?: string
}

/**
 * Pantalla de carga a nivel viewport (portal) para tapar chrome del dashboard
 * hasta que la página client termine de hidratar datos.
 */
export function PageLoadingShimmer({ label = 'Cargando…' }: Props) {
  const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null)

  useEffect(() => {
    setPortalRoot(document.body)
  }, [])

  const screen = <AppInitialLoadScreen label={label} />

  if (!portalRoot) {
    return screen
  }

  return createPortal(screen, portalRoot)
}
