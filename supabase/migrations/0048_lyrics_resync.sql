-- Synced songs take new synchronisations.
--
-- 0046 closed a song to suggestions once it was synced: only an admin could
-- change it. Now anyone signed in can suggest a better synchronisation for it
-- (never a plain text), and approving it replaces the one that is up, unless
-- that one was published after the suggestion was sent.
--
-- Needs 0046. Only replaces the two functions, so it can be run more than once.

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
  -- Once a song has lyrics, only a (new) synchronisation can be suggested:
  -- someone may time it better than the version that is up.
  if current_kind is not null and kind <> 'synced' then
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
-- replace a version that is newer than the suggestion: a text only goes where
-- there is nothing, and a synchronisation replaces another only if that one
-- was published before the suggestion was sent.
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
  current_at timestamptz;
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
  select public.lyrics_lines_kind(l.lines), l.updated_at into current_kind, current_at
  from public.song_lyrics as l where l.song_id = suggestion.song_id;
  if (current_kind is not null and kind <> 'synced')
    or (current_kind = 'synced' and current_at >= suggestion.created_at) then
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
