-- Expulsar a un miembro del squad (solo el anfitrión).
CREATE OR REPLACE FUNCTION public.kick_squad_member(
    p_session_id UUID,
    p_user_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    uid UUID := auth.uid();
    host_uid UUID;
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    SELECT host_user_id INTO host_uid
    FROM public.squad_sessions
    WHERE id = p_session_id;

    IF host_uid IS NULL THEN
        RAISE EXCEPTION 'Sesión no encontrada';
    END IF;
    IF host_uid <> uid THEN
        RAISE EXCEPTION 'Solo el anfitrión puede expulsar miembros';
    END IF;
    IF p_user_id = uid THEN
        RAISE EXCEPTION 'No puedes expulsarte a ti mismo';
    END IF;

    -- Marcar como salido (no borrar, para historial).
    UPDATE public.squad_session_members
    SET left_at = NOW()
    WHERE session_id = p_session_id AND user_id = p_user_id;

    -- Eliminar posición en vivo.
    DELETE FROM public.squad_member_positions
    WHERE session_id = p_session_id AND user_id = p_user_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.kick_squad_member(UUID, UUID) TO authenticated;