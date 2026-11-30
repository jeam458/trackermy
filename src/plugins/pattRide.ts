import { registerPlugin } from '@capacitor/core'

export type PattRideLocationStatus = {
  fine: boolean
  coarse: boolean
  background: boolean
  servicesEnabled: boolean
  gpsProviderEnabled: boolean
  networkProviderEnabled: boolean
}

export type PattRideLastKnownLocation = {
  found: boolean
  latitude?: number
  longitude?: number
  accuracy?: number | null
  timestamp?: number
  provider?: string
}

export type PattRidePlugin = {
  requestPostNotifications(): Promise<void>
  isIgnoringBatteryOptimizations(): Promise<{ ignoring: boolean }>
  requestIgnoreBatteryOptimizations(): Promise<void>
  openBatteryOptimizationSettings(): Promise<void>
  getLocationStatus(): Promise<PattRideLocationStatus>
  getLastKnownLocation(): Promise<PattRideLastKnownLocation>
  openLocationSettings(): Promise<void>
}

export const PattRide = registerPlugin<PattRidePlugin>('PattRide')
