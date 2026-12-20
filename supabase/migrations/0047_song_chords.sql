-- Song chords. Anyone signed in can send the chords of a song that has an
-- approved lyric (0046), synced or not; an admin approves.
--
-- Chords are a layer of their own, not part of the lyric: a suggestion never
-- moves or breaks the words, and the lyric rule that only admins change a
-- synced version does not reach the chords. Each entry keeps a copy of the
-- text of the line it was written for, and the app shows a line's chords only
-- while the approved lyric still has that text there.
--
-- A layer is a JSON array, one entry per lyric line with chords:
--   {"line": index in the lyric's lines, "text": that line's text,
--    "marks": [{"at": position in code points, "name": "Am"}]}

-- True when the layer is one the app can show. Never raises, so it can guard
-- both tables. apps/web/src/lib/chord-sheet.ts (chordsValid) has the same rules.
create or replace function public.song_chords_valid(chords jsonb)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  -- Whitespace the way JavaScript sees it (its \s and trim() set), spelled
  -- out so the database's locale does not change it.
  space constant text := '[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]';
  entry jsonb;
  mark jsonb;
  line numeric;
  last_line numeric := -1;
  pos numeric;
  last_pos numeric;
  chord text;
begin
  if chords is null or jsonb_typeof(chords) <> 'array' or octet_length(chords::text) >= 200000 then
    return false;
  end if;
  if jsonb_array_length(chords) not between 1 and 300 then
    return false;
  end if;
  for entry in select * from jsonb_array_elements(chords) loop
    if jsonb_typeof(entry) <> 'object'
      or coalesce(jsonb_typeof(entry -> 'line'), '') <> 'number'
      or coalesce(jsonb_typeof(entry -> 'text'), '') <> 'string'
      or coalesce(jsonb_typeof(entry -> 'marks'), '') <> 'array' then
      return false;
    end if;
    -- Whole numbers only, compared as numeric so a huge one cannot overflow.
    -- jsonb keeps 1.0 as written (scale 1): refused, the app never sends it.
    line := (entry -> 'line')::numeric;
    if scale(line) <> 0 or line <= last_line then
      return false;
    end if;
    last_line := line;
    if entry ->> 'text' ~ ('^' || space || '*$') then
      return false;
    end if;
    if jsonb_array_length(entry -> 'marks') not between 1 and 24 then
      return false;
    end if;
    last_pos := -1;
    for mark in select * from jsonb_array_elements(entry -> 'marks') loop
      if jsonb_typeof(mark) <> 'object'
        or coalesce(jsonb_typeof(mark -> 'at'), '') <> 'number'
        or coalesce(jsonb_typeof(mark -> 'name'), '') <> 'string' then
        return false;
      end if;
      pos := (mark -> 'at')::numeric;
      if scale(pos) <> 0 or pos <= last_pos or pos > length(entry ->> 'text') then
        return false;
      end if;
      last_pos := pos;
      chord := mark ->> 'name';
      if length(chord) not between 1 and 20 or chord ~ space then
        return false;
      end if;
    end loop;
  end loop;
  return true;
end;
$$;

