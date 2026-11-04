-- Supabase creates public.rls_auto_enable() when "Enable automatic RLS" is checked.
-- It is a SECURITY DEFINER function in an exposed schema and PostgreSQL grants EXECUTE to PUBLIC
-- by default, so `anon` could call it as an RPC through the Data API. Only the event trigger needs it.
-- The check keeps the migration valid on databases where the function does not exist.
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
  END IF;
END
$$;
