'use client'

import { useEffect, useState } from 'react'
import { toast } from '@/lib/toast'
import {
  getAuthUserOrNull,
  isGuestUser,
  migrateGuestDataToUser,
  popPendingGuestMigration,
} from '@/lib/authSession'

/**
 * Se monta una sola vez al entrar al dashboard.
 * Si el usuario ahora tiene cuenta real y hay un guestId pendiente,
 * migra los recorridos grabados como invitado a la cuenta real.
 */
export function GuestMigration() {
  const [done, setDone] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      if (done) return

      const guestId = popPendingGuestMigration()
      if (!guestId) return

      const user = await getAuthUserOrNull()
      if (cancelled) return

      // Si el usuario ya no es invitado (tiene cuenta real), migrar sus datos.
      if (user && !isGuestUser(user)) {
        try {
          await migrateGuestDataToUser(guestId, user.id)
          toast.success(
            'Sesión asociada',
            'Tus recorridos grabados como invitado ahora pertenecen a tu cuenta.'
          )
        } catch (err) {
          console.warn('Guest migration failed:', err)
          toast.error(
            'No se pudieron asociar los recorridos',
            'Intenta de nuevo desde Ajustes o contacta soporte.'
          )
        }
      }

      setDone(true)
    })()
    return () => {
      cancelled = true
    }
  }, [done])

  return null
}
