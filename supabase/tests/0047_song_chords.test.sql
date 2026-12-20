-- Rules of 0047_song_chords.sql, checked against a database that has it.
-- Everything runs in one transaction that is rolled back.
--   psql "$DB" -f supabase/tests/0047_song_chords.test.sql   (from the repository root)
-- Passes when it prints "song_chords: ok".
-- What counts as a chord layer is checked with the cases the app's tests use too.
-- Song ids start with chx- so they never meet real rows of a dev database.
\set ON_ERROR_STOP on
\set cases `cat apps/web/tests/chords-valid-cases.json`
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.local'),
  ('00000000-0000-0000-0000-00000000000c', 'c@test.local'),
  ('00000000-0000-0000-0000-00000000000d', 'd@test.local'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@test.local');
set local role service_role;
update public.profiles set is_admin = true where id = '00000000-0000-0000-0000-0000000000ad';
-- Approved lyrics: a text one, a synced one, and plain ones for the limits.
insert into public.song_lyrics (song_id, lines) values
  ('chx-text', '[{"t":null,"text":"Acordei com o mar"},{"t":null,"text":""},{"t":null,"text":"Há sempre um verso"}]'),
  ('chx-sync', '[{"t":1,"text":"Acordei com o mar"},{"t":null,"text":""},{"t":2.5,"text":"Há sempre um verso"}]');
insert into public.song_lyrics (song_id, lines)
select 'chx-' || x, '[{"t":null,"text":"Acordei com o mar"}]'
from (select 'day' as x union all select 'w' || i from generate_series(1, 11) as i) as s;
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

create function public._ch() returns jsonb language sql immutable as $$
  select '[{"line":0,"text":"Acordei com o mar","marks":[{"at":0,"name":"Am"},{"at":14,"name":"G"}]},{"line":2,"text":"Há sempre um verso","marks":[{"at":0,"name":"Dm"}]}]'::jsonb
$$;
create function public._ch2() returns jsonb language sql immutable as $$
  select '[{"line":2,"text":"Há sempre um verso","marks":[{"at":3,"name":"C#m7/G#"}]}]'::jsonb
$$;
create function public._one() returns jsonb language sql immutable as $$
  select '[{"line":0,"text":"Acordei com o mar","marks":[{"at":0,"name":"Am"}]}]'::jsonb
$$;

-- What counts as a chord layer: the cases shared with apps/web/tests/chord-sheet.test.mjs.
-- (psql does not fill in :'cases' inside $$, so the cases go through a table.)
create temp table _cases on commit drop as select c from jsonb_array_elements(:'cases'::jsonb) as c;
do $$
declare
  valid constant regprocedure := 'public.song_chords_valid(jsonb)';
  c jsonb;
  n int := 0;
begin
  for c in select _cases.c from _cases loop
    assert public.song_chords_valid(c -> 'chords') = (c ->> 'valid')::boolean,
      format('%s: expected %s', c ->> 'name', c ->> 'valid');
    n := n + 1;
  end loop;
  assert n >= 20, 'cases loaded';
  -- Shapes and numbers the app's JSON.parse cannot tell apart, or never sends.
  assert public.song_chords_valid(null) = false, 'sql null';
  assert public.song_chords_valid('[{"line":1.0,"text":"a","marks":[{"at":0,"name":"C"}]}]') = false, 'line 1.0';
  assert public.song_chords_valid('[{"line":0,"text":"a","marks":[{"at":1.0,"name":"C"}]}]') = false, 'at 1.0';
  assert public.song_chords_valid('[{"line":1e0,"text":"a","marks":[{"at":1E+0,"name":"C"}]}]') = true, '1e0 is 1';
  assert public.song_chords_valid('[{"line":1e30,"text":"a","marks":[{"at":0,"name":"C"}]}]') = true, 'huge line, no overflow';
  assert public.song_chords_valid('[{"line":"0","text":"a","marks":[{"at":0,"name":"C"}]}]') = false, 'line as a string';
  assert public.song_chords_valid('[{"line":0,"text":"a","marks":[{"at":"0","name":"C"}]}]') = false, 'at as a string';
  assert public.song_chords_valid('[{"line":0,"text":1,"marks":[{"at":0,"name":"C"}]}]') = false, 'text as a number';
  assert public.song_chords_valid('[{"line":0,"text":"a","marks":[{"at":0,"name":7}]}]') = false, 'name as a number';
  assert public.song_chords_valid('[{"line":0,"text":"a","marks":{"at":0,"name":"C"}}]') = false, 'marks not an array';
  assert public.song_chords_valid('[{"line":0,"text":"a","marks":[null]}]') = false, 'mark not an object';
  assert public.song_chords_valid('[1]') = false, 'entry not an object';
  assert public.song_chords_valid('[{"line":0,"text":"\ufeff\u00a0","marks":[{"at":0,"name":"C"}]}]') = false, 'blank the way JS trims';
  assert public.song_chords_valid('[{"line":0,"text":"a","marks":[{"at":0,"name":"A\u00a0m"}]}]') = false, 'no-break space in a name';
  assert public.song_chords_valid('[{"line":0,"text":"a","marks":[{"at":0,"name":"A\ufeffm"}]}]') = false, 'BOM in a name';
  assert public.song_chords_valid(jsonb_build_array(jsonb_build_object(
    'line', 0, 'text', 'a', 'marks', jsonb_build_array(jsonb_build_object('at', 0, 'name', 'C')),
    'x', repeat('a', 200000)))) = false, 'too big';
  assert (select provolatile from pg_proc where oid = valid) = 'i', 'immutable';
end $$;

-- The writing functions run as their owner, with a fixed search_path, and
-- lock with keys of their own so they never wait on the lyrics locks.
do $$
declare
  f regprocedure;
begin
  foreach f in array array['public.submit_song_chords(text,jsonb)', 'public.approve_song_chords(uuid)']::regprocedure[] loop
    assert (select prosecdef from pg_proc where oid = f), f::text || ' security definer';
    assert (select 'search_path=public' = any(proconfig) from pg_proc where oid = f), f::text || ' search_path';
    assert (select prosrc like '%''chords:'' ||%' from pg_proc where oid = f), f::text || ' chords: lock key';
  end loop;
end $$;

-- Signed out.
set local role anon;
select public._expect_error($q$select public.submit_song_chords('chx-text', public._ch())$q$, 'permission denied');
select public._expect_error($q$select public.approve_song_chords(gen_random_uuid())$q$, 'permission denied');
select public._expect_error($q$select * from public.song_chords_submissions$q$, 'permission denied');
select public._expect_error($q$insert into public.song_chords_submissions (song_id, user_id, chords) values ('chx-text', gen_random_uuid(), public._ch())$q$, 'permission denied');
select public._expect_error($q$insert into public.song_chords (song_id, chords) values ('chx-text', public._ch())$q$, 'permission denied');
select public._expect_error($q$delete from public.song_chords$q$, 'permission denied');
select count(*) from public.song_chords;
reset role;

-- A, signed in.
set local role authenticated;
set local request.jwt.claims = '{}';
select public._expect_error($q$select public.submit_song_chords('chx-text', public._ch())$q$, 'Sign in to send chords');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a"}';
select public._expect_error($q$select public.submit_song_chords('a b', public._ch())$q$, 'Invalid song');
select public._expect_error($q$select public.submit_song_chords(repeat('a', 129), public._ch())$q$, 'Invalid song');
select public._expect_error($q$select public.submit_song_chords(null, public._ch())$q$, 'Invalid song');
select public._expect_error($q$select public.submit_song_chords('chx-text', null)$q$, 'Invalid chords');
select public._expect_error($q$select public.submit_song_chords('chx-text', '[]')$q$, 'Invalid chords');
select public._expect_error($q$select public.submit_song_chords('chx-text', '[{"line":0,"text":"Acordei com o mar","marks":[{"at":1.0,"name":"Am"}]}]')$q$, 'Invalid chords');
select public._expect_error($q$select public.submit_song_chords('chx-none', public._ch())$q$, 'No lyrics for this song');
-- Text differs, line past the end, line far past the end (no integer overflow), a blank line.
select public._expect_error($q$select public.submit_song_chords('chx-text', '[{"line":0,"text":"Acordei com o Mar","marks":[{"at":0,"name":"Am"}]}]')$q$, 'Lyrics changed');
select public._expect_error($q$select public.submit_song_chords('chx-text', '[{"line":3,"text":"Acordei com o mar","marks":[{"at":0,"name":"Am"}]}]')$q$, 'Lyrics changed');
select public._expect_error($q$select public.submit_song_chords('chx-text', '[{"line":1e30,"text":"Acordei com o mar","marks":[{"at":0,"name":"Am"}]}]')$q$, 'Lyrics changed');
select public._expect_error($q$select public.submit_song_chords('chx-text', '[{"line":1,"text":"Acordei com o mar","marks":[{"at":0,"name":"Am"}]}]')$q$, 'Lyrics changed');
select public._expect_error($q$insert into public.song_chords_submissions (song_id, user_id, chords) values ('chx-text', auth.uid(), public._ch())$q$, 'permission denied');
select public._expect_error($q$delete from public.song_chords_submissions$q$, 'permission denied');
select public._expect_error($q$insert into public.song_chords (song_id, chords) values ('chx-text', public._ch())$q$, 'row-level security');

-- A synced lyric takes chords too: they are a layer of their own.
select set_config('test.async', public.submit_song_chords('chx-sync', public._ch())::text, true);

-- B waits on the same song; A sending twice leaves one of A's waiting and B's untouched.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b"}';
select set_config('test.b1', public.submit_song_chords('chx-text', public._ch2())::text, true);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a"}';
select set_config('test.a1', public.submit_song_chords('chx-text', public._one())::text, true);
select set_config('test.a2', public.submit_song_chords('chx-text', public._ch())::text, true);
do $$ begin
  assert (select count(*) from public.song_chords_submissions where song_id = 'chx-text') = 2, 'A sees only their own';
  assert (select status from public.song_chords_submissions where id = current_setting('test.a1')::uuid) = 'rejected', 'older replaced';
  assert (select status from public.song_chords_submissions where id = current_setting('test.a2')::uuid) = 'pending', 'newer waiting';
end $$;

-- B cannot see, change or decide A's.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b"}';
select public._expect_error(format('select public.approve_song_chords(%L)', current_setting('test.a2')), 'Admins only');
do $$
declare n int;
begin
  assert (select count(*) from public.song_chords_submissions) = 1, 'B sees only their own';
  assert (select status from public.song_chords_submissions where id = current_setting('test.b1')::uuid) = 'pending', 'B not replaced by A';
  update public.song_chords_submissions set status = 'approved';
  get diagnostics n = row_count;
  assert n = 0, 'B updates nothing';
end $$;

-- The admin approves A's: the layer is replaced, B's stays waiting.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad"}';
select public._expect_error(format('select public.approve_song_chords(%L)', current_setting('test.a1')), 'Suggestion not found');
select public._expect_error('select public.approve_song_chords(gen_random_uuid())', 'Suggestion not found');
select public.approve_song_chords(current_setting('test.a2')::uuid);
select public._expect_error(format('select public.approve_song_chords(%L)', current_setting('test.a2')), 'Suggestion not found');
do $$ begin
  assert (select chords from public.song_chords where song_id = 'chx-text') = public._ch(), 'layer stored';
  assert (select status from public.song_chords_submissions where id = current_setting('test.a2')::uuid) = 'approved', 'marked';
  assert (select status from public.song_chords_submissions where id = current_setting('test.b1')::uuid) = 'pending', 'others still waiting';
end $$;
select public.approve_song_chords(current_setting('test.b1')::uuid);
do $$ begin
  assert (select chords from public.song_chords where song_id = 'chx-text') = public._ch2(), 'layer replaced';
end $$;

-- Only admins change or remove an approved layer.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b"}';
do $$
declare n int;
begin
  update public.song_chords set chords = public._one() where song_id = 'chx-text';
  get diagnostics n = row_count;
  assert n = 0, 'only admins change chords';
  delete from public.song_chords where song_id = 'chx-text';
  get diagnostics n = row_count;
  assert n = 0, 'only admins remove chords';
end $$;

-- The admin saves and deletes directly, but not what the app could not show.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad"}';
insert into public.song_chords (song_id, chords) values ('chx-sync', public._one())
  on conflict (song_id) do update set chords = excluded.chords, updated_at = now();
insert into public.song_chords (song_id, chords) values ('chx-sync', public._ch())
  on conflict (song_id) do update set chords = excluded.chords, updated_at = now();
do $$
declare n int;
begin
  assert (select chords from public.song_chords where song_id = 'chx-sync') = public._ch(), 'admin upsert';
  delete from public.song_chords where song_id = 'chx-sync';
  get diagnostics n = row_count;
  assert n = 1, 'admin delete';
end $$;
select public._expect_error($q$insert into public.song_chords (song_id, chords) values ('chx-w1', '[]')$q$, 'check constraint');
select public._expect_error($q$insert into public.song_chords (song_id, chords) values ('a b', public._ch())$q$, 'check constraint');

-- 30 a day.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c"}';
do $$ begin
  for i in 1..30 loop
    perform public.submit_song_chords('chx-day', public._one());
  end loop;
end $$;
select public._expect_error($q$select public.submit_song_chords('chx-day', public._one())$q$, 'Too many suggestions today');

-- 10 waiting; replacing one of them is still allowed.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d"}';
do $$ begin
  for i in 1..10 loop
    perform public.submit_song_chords('chx-w' || i, public._one());
  end loop;
end $$;
select public.submit_song_chords('chx-w1', public._one());
select public._expect_error($q$select public.submit_song_chords('chx-w11', public._one())$q$, 'Too many suggestions waiting for approval');

-- get_song_chords: what the edge function serves, readable by anyone.
set local role service_role;
insert into public.song_chords (song_id, chords) values ('chx-read', public._ch());
set local role anon;
select 1 / (select count(*) from (select 1 where public.get_song_chords('chx-read') = public._ch()) x);
select 1 / (select count(*) from (select 1 where public.get_song_chords('chx-nobody') is null) x);
reset role;

select 'song_chords: ok';
rollback;
