-- Whether the user has seen the "Acordes" update tour (chords in the
-- lyrics, heart saves to Favoritos, queue undo). Same shape as
-- connect_tour_seen (0041): one boolean per update tour.
alter table public.profiles
  add column if not exists chords_tour_seen boolean default false;
