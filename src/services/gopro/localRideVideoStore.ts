const DB_NAME = 'patt-local-ride-videos'
const STORE = 'clips'
const VERSION = 1

export type LocalRideClip = {
  id: string
  rideSessionId: string
  attemptId?: string | null
  name: string
  path: string
  webSrc: string
  size: number
  partIndex: number
  createdAt: number
  uploadedAt?: number
  /** Desfase vídeo ↔ GPS (ms) para sincronización. */
  videoGpsOffsetMs?: number
  /** Rotación de vista (0/90/180/270) guardada por el usuario. */
  rotationDeg?: number
  /** Usuario propietario del clip (edición solo para él). */
  ownerId?: string | null
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('rideSessionId', 'rideSessionId', { unique: false })
        store.createIndex('createdAt', 'createdAt', { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB GoPro'))
  })
}

export async function saveLocalRideClips(clips: LocalRideClip[]): Promise<void> {
  if (clips.length === 0) return
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    const store = tx.objectStore(STORE)
    for (const c of clips) store.put(c)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function markLocalRideClipUploaded(id: string): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    const store = tx.objectStore(STORE)
    const req = store.get(id)
    req.onsuccess = () => {
      const row = req.result as LocalRideClip | undefined
      if (row) store.put({ ...row, uploadedAt: Date.now() })
    }
    req.onerror = () => reject(req.error ?? new Error('No se pudo leer el clip'))
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('No se pudo marcar el clip'))
  })
}

export async function updateLocalRideClipRotation(
  id: string,
  rotationDeg: number,
): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    const store = tx.objectStore(STORE)
    const req = store.get(id)
    req.onsuccess = () => {
      const row = req.result as LocalRideClip | undefined
      if (row) store.put({ ...row, rotationDeg })
    }
    req.onerror = () => reject(req.error ?? new Error('No se pudo leer el clip'))
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('No se pudo guardar la rotación'))
  })
}

export async function listLocalRideClips(): Promise<LocalRideClip[]> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).index('createdAt').getAll()
    req.onsuccess = () => {
      const rows = (req.result as LocalRideClip[]) ?? []
      resolve(rows.sort((a, b) => b.createdAt - a.createdAt))
    }
    req.onerror = () => reject(req.error)
  })
}