-- The chords shown for a song. Public to read; only admins write.
create table if not exists public.song_chords (
  song_id text primary key check (song_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  chords jsonb not null check (public.song_chords_valid(chords)),
  updated_at timestamptz not null default now()
);

alter table public.song_chords enable row level security;

drop policy if exists "song_chords_read" on public.song_chords;
create policy "song_chords_read" on public.song_chords
  for select using (true);

drop policy if exists "song_chords_admin_write" on public.song_chords;
create policy "song_chords_admin_write" on public.song_chords
  for all
  using (exists (select 1 from public.profiles where id = auth.uid() and is_admin = true))
  with check (exists (select 1 from public.profiles where id = auth.uid() and is_admin = true));

revoke all on public.song_chords from anon, authenticated;
grant select on public.song_chords to anon, authenticated;
grant insert, update, delete on public.song_chords to authenticated;

-- The approved chords of one song, or null. Read through the edge cache, as
-- get_song_lyrics is.
create or replace function public.get_song_chords(p_song_id text)
returns jsonb
language sql
stable
set search_path = public
as $$
  select chords from public.song_chords where song_id = p_song_id
$$;

grant execute on function public.get_song_chords(text) to anon, authenticated;

-- Suggestions waiting for (or already given) a decision.
create table if not exists public.song_chords_submissions (
  id uuid primary key default gen_random_uuid(),
  song_id text not null check (song_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  chords jsonb not null check (public.song_chords_valid(chords)),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create index if not exists song_chords_submissions_status_idx
  on public.song_chords_submissions (status, created_at);
create index if not exists song_chords_submissions_user_idx
  on public.song_chords_submissions (user_id, created_at);

alter table public.song_chords_submissions enable row level security;

-- No insert policy: suggestions are created by submit_song_chords() below,
-- which enforces the limits.
drop policy if exists "song_chords_submissions_read_own" on public.song_chords_submissions;
create policy "song_chords_submissions_read_own" on public.song_chords_submissions
  for select using (user_id = auth.uid());

drop policy if exists "song_chords_submissions_admin_read" on public.song_chords_submissions;
create policy "song_chords_submissions_admin_read" on public.song_chords_submissions
  for select using (exists (select 1 from public.profiles where id = auth.uid() and is_admin = true));

drop policy if exists "song_chords_submissions_admin_update" on public.song_chords_submissions;
create policy "song_chords_submissions_admin_update" on public.song_chords_submissions
  for update using (exists (select 1 from public.profiles where id = auth.uid() and is_admin = true));

revoke all on public.song_chords_submissions from anon, authenticated;
grant select, update on public.song_chords_submissions to authenticated;

-- Sends a suggestion and returns its id. Every entry must be written for the
-- lyric as it is now. A person has one waiting per song (sending again
-- replaces it), 10 waiting in all, and may send 30 a day, as with lyrics.
create or replace function public.submit_song_chords(p_song_id text, p_chords jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  lyric jsonb;
  entry jsonb;
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to send chords';
  end if;
  if p_song_id is null or p_song_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    raise exception 'Invalid song';
  end if;
  if not public.song_chords_valid(p_chords) then
    raise exception 'Invalid chords';
  end if;

  select l.lines into lyric from public.song_lyrics as l where l.song_id = p_song_id;
  if lyric is null then
    raise exception 'No lyrics for this song';
  end if;
  for entry in select * from jsonb_array_elements(p_chords) loop
    -- A valid line can be far past any int: compare as numeric before indexing.
    if (case when (entry -> 'line')::numeric < jsonb_array_length(lyric)
      then lyric -> ((entry -> 'line')::numeric::int) ->> 'text' end)
      is distinct from entry ->> 'text' then
      raise exception 'Lyrics changed';
    end if;
  end loop;

  -- One at a time per person, so parallel requests can't slip past the limits.
  -- The prefix keeps these keys apart from the lyrics locks.
  perform pg_advisory_xact_lock(hashtext('chords:' || auth.uid()::text));

  update public.song_chords_submissions as s
  set status = 'rejected'
  where s.user_id = auth.uid() and s.song_id = p_song_id and s.status = 'pending';

  if (
    select count(*) from public.song_chords_submissions as s
    where s.user_id = auth.uid() and s.created_at > now() - interval '1 day'
  ) >= 30 then
    raise exception 'Too many suggestions today';
  end if;
  if (
    select count(*) from public.song_chords_submissions as s
    where s.user_id = auth.uid() and s.status = 'pending'
  ) >= 10 then
    raise exception 'Too many suggestions waiting for approval';
  end if;

  insert into public.song_chords_submissions (song_id, user_id, chords)
  values (p_song_id, auth.uid(), p_chords)
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function public.submit_song_chords(text, jsonb) from public, anon;
grant execute on function public.submit_song_chords(text, jsonb) to authenticated;

-- Publishes a suggestion: it replaces the song's whole layer. Other waiting
-- suggestions stay for the admin to decide. The text is not checked again:
-- the app hides any line whose text changed since.
create or replace function public.approve_song_chords(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  song text;
  suggestion public.song_chords_submissions;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin = true) then
    raise exception 'Admins only';
  end if;

  -- One approval at a time per song, then read the suggestion again.
  select s.song_id into song from public.song_chords_submissions as s where s.id = p_id;
  perform pg_advisory_xact_lock(hashtext('chords:' || song));
  select * into suggestion from public.song_chords_submissions as s
  where s.id = p_id and s.status = 'pending'
  for update;
  if not found then
    raise exception 'Suggestion not found';
  end if;

  insert into public.song_chords (song_id, chords)
  values (suggestion.song_id, suggestion.chords)
  on conflict (song_id) do update set chords = excluded.chords, updated_at = now();

  update public.song_chords_submissions set status = 'approved' where id = p_id;
end;
$$;

revoke all on function public.approve_song_chords(uuid) from public, anon;
grant execute on function public.approve_song_chords(uuid) to authenticated;
