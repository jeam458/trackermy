'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import LoginForm from './LoginForm'
import { getAuthUserOrNull } from '@/lib/authSession'
import styles from './login.module.scss'
import { BrandLogoLoader, BRAND_MARK_IMAGE_SRC } from '@/components/ui/BrandLogoLoader'

export default function LoginPage() {
  const router = useRouter()
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const user = await getAuthUserOrNull()
        if (!cancelled && user) {
          router.replace('/dashboard')
          return
        }
      } catch {
        // Si falla lectura de sesión en arranque, evitamos quedar bloqueados en loader.
      }
      if (!cancelled) setChecking(false)
    })()
    return () => {
      cancelled = true
    }
  }, [router])

  if (checking) {
    return (
      <div className={`min-h-screen flex items-center justify-center gdh-immersive-page ${styles.loginPage}`}>
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-pulse rounded-full bg-white/10" />
          <p className="text-sm text-slate-400">Validando sesión…</p>
        </div>
      </div>
    )
  }

  return (
    <div className={`min-h-screen flex items-center justify-center gdh-immersive-page px-4 py-10 ${styles.loginPage}`}>
      <div
        className={`w-full max-w-md space-y-8 rounded-3xl border border-white/10 bg-gdh-card/90 p-8 shadow-[0_24px_64px_rgba(0,0,0,0.45)] backdrop-blur-md ${styles.loginCard}`}
      >
        <div className="text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={BRAND_MARK_IMAGE_SRC}
            alt="BLU3"
            className="mx-auto h-auto w-40 object-contain drop-shadow-[0_8px_24px_rgba(80,125,160,0.35)]"
            style={{ aspectRatio: '973 / 1069' }}
          />
          <h2 className="sr-only">BLU3</h2>
          <p className="mt-2 text-sm text-gdh-muted">
            Iniciá sesión para seguir tus tiempos y rutas.
          </p>
        </div>
        <LoginForm />
      </div>
    </div>
  )
}
