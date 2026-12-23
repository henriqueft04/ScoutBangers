-- Whether the user has seen the "Karaoke" update tour (synced lyrics,
-- the instrumental version, automatic lyrics). Same shape as
-- chords_tour_seen (0045): one boolean per update tour.
alter table public.profiles
  add column if not exists karaoke_tour_seen boolean default false;
