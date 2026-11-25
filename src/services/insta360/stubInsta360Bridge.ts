import type { Insta360Bridge } from './insta360Types'

const WEB_MSG =
  'En el navegador no hay conexión a Insta360. Activa la simulación o usa la app móvil.'

const NATIVE_PENDING_MSG =
  'El plugin nativo OpenInsta360 aún no está instalado en este APK/IPA. Puedes simular la cámara o continuar sin ella.'

export function createStubInsta360Bridge(reason: 'web' | 'native-pending'): Insta360Bridge {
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
