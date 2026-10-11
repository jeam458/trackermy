'use client'

import Image from 'next/image'
import { BRAND_MARK_IMAGE_SRC } from '@/components/ui/BrandLogoLoader'

/**
 * Pantalla de bienvenida marca BLU3 (splash).
 * Asset oficial: `BLU3-logo.png`.
 */
export function GuardDhSplashScreen({ tagline }: { tagline?: string }) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-gdh-canvas px-6 text-center">
      <div
        className="pointer-events-none absolute inset-0 opacity-90"
        style={{
          background:
            'radial-gradient(ellipse 70% 55% at 50% 38%, color-mix(in srgb, var(--gdh-brand-highlight) 18%, transparent), transparent 55%), radial-gradient(ellipse 50% 40% at 50% 100%, color-mix(in srgb, var(--gdh-trail) 22%, transparent), transparent 50%)',
        }}
      />
      <div className="relative z-10 flex max-w-md flex-col items-center gap-6">
        <div className="relative w-[min(72vw,15rem)] shrink-0" style={{ aspectRatio: '973 / 1069' }}>
          <Image
            src={BRAND_MARK_IMAGE_SRC}
            alt="BLU3"
            fill
            className="object-contain drop-shadow-[0_12px_40px_rgba(80,125,160,0.4)]"
            priority
            sizes="(max-width: 480px) 260px, 240px"
          />
        </div>
        {tagline ? (
          <p className="max-w-sm text-[11px] font-medium uppercase tracking-[0.22em] text-slate-400">{tagline}</p>
        ) : null}
      </div>
    </div>
  )
}
