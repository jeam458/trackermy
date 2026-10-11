-- Corrige RLS recursivo en squad_session_members y expone lobby vía RPC seguro.

-- ============================================
-- 1. Políticas sin recursión
-- ============================================
DROP POLICY IF EXISTS "squad_sessions select members" ON public.squad_sessions;
CREATE POLICY "squad_sessions select members"
ON public.squad_sessions FOR SELECT
USING (
    host_user_id = auth.uid()
    OR EXISTS (
        SELECT 1
        FROM public.squad_session_members m
        WHERE m.session_id = id
          AND m.user_id = auth.uid()
          AND m.left_at IS NULL
    )
);
DROP POLICY IF EXISTS "squad_session_members select same session" ON public.squad_session_members;
DROP POLICY IF EXISTS "members_select_own" ON public.squad_session_members;
CREATE POLICY "members_select_own"
ON public.squad_session_members FOR SELECT
USING (user_id = auth.uid());
-- ============================================
-- 2. Lobby completo (todos los riders de la sesión)
-- ============================================
CREATE OR REPLACE FUNCTION public.get_squad_lobby(p_session_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    uid UUID := auth.uid();
    sess public.squad_sessions;
    members_json JSONB;
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    SELECT * INTO sess FROM public.squad_sessions WHERE id = p_session_id;
    IF sess IS NULL THEN
        RAISE EXCEPTION 'Sesión no encontrada';
    END IF;

    IF sess.host_user_id <> uid AND NOT EXISTS (
        SELECT 1
        FROM public.squad_session_members m
        WHERE m.session_id = p_session_id
          AND m.user_id = uid
          AND m.left_at IS NULL
    ) THEN
        RAISE EXCEPTION 'No perteneces a esta sesión';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'session_id', m.session_id,
                'user_id', m.user_id,
                'role', m.role,
                'joined_at', m.joined_at,
                'left_at', m.left_at,
                'attempt_id', m.attempt_id,
                'full_name', p.full_name,
                'avatar_url', p.avatar_url
            )
            ORDER BY
                CASE WHEN m.role = 'host' THEN 0 ELSE 1 END,
                m.joined_at
        ),
        '[]'::jsonb
    )
    INTO members_json
    FROM public.squad_session_members m
    LEFT JOIN public.profiles p ON p.id = m.user_id
    WHERE m.session_id = p_session_id
      AND m.left_at IS NULL;

    RETURN jsonb_build_object(
        'session', to_jsonb(sess),
        'members', members_json,
        'is_host', (sess.host_user_id = uid)
    );
END;
$$;
GRANT EXECUTE ON FUNCTION public.get_squad_lobby(UUID) TO authenticated;
