-- Rules of 0043_song_lyrics.sql, checked against a database that has it.
-- Everything runs in one transaction that is rolled back.
--   psql "$DB" -f supabase/tests/0043_song_lyrics.test.sql
-- Passes when it prints "song_lyrics: ok".
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.local'),
  ('00000000-0000-0000-0000-00000000000c', 'c@test.local'),
  ('00000000-0000-0000-0000-00000000000d', 'd@test.local'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@test.local');
set local role service_role;
update public.profiles set is_admin = true where id = '00000000-0000-0000-0000-0000000000ad';
reset role;

create function public._expect_error(q text, expected text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    if position(expected in sqlerrm) > 0 then return; end if;
    raise exception 'expected "%", got "%"', expected, sqlerrm;
  end;
  raise exception 'expected "%", but it succeeded: %', expected, q;
end $$;

create function public._plain() returns jsonb language sql immutable as $$
  select '[{"t":null,"text":"Linha um"},{"t":null,"text":""},{"t":null,"text":"Linha dois"}]'::jsonb
$$;
create function public._timed() returns jsonb language sql immutable as $$
  select '[{"t":1,"text":"Linha um"},{"t":null,"text":""},{"t":2.5,"text":"Linha dois"}]'::jsonb
$$;

-- What counts as a lyric.
do $$
declare
  kind constant regprocedure := 'public.lyrics_lines_kind(jsonb)';
begin
  assert public.lyrics_lines_kind(public._plain()) = 'text', 'plain';
  assert public.lyrics_lines_kind(public._timed()) = 'synced', 'timed';
  assert public.lyrics_lines_kind(null) is null, 'sql null';
  assert public.lyrics_lines_kind('null') is null, 'json null';
  assert public.lyrics_lines_kind('{"t":1}') is null, 'not an array';
  assert public.lyrics_lines_kind('[]') is null, 'empty';
  assert public.lyrics_lines_kind('[1]') is null, 'not an object';
  assert public.lyrics_lines_kind('[{"t":null,"text":1}]') is null, 'text not a string';
  assert public.lyrics_lines_kind('[{"t":"1","text":"a"}]') is null, 't as a string';
  assert public.lyrics_lines_kind('[{"text":"a"}]') is null, 't missing';
  assert public.lyrics_lines_kind('[{"t":-1,"text":"a"}]') is null, 'negative';
  assert public.lyrics_lines_kind('[{"t":3600,"text":"a"}]') = 'synced', 'last second';
  assert public.lyrics_lines_kind('[{"t":3600.01,"text":"a"}]') is null, 'too late';
  assert public.lyrics_lines_kind('[{"t":2,"text":"a"},{"t":2,"text":"b"}]') = 'synced', 'same time';
  assert public.lyrics_lines_kind('[{"t":null,"text":" "}]') is null, 'only blanks';
  -- An instrumental is a blank line with a time, in synced lyrics only.
  assert public.lyrics_lines_kind('[{"t":1,"text":"a"},{"t":4,"text":""},{"t":9,"text":"b"}]') = 'synced', 'instrumental';
  assert public.lyrics_lines_kind('[{"t":1,"text":"a"},{"t":4,"text":" "}]') = 'synced', 'outro';
  assert public.lyrics_lines_kind('[{"t":null,"text":"a"},{"t":1,"text":" \t"}]') is null, 'instrumental in plain text';
  assert public.lyrics_lines_kind('[{"t":1,"text":"a"},{"t":0.5,"text":""},{"t":2,"text":"b"}]') is null, 'instrumental going backwards';
  assert public.lyrics_lines_kind('[{"t":1,"text":"a"},{"t":4,"text":""},{"t":3,"text":"b"}]') is null, 'line before the instrumental';
  assert public.lyrics_lines_kind('[{"t":1,"text":"a"},{"t":3601,"text":""}]') is null, 'instrumental too late';
  -- A non-breaking space pasted from a document is a blank line, as in the app.
  assert public.lyrics_lines_kind(jsonb_build_array(
    jsonb_build_object('t', 1, 'text', 'a'),
    jsonb_build_object('t', null, 'text', chr(160)))) = 'synced', 'nbsp line';
  assert public.lyrics_lines_kind((select jsonb_agg(jsonb_build_object('t', null, 'text', 'a'))
    from generate_series(1, 300))) = 'text', '300 lines';
  assert public.lyrics_lines_kind((select jsonb_agg(jsonb_build_object('t', null, 'text', 'a'))
    from generate_series(1, 301))) is null, '301 lines';
  assert public.lyrics_lines_kind(jsonb_build_array(
    jsonb_build_object('t', null, 'text', repeat('a', 200)))) = 'text', '200 chars';
  assert public.lyrics_lines_kind(jsonb_build_array(
    jsonb_build_object('t', null, 'text', repeat('a', 201)))) is null, '201 chars';
  assert public.lyrics_lines_kind(jsonb_build_array(
    jsonb_build_object('t', null, 'text', 'a', 'x', repeat('a', 200000)))) is null, 'too big';
  assert (select provolatile from pg_proc where oid = kind) = 'i', 'immutable';
end $$;

-- Signed out.
set local role anon;
select public._expect_error($q$select public.submit_song_lyrics('dev-1', public._plain())$q$, 'permission denied');
select public._expect_error($q$select public.approve_song_lyrics(gen_random_uuid())$q$, 'permission denied');
select public._expect_error($q$select * from public.song_lyrics_submissions$q$, 'permission denied');
select public._expect_error($q$insert into public.song_lyrics (song_id, lines) values ('dev-1', public._plain())$q$, 'permission denied');
select count(*) from public.song_lyrics;
reset role;

-- A, signed in.
set local role authenticated;
set local request.jwt.claims = '{}';
select public._expect_error($q$select public.submit_song_lyrics('dev-1', public._plain())$q$, 'Sign in to send lyrics');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a"}';
select public._expect_error($q$select public.submit_song_lyrics('a b', public._plain())$q$, 'Invalid song');
select public._expect_error($q$select public.submit_song_lyrics(repeat('a', 129), public._plain())$q$, 'Invalid song');
select public._expect_error($q$select public.submit_song_lyrics(null, public._plain())$q$, 'Invalid song');
select public._expect_error($q$select public.submit_song_lyrics('dev-1', '[{"t":1,"text":"a"},{"t":null,"text":"b"}]')$q$, 'Invalid lyrics');
select public._expect_error($q$select public.submit_song_lyrics('dev-1', '[{"t":5,"text":"a"},{"t":2,"text":"b"}]')$q$, 'Invalid lyrics');
select public._expect_error($q$select public.submit_song_lyrics('dev-1', null)$q$, 'Invalid lyrics');
select public._expect_error($q$insert into public.song_lyrics_submissions (song_id, user_id, lines) values ('dev-1', auth.uid(), public._plain())$q$, 'permission denied');
select public._expect_error($q$delete from public.song_lyrics_submissions$q$, 'permission denied');
select public._expect_error($q$insert into public.song_lyrics (song_id, lines) values ('dev-1', public._plain())$q$, 'row-level security');

-- Sending twice leaves one waiting.
select set_config('test.a1', public.submit_song_lyrics('dev-1', public._plain())::text, true);
select set_config('test.a2', public.submit_song_lyrics('dev-1', public._plain())::text, true);
do $$ begin
  assert (select count(*) from public.song_lyrics_submissions where song_id = 'dev-1' and status = 'pending') = 1, 'one pending';
  assert (select status from public.song_lyrics_submissions where id = current_setting('test.a1')::uuid) = 'rejected', 'older replaced';
end $$;

-- B cannot see or decide it.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b"}';
select public._expect_error(format('select public.approve_song_lyrics(%L)', current_setting('test.a2')), 'Admins only');
do $$
declare n int;
begin
  assert (select count(*) from public.song_lyrics_submissions) = 0, 'B sees nothing of A';
  update public.song_lyrics_submissions set status = 'approved';
  get diagnostics n = row_count;
  assert n = 0, 'B updates nothing';
end $$;

-- The admin approves the text.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad"}';
select public._expect_error(format('select public.approve_song_lyrics(%L)', current_setting('test.a1')), 'Suggestion not found');
select public.approve_song_lyrics(current_setting('test.a2')::uuid);
select public._expect_error(format('select public.approve_song_lyrics(%L)', current_setting('test.a2')), 'Suggestion not found');
do $$ begin
  assert (select lines from public.song_lyrics where song_id = 'dev-1') = public._plain(), 'text stored';
  assert (select status from public.song_lyrics_submissions where id = current_setting('test.a2')::uuid) = 'approved', 'marked';
end $$;

-- Once there is text, only a synchronisation is accepted.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b"}';
do $$
declare n int;
begin
  update public.song_lyrics set lines = public._timed() where song_id = 'dev-1';
  get diagnostics n = row_count;
  assert n = 0, 'only admins change approved lyrics';
  delete from public.song_lyrics where song_id = 'dev-1';
  get diagnostics n = row_count;
  assert n = 0, 'only admins remove approved lyrics';
end $$;
select public._expect_error($q$select public.submit_song_lyrics('dev-1', public._plain())$q$, 'Only a synchronisation can be suggested');
select set_config('test.b1', public.submit_song_lyrics('dev-1', public._timed())::text, true);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a"}';
select public.submit_song_lyrics('dev-1', public._timed());

-- Approving a synchronisation settles the song.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad"}';
select public.approve_song_lyrics(current_setting('test.b1')::uuid);
do $$ begin
  assert (select lines from public.song_lyrics where song_id = 'dev-1') = public._timed(), 'synced stored';
  assert (select count(*) from public.song_lyrics_submissions where song_id = 'dev-1' and status = 'pending') = 0, 'others rejected';
end $$;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a"}';
select public._expect_error($q$select public.submit_song_lyrics('dev-1', public._timed())$q$, 'Lyrics already synced');
select public._expect_error($q$select public.submit_song_lyrics('dev-1', public._plain())$q$, 'Lyrics already synced');

-- A waiting text never replaces a synced version written meanwhile.
select set_config('test.a3', public.submit_song_lyrics('dev-3', public._plain())::text, true);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad"}';
insert into public.song_lyrics (song_id, lines) values ('dev-3', public._timed());
select public._expect_error(format('select public.approve_song_lyrics(%L)', current_setting('test.a3')), 'Would replace newer lyrics');
do $$ begin
  assert (select lines from public.song_lyrics where song_id = 'dev-3') = public._timed(), 'unchanged';
end $$;

-- Nor does a waiting suggestion overwrite what an admin saved directly meanwhile.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a"}';
select set_config('test.a6', public.submit_song_lyrics('dev-6', public._timed())::text, true);
select set_config('test.a7', public.submit_song_lyrics('dev-7', public._plain())::text, true);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad"}';
insert into public.song_lyrics (song_id, lines) values
  ('dev-6', '[{"t":2,"text":"Do admin"}]'),
  ('dev-7', '[{"t":null,"text":"Do admin"}]');
select public._expect_error(format('select public.approve_song_lyrics(%L)', current_setting('test.a6')), 'Would replace newer lyrics');
select public._expect_error(format('select public.approve_song_lyrics(%L)', current_setting('test.a7')), 'Would replace newer lyrics');
do $$ begin
  assert (select lines from public.song_lyrics where song_id = 'dev-6') = '[{"t":2,"text":"Do admin"}]', 'synced of the admin kept';
  assert (select lines from public.song_lyrics where song_id = 'dev-7') = '[{"t":null,"text":"Do admin"}]', 'text of the admin kept';
  assert (select status from public.song_lyrics_submissions where id = current_setting('test.a6')::uuid) = 'pending', 'still there to reject';
end $$;

-- An instrumental travels with the suggestion and is published with it.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a"}';
select set_config('test.a8', public.submit_song_lyrics('dev-8',
  '[{"t":1,"text":"a"},{"t":4,"text":""},{"t":9,"text":"b"},{"t":20,"text":""}]')::text, true);
select public._expect_error($q$select public.submit_song_lyrics('dev-8', '[{"t":null,"text":"a"},{"t":4,"text":""}]')$q$, 'Invalid lyrics');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad"}';
select public.approve_song_lyrics(current_setting('test.a8')::uuid);
do $$ begin
  assert (select lines from public.song_lyrics where song_id = 'dev-8')
    = '[{"t":1,"text":"a"},{"t":4,"text":""},{"t":9,"text":"b"},{"t":20,"text":""}]'::jsonb, 'instrumentals stored';
end $$;

-- Approving a text rejects the other texts and keeps the synchronisations.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a"}';
select set_config('test.a4', public.submit_song_lyrics('dev-4', public._plain())::text, true);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b"}';
select set_config('test.b4', public.submit_song_lyrics('dev-4', public._timed())::text, true);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad"}';
select set_config('test.x4', public.submit_song_lyrics('dev-4', public._plain())::text, true);
select public.approve_song_lyrics(current_setting('test.a4')::uuid);
do $$ begin
  assert (select status from public.song_lyrics_submissions where id = current_setting('test.x4')::uuid) = 'rejected', 'other text rejected';
  assert (select status from public.song_lyrics_submissions where id = current_setting('test.b4')::uuid) = 'pending', 'sync still waiting';
end $$;
select public.approve_song_lyrics(current_setting('test.b4')::uuid);
do $$ begin
  assert (select lines from public.song_lyrics where song_id = 'dev-4') = public._timed(), 'text upgraded to synced';
end $$;

-- Even the admin cannot store what the app could not show.
select public._expect_error($q$insert into public.song_lyrics (song_id, lines) values ('dev-5', '[{"t":1,"text":"a"},{"t":null,"text":"b"}]')$q$, 'check constraint');
select public._expect_error($q$insert into public.song_lyrics (song_id, lines) values ('a b', public._plain())$q$, 'check constraint');

-- 30 a day.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c"}';
do $$ begin
  for i in 1..30 loop
    perform public.submit_song_lyrics('day-song', public._plain());
  end loop;
end $$;
select public._expect_error($q$select public.submit_song_lyrics('day-song', public._plain())$q$, 'Too many suggestions today');

-- 10 waiting; replacing one of them is still allowed.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d"}';
do $$ begin
  for i in 1..10 loop
    perform public.submit_song_lyrics('wait-' || i, public._plain());
  end loop;
end $$;
select public.submit_song_lyrics('wait-1', public._plain());
select public._expect_error($q$select public.submit_song_lyrics('wait-11', public._plain())$q$, 'Too many suggestions waiting for approval');

select 'song_lyrics: ok';
rollback;
