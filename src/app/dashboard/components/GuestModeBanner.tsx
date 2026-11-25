'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, LogIn, Loader2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import {
  getAuthUserOrNull,
  isGuestUser,
  setPendingGuestMigration,
} from '@/lib/authSession'

/**
 * Banner de "modo invitado".
 * Solo se muestra cuando el usuario actual es invitado Y hay conexión.
 * Ofrece iniciar sesión con Google para asociar los recorridos grabados
 * a una cuenta real de Supabase.
 */
export function GuestModeBanner() {
  const router = useRouter()
  const [user, setUser] = useState<import('@supabase/supabase-js').User | null>(null)
  const [migrating, setMigrating] = useState(false)

  const loadUser = useCallback(async () => {
    const u = await getAuthUserOrNull()
    setUser(u)
  }, [])

  useEffect(() => {
    loadUser()
  }, [loadUser])

  if (!user || !isGuestUser(user)) return null

  const handleLogin = async () => {
    setMigrating(true)
    try {
      // Recordar el guestId para migrar sus datos tras el login real.
      setPendingGuestMigration(user.id)
      await router.replace('/login')
    } finally {
      setMigrating(false)
    }
  }

  return (
    <div className="fixed top-[130px] left-0 right-0 z-[50] px-4 py-2 flex items-center justify-center gap-2">
      <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 shadow-lg">
        <AlertTriangle size={14} strokeWidth={2} />
        <span>Modo invitado</span>
        <span className="text-amber-400">· Tus recorridos se guardan en el teléfono</span>
        {migrating ? (
          <Loader2 size={12} className="animate-spin ml-2" strokeWidth={2} />
        ) : (
          <button
            onClick={handleLogin}
            className="ml-1.5 inline-flex items-center gap-1 rounded bg-blue-500/20 px-2 py-1 text-[10px] font-semibold text-blue-400 hover:bg-blue-500/30 transition-colors"
          >
            <LogIn size={12} strokeWidth={2} />
            Iniciar sesión
          </button>
        )}
      </div>
    </div>
  )
}
