-- Realtime-Autorisierung für private Raum-Kanäle `raum:<CODE>` (B4).
-- Status: NICHT angewendet. [UNGEPRÜFT] gegen die Supabase-Doku der Realtime-Autorisierung (realtime.messages,
-- realtime.topic(), extension 'broadcast'/'presence'); vor dem Anwenden prüfen.
-- Wirkung: Nur angemeldete Nutzer (auch anonyme Anmeldung = Rolle `authenticated`) dürfen Raum-Kanäle lesen und
-- senden. Erst danach im Client VITE_SUPABASE_PRIVATE=1 setzen (src/net/supabaseEnv.ts).
-- Grenze: Die Regel prüft beim Beitritt, nicht jede Nachricht. Den Absender einer Broadcast-Nachricht
-- (`from`) kann sie nicht an auth.uid() binden (Nutzdaten sind frei wählbar).

alter table if exists realtime.messages enable row level security;

drop policy if exists "raum lesen (angemeldet)" on realtime.messages;
create policy "raum lesen (angemeldet)"
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.topic() like 'raum:%'
    and realtime.messages.extension in ('broadcast', 'presence')
  );

drop policy if exists "raum senden (angemeldet)" on realtime.messages;
create policy "raum senden (angemeldet)"
  on realtime.messages
  for insert
  to authenticated
  with check (
    realtime.topic() like 'raum:%'
    and realtime.messages.extension in ('broadcast', 'presence')
  );
