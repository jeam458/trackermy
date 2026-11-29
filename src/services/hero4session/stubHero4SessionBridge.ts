import type { Hero4SessionBridge } from './hero4SessionTypes'

const WEB_MSG =
  'En el navegador no hay conexión a GoPro HERO4 Session. Activa la simulación o usa la app móvil.'

const NATIVE_PENDING_MSG =
  'El plugin nativo OpenHero4Session aún no está instalado en este APK/IPA. Regenera la app o usa simulación.'

export function createStubHero4SessionBridge(reason: 'web' | 'native-pending'): Hero4SessionBridge {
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
