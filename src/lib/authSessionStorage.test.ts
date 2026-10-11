import { joinChunkedAuthCookie, userFromSupabaseAuthStorage } from '@/lib/authSessionStorage'

describe('userFromSupabaseAuthStorage', () => {
  const session = {
    access_token: 'tok',
    user: { id: 'user-1', email: 'a@b.c' },
  }

  it('lee el usuario de un JSON de sesión', () => {
    const user = userFromSupabaseAuthStorage(JSON.stringify(session))
    expect(user?.id).toBe('user-1')
  })

  it('lee el usuario de una cookie base64 de Supabase', () => {
    const encoded = `base64-${btoa(JSON.stringify(session))}`
    const user = userFromSupabaseAuthStorage(encoded)
    expect(user?.id).toBe('user-1')
  })

  it('junta cookies partidas antes de decodificar', () => {
    const encoded = `base64-${btoa(JSON.stringify(session))}`
    const joined = joinChunkedAuthCookie([encoded.slice(0, 12), encoded.slice(12)])
    expect(userFromSupabaseAuthStorage(joined)?.id).toBe('user-1')
  })

  it('devuelve null si el valor no es una sesión', () => {
    expect(userFromSupabaseAuthStorage('no-es-json')).toBeNull()
    expect(userFromSupabaseAuthStorage('')).toBeNull()
  })
})
