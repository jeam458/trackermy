import type { GoProBridge } from './goproTypes'

const WEB_MSG =
  'En el navegador no hay Bluetooth de GoPro. Activa la simulación o usa la app Android (HERO9+).'

const NATIVE_PENDING_MSG =
  'El plugin nativo OpenGoPro aún no está instalado en este APK. Puedes simular la cámara o continuar sin ella.'

export function createStubGoProBridge(reason: 'web' | 'native-pending'): GoProBridge {
  const message = reason === 'web' ? WEB_MSG : NATIVE_PENDING_MSG
  const fail = async (): Promise<never> => {
    throw new Error(message)
  }

  return {
    kind: 'stub',
    isAvailable: () => false,
    scan: fail,
    stopScan: async () => {},
    connect: fail,
    disconnect: async () => {},
    startShutter: fail,
    stopShutter: async () => {},
    subscribeEncodingActive: () => () => {},
  }
}
