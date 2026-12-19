-- An optional reason when an admin rejects a submission, shown to the
-- person who sent it on their submit page ("Falta a capa", "Já existe").
alter table public.song_submissions
  add column if not exists reject_reason text;
