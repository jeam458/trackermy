import { PetEmotionRecipeProvider } from '@/components/pet/PetEmotionRecipeContext'
import { DashboardPageTransition } from '@/components/ui/DashboardPageTransition'
import { DashboardAmbientBackground } from '@/components/ui/DashboardAmbientBackground'
import { DashboardRiderCoreLazy } from './components/DashboardRiderCoreLazy'
import { DashboardBottomNav } from './components/DashboardBottomNav'
import { DashboardMainScrollPadding } from './components/DashboardMainScrollPadding'
import { SyncManagerInit } from './components/SyncManagerInit'
import { ConnectionStatusBanner } from './components/ConnectionStatusBanner'
import { CameraTypeSelector } from './components/CameraTypeSelector'
import { GuestModeBanner } from './components/GuestModeBanner'
import { GuestMigration } from './components/GuestMigration'
import { DashboardLocaleProvider } from './components/DashboardLocaleProvider'
import { DashboardSidebarProvider } from '@/lib/dashboard/DashboardSidebarContext'
import { DashboardSidebar } from './components/DashboardSidebar'
import { DashboardPageChromeProvider } from '@/lib/dashboard/DashboardPageChromeContext'
import { Suspense } from 'react'
import { DashboardHardwareBack } from './components/DashboardHardwareBack'
import { LiveRideResume } from './components/LiveRideResume'

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <PetEmotionRecipeProvider>
      <DashboardLocaleProvider>
        <DashboardSidebarProvider>
          <DashboardPageChromeProvider>
          <div className="relative flex h-[100dvh] min-h-[100dvh] flex-col overflow-hidden bg-gdh-canvas-2 text-slate-100">
            <DashboardAmbientBackground />
            <DashboardRiderCoreLazy />
            <SyncManagerInit />
            <ConnectionStatusBanner />
            <CameraTypeSelector />
            <GuestModeBanner />
            <GuestMigration />
            <LiveRideResume />
            <main id="main-content" className="flex-1 flex flex-col min-h-0 relative z-[1]">
              <DashboardPageTransition>
                <DashboardMainScrollPadding>{children}</DashboardMainScrollPadding>
              </DashboardPageTransition>
            </main>
            <DashboardBottomNav />
            <DashboardSidebar />
            <Suspense fallback={null}>
              <DashboardHardwareBack />
            </Suspense>
          </div>
          </DashboardPageChromeProvider>
        </DashboardSidebarProvider>
      </DashboardLocaleProvider>
    </PetEmotionRecipeProvider>
  )
}
