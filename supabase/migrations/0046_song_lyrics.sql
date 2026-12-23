-- Song lyrics. Anyone signed in can send the words of a song, or time them to
-- the music (karaoke); an admin approves. Once a song has a synced version no
-- more suggestions are taken and only admins change it. Songs live in Google
-- Drive, not in a table, so lyrics are attached to the Drive file id.
--
-- A lyric is a JSON array of {"t": seconds | null, "text": string}. A blank
-- text separates stanzas; in a synced lyric it may have a time too: an
-- instrumental, from there until the next line.

-- 'synced' (every sung line timed), 'text' (none timed) or null (not a lyric).
-- Never raises, so it can guard both tables. apps/web/src/lib/synced-lyrics.ts
-- has the same rules.
create or replace function public.lyrics_lines_kind(lines jsonb)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  line jsonb;
  t numeric;
  last_t numeric := 0;
  sung int := 0;
  timed int := 0;
  pauses int := 0;
begin
  if lines is null or jsonb_typeof(lines) <> 'array' or octet_length(lines::text) > 200000 then
    return null;
  end if;
  if jsonb_array_length(lines) not between 1 and 300 then
    return null;
  end if;
  for line in select * from jsonb_array_elements(lines) loop
    if jsonb_typeof(line) <> 'object'
      or coalesce(jsonb_typeof(line -> 'text'), '') <> 'string'
      or coalesce(jsonb_typeof(line -> 't'), '') not in ('number', 'null')
      or length(line ->> 'text') > 200 then
      return null;
    end if;
    t := (line ->> 't')::numeric;
    -- Blank the way the app sees it (any whitespace, not only spaces). A blank
    -- line with a time is an instrumental: allowed in synced lyrics only.
    if line ->> 'text' ~ '^\s*$' then
      if t is not null then
        if t < last_t or t > 3600 then return null; end if;
        last_t := t;
        pauses := pauses + 1;
      end if;
      continue;
    end if;
    sung := sung + 1;
    if t is not null then
      if t < last_t or t > 3600 then return null; end if;
      last_t := t;
      timed := timed + 1;
    end if;
  end loop;
  if sung = 0 then return null; end if;
  if timed = 0 then return case when pauses = 0 then 'text' end; end if;
  if timed = sung then return 'synced'; end if;
  return null;
end;
$$;

