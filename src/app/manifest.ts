import type { MetadataRoute } from 'next'

export const dynamic = 'force-static'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'BLU3',
    short_name: 'BLU3',
    description: 'Tu compañero de descenso: rutas, actividad y ranking — con BLU3 en el cerro.',
    start_url: '/',
    display: 'standalone',
    background_color: '#141a16',
    theme_color: '#507DA0',
    icons: [
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  }
}
