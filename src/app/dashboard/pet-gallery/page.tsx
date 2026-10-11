'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { GuardDhPet } from '@/components/pet/GuardDhPet'
import { ALL_PET_EMOTIONS, PET_EMOTION_LABELS, type PetEmotion } from '@/components/pet/guardDhPetTypes'
import {
  DashboardAppTopBar,
  DashboardAppTopBarHeading,
  DASHBOARD_APP_TOP_BAR_ICON_BUTTON_CLASS,
  DashboardAppTopBarTrailingCluster,
} from '@/app/dashboard/components/DashboardAppTopBar'
import { DashboardScreen } from '@/app/dashboard/components/DashboardScreen'
import { cn } from '@/lib/utils'
import { PET_FEATURE_ENABLED } from '@/lib/pet/petRuntimeConfig'

export default function PetGalleryPage() {
  const router = useRouter()

  useEffect(() => {
    if (!PET_FEATURE_ENABLED) router.replace('/dashboard')
  }, [router])

  if (!PET_FEATURE_ENABLED) return null

  return (
    <DashboardScreen
      className="bg-gdh-canvas-2"
      contentMaxWidth="4xl"
      contentClassName="!p-4"
      header={
        <DashboardAppTopBar
          leading={
            <Link
              href="/dashboard"
              className={cn(DASHBOARD_APP_TOP_BAR_ICON_BUTTON_CLASS)}
              aria-label="Volver"
            >
              <ArrowLeft size={22} aria-hidden />
            </Link>
          }
          center={
            <DashboardAppTopBarHeading
              title="Pet GuardDH — galería"
              subtitle={
                <span className="text-center text-[10px] leading-snug sm:text-xs">
                  Mismo rostro (atlas) · crossfade <code className="text-slate-400">animejs</code> en{' '}
                  <code className="text-slate-400">guardDhPetAnime.ts</code> · celdas en{' '}
                  <code className="text-slate-400">guardDhPetRostroFrames.ts</code>
                </span>
              }
            />
          }
          trailing={<DashboardAppTopBarTrailingCluster />}
        />
      }
    >
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {ALL_PET_EMOTIONS.map((e: PetEmotion) => (
          <div
            key={e}
            className="rounded-2xl border border-white/10 bg-slate-900/50 p-4 flex flex-col items-center gap-2 text-center"
          >
            <GuardDhPet emotion={e} size={96} showcase />
            <p className="text-xs font-semibold text-gdh-brand-highlight/90">{PET_EMOTION_LABELS[e]}</p>
            <p className="text-[10px] text-slate-500 font-mono break-all">{e}</p>
          </div>
        ))}
      </div>
    </DashboardScreen>
  )
}
