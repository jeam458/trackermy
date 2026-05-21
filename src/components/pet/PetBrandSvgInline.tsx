'use client'

import { useEffect, useRef, useState } from 'react'
import { classifyPetPathByBBox } from '@/lib/pet/petSvgPathParts'
import { PET_BRAND_ASSET_VERSION, PET_BRAND_SVG_URL } from '@/lib/pet/petRuntimeConfig'
import { PET_ROSTRO_SINGLE_URL } from '@/components/pet/guardDhPetEstadosSheet'

type Props = {
  className?: string
  /** Llamado cuando el SVG está montado y los paths llevan data-gdh-part (si aplicó). */
  onSvgReady?: (svg: SVGSVGElement | null) => void
}

function absolutizeRasterHrefs(svg: SVGSVGElement) {
  const portrait = PET_ROSTRO_SINGLE_URL
  svg.querySelectorAll('image').forEach((img) => {
    const raw = img.getAttribute('href') ?? img.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
    if (!raw || raw.startsWith('data:') || raw.startsWith('http') || raw.startsWith('/')) return
    img.setAttribute('href', portrait)
    img.setAttributeNS('http://www.w3.org/1999/xlink', 'href', portrait)
  })
}

/**
 * Inserta `public/brand/pet.svg` como SVG vivo en el DOM y etiqueta paths por región (`data-gdh-part`)
 * usando getBBox(); habilita selectores para animejs. Si el SVG es solo raster, corrige hrefs y usa fallback `<img>`.
 */
export function PetBrandSvgInline({ className = '', onSvgReady }: Props) {
  const mountRef = useRef<HTMLDivElement>(null)
  const onReadyRef = useRef(onSvgReady)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    onReadyRef.current = onSvgReady
  }, [onSvgReady])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    let cancelled = false
    setError(null)

    const showRasterFallback = () => {
      if (cancelled || !mountRef.current) return
      mount.innerHTML = ''
      const img = document.createElement('img')
      img.src = PET_ROSTRO_SINGLE_URL
      img.alt = ''
      img.draggable = false
      img.className = 'absolute inset-0 h-full w-full object-contain pointer-events-none select-none'
      img.id = 'gdh-brand-pet-raster'
      img.dataset.petBrandRaster = PET_BRAND_ASSET_VERSION
      mount.appendChild(img)
      onReadyRef.current?.(null)
    }

    fetch(PET_BRAND_SVG_URL, { cache: 'no-store' })
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status}`)
        return r.text()
      })
      .then((text) => {
        if (cancelled || !mountRef.current) return

        mount.innerHTML = ''
        const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
        const errEl = doc.querySelector('parsererror')
        if (errEl) {
          setError('SVG parse')
          showRasterFallback()
          return
        }

        const root = doc.documentElement
        const imported = document.importNode(root, true)
        if (!(imported instanceof SVGSVGElement)) {
          setError('SVG parse')
          showRasterFallback()
          return
        }
        imported.removeAttribute('width')
        imported.removeAttribute('height')
        imported.setAttribute('width', '100%')
        imported.setAttribute('height', '100%')
        imported.setAttribute('preserveAspectRatio', 'xMidYMid meet')
        imported.id = 'gdh-brand-pet-svg'
        imported.style.display = 'block'

        absolutizeRasterHrefs(imported)

        mount.appendChild(imported)

        requestAnimationFrame(() => {
          if (cancelled) return
          const paths = imported.querySelectorAll('path')
          if (paths.length === 0) {
            onReadyRef.current?.(imported)
            return
          }
          paths.forEach((path) => {
            let box: DOMRect
            try {
              box = path.getBBox()
            } catch {
              return
            }
            const part = classifyPetPathByBBox(box)
            if (part) path.setAttribute('data-gdh-part', part)
          })
          onReadyRef.current?.(imported)
        })
      })
      .catch(() => {
        if (!cancelled) {
          setError('fetch')
          showRasterFallback()
        }
      })

    return () => {
      cancelled = true
      mount.innerHTML = ''
      onReadyRef.current?.(null)
    }
  }, [])

  return (
    <div
      ref={mountRef}
      className={`absolute inset-0 overflow-hidden pointer-events-none select-none ${className}`}
      aria-hidden
      data-pet-brand-svg-host={error ? 'error' : 'ok'}
    />
  )
}
