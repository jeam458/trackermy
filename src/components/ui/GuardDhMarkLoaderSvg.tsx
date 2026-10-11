'use client'

import { useEffect, useId, useRef } from 'react'
import { animate } from 'animejs'
import type { JSAnimation } from 'animejs'
import { cn } from '@/lib/utils'

/** Misma marca que splash/login — bump con BrandLogoLoader. */
const BLU3_MARK_SRC = '/brand/blu3-logo.png?v=12'

/** Proporción natural del crest BLU3 (sin letterboxing). */
const LOGO_ASPECT = '973 / 1069'

type Props = {
  compact?: boolean
  className?: string
}

/**
 * Loader BLU3: el logo ocupa todo el marco (sin franjas); anillo degradado fuera.
 */
export function GuardDhMarkLoaderSvg({ compact = false, className }: Props) {
  const glowId = `blu3-loader-glow-${useId().replace(/:/g, '')}`
  const gradId = `blu3-loader-ring-${useId().replace(/:/g, '')}`
  const emblemRef = useRef<HTMLDivElement>(null)
  const ringRef = useRef<SVGGElement>(null)

  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce) return

    const animations: JSAnimation[] = []

    if (ringRef.current) {
      animations.push(
        animate(ringRef.current, {
          rotate: [0, 360],
          duration: 4800,
          ease: 'linear',
          loop: true,
        }),
      )
    }
    if (emblemRef.current) {
      animations.push(
        animate(emblemRef.current, {
          scale: [0.99, 1.02, 0.99],
          duration: 2600,
          ease: 'inOutSine',
          loop: true,
        }),
      )
    }

    return () => {
      animations.forEach((a) => a.revert())
    }
  }, [compact])

  const w = compact ? 120 : 156
  const h = Math.round(w * (1069 / 973))

  return (
    <div
      className={cn('relative shrink-0', className)}
      style={{ width: w, height: h }}
      aria-hidden
    >
      {/* Anillo exterior (no reduce el logo) */}
      <svg
        className="pointer-events-none absolute"
        style={{
          inset: '-12%',
          width: '124%',
          height: '124%',
          left: '-12%',
          top: '-12%',
        }}
        viewBox="-50 -50 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <radialGradient id={glowId} cx="50%" cy="45%" r="65%">
            <stop offset="0%" stopColor="#507da0" stopOpacity={0.22} />
            <stop offset="55%" stopColor="#d98544" stopOpacity={0.14} />
            <stop offset="100%" stopColor="transparent" stopOpacity={0} />
          </radialGradient>
          <linearGradient id={gradId} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#507da0" />
            <stop offset="100%" stopColor="#d98544" />
          </linearGradient>
        </defs>
        <circle cx="0" cy="0" r="48" fill={`url(#${glowId})`} />
        <g ref={ringRef} style={{ transformBox: 'fill-box', transformOrigin: 'center' }}>
          <circle
            cx="0"
            cy="0"
            r="46"
            stroke={`url(#${gradId})`}
            strokeWidth="2.4"
            strokeDasharray="36 18"
            strokeLinecap="round"
            opacity={0.95}
          />
        </g>
      </svg>

      <div
        ref={emblemRef}
        className="absolute inset-0"
        style={{ transformOrigin: 'center center', aspectRatio: LOGO_ASPECT }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={BLU3_MARK_SRC}
          alt=""
          className="h-full w-full object-contain drop-shadow-[0_8px_28px_rgba(80,125,160,0.4)]"
          draggable={false}
        />
      </div>
    </div>
  )
}

type MiniProps = {
  size?: number
  className?: string
}

/** Spinner compacto: logo a full bleed + arco degradado fino al borde. */
export function GuardDhMarkSpinnerMini({ size = 22, className }: MiniProps) {
  const ringRef = useRef<SVGGElement>(null)
  const gradId = `blu3-spin-${useId().replace(/:/g, '')}`

  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce || !ringRef.current) return
    const a = animate(ringRef.current, {
      rotate: [0, 360],
      duration: 1100,
      ease: 'linear',
      loop: true,
    })
    return () => {
      a.revert()
    }
  }, [])

  return (
    <span
      className={cn('relative inline-flex shrink-0 items-center justify-center overflow-visible', className)}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg
        className="absolute inset-0"
        width={size}
        height={size}
        viewBox="-12 -12 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#507da0" />
            <stop offset="100%" stopColor="#d98544" />
          </linearGradient>
        </defs>
        <g ref={ringRef} style={{ transformBox: 'fill-box', transformOrigin: 'center' }}>
          <circle
            cx="0"
            cy="0"
            r="11"
            stroke={`url(#${gradId})`}
            strokeWidth="1.8"
            strokeDasharray="14 8"
            strokeLinecap="round"
            opacity={0.95}
          />
        </g>
      </svg>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={BLU3_MARK_SRC}
        alt=""
        className="relative z-[1] h-[92%] w-[92%] object-contain"
        draggable={false}
      />
    </span>
  )
}
