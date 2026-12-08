-- RecruitAI — migrasi fitur (v3.1): embedding semantik, talent pool (catatan & tag), tim, template email,
-- self-scheduling, antrean analisis. Aman diulang. Semua bagian OPSIONAL bagi backend: bila belum dijalankan,
-- fitur terkait mengembalikan 501 / jatuh ke perilaku sebelumnya, fitur lain tetap jalan.
-- Jalankan SETELAH 20261201000000_recruitai_hardening.sql.

-- ─────────────────────────────────────────────────────────────
-- 1. Embedding semantik (pgvector). Dimensi 768 = outputDimensionality di embeddingService.
--    Di Supabase: Database → Extensions → "vector" (atau perintah di bawah).
-- ─────────────────────────────────────────────────────────────
create extension if not exists vector with schema extensions;
alter table public.resume_analysis add column if not exists embedding extensions.vector(768);

-- Pencarian talent pool: kemiripan kosinus antara query dan CV pelamar company tertentu.
create or replace function public.match_applications(query_embedding extensions.vector(768), p_company uuid, match_count int default 100)
returns table (application_id uuid, similarity float)
language sql stable
set search_path = public, extensions   -- operator <=> ada di schema "extensions"
as $$
  select ra.application_id, (1 - (ra.embedding <=> query_embedding))::float as similarity
  from public.resume_analysis ra
  join public.applications a on a.id = ra.application_id
  join public.jobs j on j.id = a.job_id
  where j.company_id = p_company and ra.embedding is not null
  order by ra.embedding <=> query_embedding
  limit match_count;
$$;
-- Hanya backend (service_role) yang boleh memanggil.
revoke all on function public.match_applications(extensions.vector, uuid, int) from public, anon, authenticated;
grant execute on function public.match_applications(extensions.vector, uuid, int) to service_role;

-- Indeks ANN (aktifkan bila pelamar > ~10 ribu; di bawah itu scan penuh sudah cepat):
-- create index if not exists resume_analysis_embedding_idx on public.resume_analysis using hnsw (embedding extensions.vector_cosine_ops);

-- ─────────────────────────────────────────────────────────────
-- 2. Talent pool: tag & catatan internal HR (tidak terlihat kandidat)
-- ─────────────────────────────────────────────────────────────
alter table public.applications add column if not exists tags text[] not null default '{}';
create index if not exists applications_tags_idx on public.applications using gin (tags);

create table if not exists public.application_notes (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  author_id      uuid not null,
  body           text not null,
  created_at     timestamptz not null default now()
);
create index if not exists application_notes_app_idx on public.application_notes (application_id, created_at desc);
alter table public.application_notes enable row level security;   -- tanpa policy = hanya service_role

-- ─────────────────────────────────────────────────────────────
-- 3. Template email per company
-- ─────────────────────────────────────────────────────────────
create table if not exists public.email_templates (
  company_id uuid not null references public.companies(id) on delete cascade,
  type       text not null check (type in ('offer', 'rejection', 'onboarding')),
  subject    text not null,
  body       text not null,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (company_id, type)
);
alter table public.email_templates enable row level security;

-- ─────────────────────────────────────────────────────────────
-- 4. Self-scheduling interview
-- ─────────────────────────────────────────────────────────────
create table if not exists public.interview_slot_offers (
  id               uuid primary key default gen_random_uuid(),
  application_id   uuid not null references public.applications(id) on delete cascade,
  created_by       uuid,
  slots            jsonb not null,                 -- array ISO-8601
  duration_minutes int not null default 60,
  type             text not null default 'online',
  location         text,
  notes            text,
  status           text not null default 'open' check (status in ('open', 'picked', 'cancelled')),
  picked_slot      timestamptz,
  interview_id     uuid,
  created_at       timestamptz not null default now()
);
create index if not exists slot_offers_app_idx on public.interview_slot_offers (application_id, status);
-- Maksimal SATU tawaran terbuka per lamaran (cegah balapan dua HR).
create unique index if not exists slot_offers_one_open_uidx on public.interview_slot_offers (application_id) where status = 'open';
alter table public.interview_slot_offers enable row level security;

-- ─────────────────────────────────────────────────────────────
-- 5. Antrean analisis (retry otomatis bila AI sedang down saat apply)
-- ─────────────────────────────────────────────────────────────
create table if not exists public.analysis_queue (
  application_id uuid primary key references public.applications(id) on delete cascade,
  status         text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  attempts       int not null default 0,
  last_error     text,
  run_after      timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists analysis_queue_due_idx on public.analysis_queue (status, run_after);
alter table public.analysis_queue enable row level security;

-- ROLLBACK (manual): drop table interview_slot_offers, email_templates, application_notes, analysis_queue;
-- drop function match_applications; alter table resume_analysis drop column embedding; alter table applications drop column tags;
