begin;

-- Supabase installations can grant Data API roles table access by default.
-- Directory lookups and edits use the server-side service role.
revoke all on table public.employee_transport_directory from public, anon, authenticated;

commit;
