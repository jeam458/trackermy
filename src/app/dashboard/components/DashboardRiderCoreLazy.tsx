'use client'

import dynamic from 'next/dynamic'

const DashboardRiderCore = dynamic(
  () =>
    import('@/components/ui/DashboardRiderCore').then((m) => ({
      default: m.DashboardRiderCore,
    })),
  { ssr: false }
)

/** Carga diferida del coach/pet para no bloquear el layout servidor ni el primer paint. */
export function DashboardRiderCoreLazy() {
  return <DashboardRiderCore />
}
