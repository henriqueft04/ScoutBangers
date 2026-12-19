-- Ask new users whether to share their activity instead of sharing it
-- by default. Many listeners are minors; their name, photo, live
-- listening and agrupamento shouldn't be public until they say so.
--
-- privacy_chosen: false until the user answers the first-sign-in
-- question. Existing users count as having chosen (they keep whatever
-- share_activity they have now), so the column is added as true and
-- only then defaulted to false for new rows.
alter table public.profiles
  add column if not exists privacy_chosen boolean not null default true;
alter table public.profiles
  alter column privacy_chosen set default false;

-- New profiles stay hidden until they answer.
alter table public.profiles
  alter column share_activity set default false;
