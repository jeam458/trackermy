'use client'

import { useState } from 'react'
import { Camera, Bluetooth } from 'lucide-react'
import { getCameraType, type CameraType } from '@/services/camera/cameraManager'
import { CameraConnectionModal } from './CameraConnectionModal'

/**
 * Chip de cámara en la esquina superior derecha.
 * Al hacer click abre el modal para escanear y conectar GoPro o Insta360.
 */
export function CameraTypeSelector() {
  const [open, setOpen] = useState(false)
  const type = getCameraType()
  const isGoPro = type === 'gopro'

  return (
    <div className="fixed top-4 right-4 z-[60]">
      <button
        onClick={() => setOpen(true)}
        className="rounded-lg border border-white/10 bg-black/60 p-1.5 backdrop-blur-md shadow-lg hover:bg-white/5 transition-colors"
      >
        {isGoPro ? (
          <Camera size={15} className="shrink-0 text-white" />
        ) : (
          <Bluetooth size={15} className="shrink-0 text-white" />
        )}
      </button>
      <CameraConnectionModal open={open} onClose={() => setOpen(false)} />
    </div>
  )
}
