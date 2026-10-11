'use client'

import { GuardDhMarkLoaderSvg, GuardDhMarkSpinnerMini } from '@/components/ui/GuardDhMarkLoaderSvg'

/** Logo de marca (splash, login, etc.); el loader de pantalla usa SVG vectorial. */
export const BRAND_MARK_ASSET_VERSION = '12'
export const BRAND_MARK_IMAGE_SRC = `/brand/blu3-logo.png?v=${BRAND_MARK_ASSET_VERSION}`

type BrandLogoLoaderProps = {
  label?: string
  compact?: boolean
  /** @deprecated ignorado; el marcador siempre es vectorial. */
  showRing?: boolean
}

type BrandSpinnerProps = {
  size?: number
  className?: string
}

/**
 * Loader de pantalla: logo BLU3 real + anillos azul→naranja (misma esencia de marca).
 */
export function BrandLogoLoader({
  label = 'Cargando…',
  compact = false,
}: BrandLogoLoaderProps) {
  return (
    <div className="flex flex-col items-center gap-5">
      <GuardDhMarkLoaderSvg compact={compact} />
      <p
        className="max-w-xs text-center text-sm leading-snug text-slate-400 antialiased"
        style={{ fontFamily: 'var(--font-inter), ui-sans-serif, system-ui, sans-serif' }}
      >
        {label}
      </p>
    </div>
  )
}

/** Spinner compacto: crest BLU3 + arco degradado. */
export function BrandSpinner({ size = 22, className = '' }: BrandSpinnerProps) {
  return <GuardDhMarkSpinnerMini size={size} className={className} />
}