-- The lyrics shown for a song. Public to read; only admins write.
create table if not exists public.song_lyrics (
  song_id text primary key check (song_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  lines jsonb not null check (public.lyrics_lines_kind(lines) is not null),
  updated_at timestamptz not null default now()
);

alter table public.song_lyrics enable row level security;

drop policy if exists "song_lyrics_read" on public.song_lyrics;
create policy "song_lyrics_read" on public.song_lyrics
  for select using (true);

drop policy if exists "song_lyrics_admin_write" on public.song_lyrics;
create policy "song_lyrics_admin_write" on public.song_lyrics
  for all
  using (exists (select 1 from public.profiles where id = auth.uid() and is_admin = true))
  with check (exists (select 1 from public.profiles where id = auth.uid() and is_admin = true));

revoke all on public.song_lyrics from anon, authenticated;
grant select on public.song_lyrics to anon, authenticated;
grant insert, update, delete on public.song_lyrics to authenticated;

-- The approved lines of one song, or null. The app reads them through
-- /api/song-lyrics, whose edge cache calls this: the database is asked about
-- a song once per data center every few minutes, not once per listener.
create or replace function public.get_song_lyrics(p_song_id text)
returns jsonb
language sql
stable
set search_path = public
as $$
  select lines from public.song_lyrics where song_id = p_song_id
$$;

grant execute on function public.get_song_lyrics(text) to anon, authenticated;

-- Suggestions waiting for (or already given) a decision.
create table if not exists public.song_lyrics_submissions (
  id uuid primary key default gen_random_uuid(),
  song_id text not null check (song_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  lines jsonb not null check (public.lyrics_lines_kind(lines) is not null),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create index if not exists song_lyrics_submissions_status_idx
  on public.song_lyrics_submissions (status, created_at);
create index if not exists song_lyrics_submissions_user_idx
  on public.song_lyrics_submissions (user_id, created_at);

alter table public.song_lyrics_submissions enable row level security;

-- No insert policy: suggestions are created by submit_song_lyrics() below,
-- which enforces the limits.
drop policy if exists "song_lyrics_submissions_read_own" on public.song_lyrics_submissions;
create policy "song_lyrics_submissions_read_own" on public.song_lyrics_submissions
  for select using (user_id = auth.uid());

drop policy if exists "song_lyrics_submissions_admin_read" on public.song_lyrics_submissions;
create policy "song_lyrics_submissions_admin_read" on public.song_lyrics_submissions
  for select using (exists (select 1 from public.profiles where id = auth.uid() and is_admin = true));

drop policy if exists "song_lyrics_submissions_admin_update" on public.song_lyrics_submissions;
create policy "song_lyrics_submissions_admin_update" on public.song_lyrics_submissions
  for update using (exists (select 1 from public.profiles where id = auth.uid() and is_admin = true));

revoke all on public.song_lyrics_submissions from anon, authenticated;
grant select, update on public.song_lyrics_submissions to authenticated;

-- Sends a suggestion and returns its id. A person has one waiting per song
-- (sending again replaces it), 10 waiting in all, and may send 30 a day.
create or replace function public.submit_song_lyrics(p_song_id text, p_lines jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  kind text := public.lyrics_lines_kind(p_lines);
  current_kind text;
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to send lyrics';
  end if;
  if p_song_id is null or p_song_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    raise exception 'Invalid song';
  end if;
  if kind is null then
    raise exception 'Invalid lyrics';
  end if;

  select public.lyrics_lines_kind(l.lines) into current_kind
  from public.song_lyrics as l where l.song_id = p_song_id;
  if current_kind = 'synced' then
    raise exception 'Lyrics already synced';
  end if;
  if current_kind = 'text' and kind <> 'synced' then
    raise exception 'Only a synchronisation can be suggested';
  end if;

  -- One at a time per person, so parallel requests can't slip past the limits.
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));

  update public.song_lyrics_submissions as s
  set status = 'rejected'
  where s.user_id = auth.uid() and s.song_id = p_song_id and s.status = 'pending';

  if (
    select count(*) from public.song_lyrics_submissions as s
    where s.user_id = auth.uid() and s.created_at > now() - interval '1 day'
  ) >= 30 then
    raise exception 'Too many suggestions today';
  end if;
  if (
    select count(*) from public.song_lyrics_submissions as s
    where s.user_id = auth.uid() and s.status = 'pending'
  ) >= 10 then
    raise exception 'Too many suggestions waiting for approval';
  end if;

  insert into public.song_lyrics_submissions (song_id, user_id, lines)
  values (p_song_id, auth.uid(), p_lines)
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function public.submit_song_lyrics(text, jsonb) from public, anon;
grant execute on function public.submit_song_lyrics(text, jsonb) to authenticated;

-- Publishes a suggestion and settles the others for the same song: a synced
-- version rejects them all, a text rejects only the other texts. It refuses to
-- replace a version that is newer than the suggestion.
create or replace function public.approve_song_lyrics(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  song text;
  suggestion public.song_lyrics_submissions;
  kind text;
  current_kind text;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin = true) then
    raise exception 'Admins only';
  end if;

  -- One approval at a time per song, then read the suggestion again.
  select s.song_id into song from public.song_lyrics_submissions as s where s.id = p_id;
  perform pg_advisory_xact_lock(hashtext(song));
  select * into suggestion from public.song_lyrics_submissions as s
  where s.id = p_id and s.status = 'pending'
  for update;
  if not found then
    raise exception 'Suggestion not found';
  end if;

  -- The same rules as submit_song_lyrics, now that the song is locked: an
  -- admin may have saved a version since this one was sent.
  kind := public.lyrics_lines_kind(suggestion.lines);
  select public.lyrics_lines_kind(l.lines) into current_kind
  from public.song_lyrics as l where l.song_id = suggestion.song_id;
  if current_kind = 'synced' or (current_kind = 'text' and kind <> 'synced') then
    raise exception 'Would replace newer lyrics';
  end if;

  insert into public.song_lyrics (song_id, lines)
  values (suggestion.song_id, suggestion.lines)
  on conflict (song_id) do update set lines = excluded.lines, updated_at = now();

  update public.song_lyrics_submissions set status = 'approved' where id = p_id;
  update public.song_lyrics_submissions as s
  set status = 'rejected'
  where s.song_id = suggestion.song_id and s.status = 'pending'
    and (kind = 'synced' or public.lyrics_lines_kind(s.lines) = 'text');
end;
$$;

revoke all on function public.approve_song_lyrics(uuid) from public, anon;
grant execute on function public.approve_song_lyrics(uuid) to authenticated;
