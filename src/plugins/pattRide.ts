import { registerPlugin } from '@capacitor/core'

export type PattRidePlugin = {
  requestPostNotifications(): Promise<void>
  isIgnoringBatteryOptimizations(): Promise<{ ignoring: boolean }>
  requestIgnoreBatteryOptimizations(): Promise<void>
  openBatteryOptimizationSettings(): Promise<void>
}

export const PattRide = registerPlugin<PattRidePlugin>('PattRide')
