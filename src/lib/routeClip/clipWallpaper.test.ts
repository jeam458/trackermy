import { wallpaperMarks } from './clipWallpaper'

describe('clipWallpaper', () => {
  it('repite el mismo fondo para la misma ruta', () => {
    const a = wallpaperMarks('Lomada mollemolle', 720, 1280)
    const b = wallpaperMarks('Lomada mollemolle', 720, 1280)
    expect(a).toEqual(b)
    expect(a.length).toBeGreaterThan(20)
  })

  it('cambia el orden de iconos si cambia la ruta', () => {
    const a = wallpaperMarks('Lomada mollemolle', 720, 1280)
    const b = wallpaperMarks('Casa de campo', 720, 1280)
    expect(a.map((mark) => mark.kind).join(',')).not.toBe(b.map((mark) => mark.kind).join(','))
  })
})
