-- RecruitAI — migrasi hardening (aman dijalankan ulang: IF NOT EXISTS / DO-block).
-- Jalankan lewat Supabase SQL Editor atau `supabase db push`. BACA catatan di tiap bagian lebih dulu.
-- Semua kolom/tabel baru bersifat OPSIONAL bagi backend: bila belum dimigrasi, backend jatuh ke perilaku lama.

-- ─────────────────────────────────────────────────────────────
-- 1. Integritas lamaran
-- ─────────────────────────────────────────────────────────────
-- Cek duplikat dulu; bila ada hasilnya, bersihkan sebelum membuat unique index:
--   select job_id, candidate_id, count(*) from public.applications group by 1,2 having count(*) > 1;
create unique index if not exists applications_job_candidate_uidx
  on public.applications (job_id, candidate_id);

create index if not exists applications_job_idx       on public.applications (job_id);
create index if not exists applications_candidate_idx on public.applications (candidate_id);
create index if not exists applications_status_idx    on public.applications (status);
create index if not exists interviews_application_idx on public.interviews (application_id);
create index if not exists notifications_user_idx     on public.notifications (user_id, created_at desc);
create index if not exists resume_analysis_app_idx    on public.resume_analysis (application_id);

-- Persetujuan pemrosesan data (termasuk analisis AI) saat melamar.
alter table public.applications add column if not exists ai_consent_at timestamptz;

-- ─────────────────────────────────────────────────────────────
-- 2. Hasil analisis: transparansi & audit
-- ─────────────────────────────────────────────────────────────
alter table public.resume_analysis add column if not exists ats_checks        jsonb;
alter table public.resume_analysis add column if not exists match_breakdown   jsonb;   -- rincian skor kecocokan (dapat dijelaskan)
alter table public.resume_analysis add column if not exists ai_meta           jsonb;   -- provider, model, versi prompt
alter table public.resume_analysis add column if not exists injection_flagged boolean not null default false;

-- ─────────────────────────────────────────────────────────────
-- 3. Scorecard terstruktur + alasan override
-- ─────────────────────────────────────────────────────────────
alter table public.evaluations add column if not exists criteria        jsonb;
alter table public.evaluations add column if not exists override_reason text;

-- ─────────────────────────────────────────────────────────────
-- 4. Riwayat status (audit trail)
-- ─────────────────────────────────────────────────────────────
create table if not exists public.application_status_history (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  from_status    text,
  to_status      text not null,
  changed_by     uuid,
  reason         text,
  created_at     timestamptz not null default now()
);
create index if not exists status_history_app_idx on public.application_status_history (application_id, created_at);
-- RLS aktif tanpa policy = hanya service_role (backend) yang bisa akses. Klien langsung tidak.
alter table public.application_status_history enable row level security;

-- ─────────────────────────────────────────────────────────────
-- 5. Tim HR (satu company, banyak recruiter)
-- ─────────────────────────────────────────────────────────────
create table if not exists public.company_members (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id    uuid not null references public.users(id) on delete cascade,
  role       text not null default 'recruiter' check (role in ('recruiter')),
  added_by   uuid,
  created_at timestamptz not null default now(),
  primary key (company_id, user_id),
  unique (user_id)               -- satu HR hanya bergabung ke satu company
);
alter table public.company_members enable row level security;

-- (Bagian 6 — bucket CV privat — ada di file terpisah 20261201000100_private_cv_bucket.sql.
--  Jalankan SETELAH backend & frontend baru ter-deploy.)

-- ─────────────────────────────────────────────────────────────
-- ROLLBACK (manual): drop table application_status_history, company_members;
-- alter table ... drop column ...;
-- ─────────────────────────────────────────────────────────────
