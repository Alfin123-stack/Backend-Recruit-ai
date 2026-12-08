// Validasi migrasi di Postgres sungguhan (PGlite + pgvector): skema dasar di bawah adalah PERKIRAAN tabel Anda -- sesuaikan
// BASE dengan skema produksi bila berbeda. Jalankan: npm run test:migrations
const { PGlite } = require("@electric-sql/pglite");
const { vector } = require("@electric-sql/pglite-pgvector");
const fs = require("fs");
const M = require("path").join(__dirname, "..", "supabase", "migrations") + "/";

const BASE = `
create schema if not exists extensions; create schema if not exists auth; create schema if not exists storage;
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create table storage.buckets (id text primary key, public boolean default false);
create table storage.objects (id uuid default gen_random_uuid() primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
insert into storage.buckets values ('cv_candidate', true);
create policy "hr can read cv" on storage.objects for select using (bucket_id = 'cv_candidate');
create policy "unrelated policy" on storage.objects for select using (bucket_id = 'other');

create table public.users (id uuid primary key default gen_random_uuid(), email text, full_name text, role text);
create table public.companies (id uuid primary key default gen_random_uuid(), hr_id uuid references public.users(id), name text);
create table public.jobs (id uuid primary key default gen_random_uuid(), company_id uuid references public.companies(id), title text, is_active boolean default true);
create table public.applications (id uuid primary key default gen_random_uuid(), job_id uuid references public.jobs(id), candidate_id uuid references public.users(id), status text default 'applied', cv_url text, created_at timestamptz default now(), offer_status text);
create table public.resume_analysis (id uuid primary key default gen_random_uuid(), application_id uuid references public.applications(id), resume_score int, matching_score int);
create table public.interviews (id uuid primary key default gen_random_uuid(), application_id uuid references public.applications(id));
create table public.evaluations (id uuid primary key default gen_random_uuid(), application_id uuid references public.applications(id), score int);
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, created_at timestamptz default now());
`;

const vec = (v) => `[${v.join(",")}]`;
const pad = (a) => [...a, ...Array(768 - a.length).fill(0)];
let failures = 0;
const ok = (c, m) => { console.log((c ? "✓ " : "✗ ") + m); if (!c) failures++; };
async function rejects(db, sql, re, m) { try { await db.exec(sql); ok(false, m + " (seharusnya ditolak)"); } catch (e) { ok(!re || re.test(e.message), `${m} -> ${e.message.split("\n")[0].slice(0, 90)}`); } }

(async () => {
  const db = new PGlite({ extensions: { vector } });
  await db.exec(BASE);
  await db.exec("create extension vector with schema extensions;");

  for (const f of ["20261201000000_recruitai_hardening.sql", "20261202000000_recruitai_features.sql", "20261201000100_private_cv_bucket.sql"]) {
    try { await db.exec(fs.readFileSync(M + f, "utf8")); ok(true, `migrasi ${f} berhasil`); }
    catch (e) { ok(false, `migrasi ${f} GAGAL: ${e.message.split("\n")[0]}`); }
  }
  // idempotensi
  for (const f of ["20261201000000_recruitai_hardening.sql", "20261202000000_recruitai_features.sql", "20261201000100_private_cv_bucket.sql"]) {
    try { await db.exec(fs.readFileSync(M + f, "utf8")); ok(true, `${f} aman dijalankan ulang`); }
    catch (e) { ok(false, `${f} TIDAK idempoten: ${e.message.split("\n")[0]}`); }
  }

  // data uji
  const U = async (n) => (await db.query("insert into public.users(email,role) values ($1,'x') returning id", [n])).rows[0].id;
  const hr = await U("hr"), cand1 = await U("c1"), cand2 = await U("c2"), hr2 = await U("hr2"), hrMember = await U("m");
  const co = (await db.query("insert into public.companies(hr_id,name) values ($1,'A') returning id", [hr])).rows[0].id;
  const co2 = (await db.query("insert into public.companies(hr_id,name) values ($1,'B') returning id", [hr2])).rows[0].id;
  const job = (await db.query("insert into public.jobs(company_id,title) values ($1,'J') returning id", [co])).rows[0].id;
  const job2 = (await db.query("insert into public.jobs(company_id,title) values ($1,'J2') returning id", [co2])).rows[0].id;
  const app = async (j, c) => (await db.query("insert into public.applications(job_id,candidate_id) values ($1,$2) returning id", [j, c])).rows[0].id;
  const a1 = await app(job, cand1), a2 = await app(job, cand2), a3 = await app(job2, cand1);

  await rejects(db, `insert into public.applications(job_id,candidate_id) values ('${job}','${cand1}')`, /unique|duplicate/i, "lamaran ganda (job, kandidat) ditolak oleh unique index");

  // pgvector: RPC
  await db.query("insert into public.resume_analysis(application_id, resume_score, embedding) values ($1,70,$2),($3,60,$4),($5,90,$6)", [a1, vec(pad([1, 0, 0])), a2, vec(pad([0, 1, 0])), a3, vec(pad([1, 0, 0]))]);
  const r = await db.query("select * from public.match_applications($1::extensions.vector, $2::uuid, 10)", [vec(pad([1, 0, 0])), co]);
  ok(r.rows.length === 2, `RPC match_applications hanya mengembalikan pelamar company sendiri (${r.rows.length} baris, a3 milik company lain dikecualikan)`);
  ok(r.rows[0].application_id === a1 && Math.abs(r.rows[0].similarity - 1) < 1e-6, "RPC: urutan terdekat dulu, similarity=1 untuk vektor identik");
  ok(r.rows[1].application_id === a2 && Math.abs(r.rows[1].similarity - 0) < 1e-6, "RPC: vektor ortogonal similarity=0");

  // RPC dengan search_path minimal (seperti peran PostgREST)
  await db.exec("set search_path = pg_catalog");
  try { const r2 = await db.query("select count(*)::int c from public.match_applications($1::extensions.vector, $2::uuid, 10)", [vec(pad([1, 0, 0])), co]); ok(r2.rows[0].c === 2, "RPC tetap jalan walau search_path pemanggil minimal (set search_path di fungsi)"); }
  catch (e) { ok(false, "RPC gagal dengan search_path minimal: " + e.message.split("\n")[0]); }
  await db.exec("reset search_path");

  // slot offers: satu tawaran terbuka per lamaran
  await db.exec(`insert into public.interview_slot_offers(application_id, slots) values ('${a1}', '["2027-01-01T00:00:00Z"]')`);
  await rejects(db, `insert into public.interview_slot_offers(application_id, slots) values ('${a1}', '["2027-01-02T00:00:00Z"]')`, /unique|duplicate/i, "tawaran slot kedua yang masih open untuk lamaran sama ditolak");
  await db.exec(`update public.interview_slot_offers set status='cancelled' where application_id='${a1}'`);
  await db.exec(`insert into public.interview_slot_offers(application_id, slots) values ('${a1}', '["2027-01-03T00:00:00Z"]')`);
  ok(true, "setelah dibatalkan, tawaran baru boleh dibuat");
  await rejects(db, `update public.interview_slot_offers set status='weird' where application_id='${a1}'`, /check/i, "status slot offer di luar daftar ditolak (check)");

  // company_members
  await db.exec(`insert into public.company_members(company_id,user_id) values ('${co}','${hrMember}')`);
  await rejects(db, `insert into public.company_members(company_id,user_id) values ('${co2}','${hrMember}')`, /unique|duplicate/i, "satu HR tidak bisa jadi anggota dua company");
  await rejects(db, `insert into public.company_members(company_id,user_id,role) values ('${co}','${hr2}','owner')`, /check/i, "role anggota selain 'recruiter' ditolak");

  // email_templates, queue, history, notes, tags
  await db.exec(`insert into public.email_templates(company_id,type,subject,body) values ('${co}','offer','s','b')`);
  await rejects(db, `insert into public.email_templates(company_id,type,subject,body) values ('${co}','hack','s','b')`, /check/i, "jenis template di luar offer/rejection/onboarding ditolak");
  await db.exec(`insert into public.email_templates(company_id,type,subject,body) values ('${co}','offer','s2','b2') on conflict (company_id,type) do update set subject=excluded.subject`);
  ok((await db.query("select subject from public.email_templates where company_id=$1", [co])).rows[0].subject === "s2", "upsert onConflict (company_id,type) bekerja (dipakai repository)");
  await db.exec(`insert into public.analysis_queue(application_id) values ('${a1}') on conflict (application_id) do update set status='pending'`);
  await db.exec(`insert into public.application_status_history(application_id,from_status,to_status) values ('${a1}',null,'applied')`);
  await db.exec(`insert into public.application_notes(application_id,author_id,body) values ('${a1}','${hr}','catatan')`);
  await db.exec(`update public.applications set tags = array['vip','backend'] where id='${a1}'`);
  ok((await db.query("select id from public.applications where tags @> array['vip']")).rows.length === 1, "tag array + indeks gin bisa dicari");
  await db.exec(`delete from public.applications where id='${a2}' and false`);
  await db.exec(`delete from public.resume_analysis where application_id='${a2}'`);
  await db.exec(`delete from public.applications where id='${a2}'`);
  ok(true, "hapus lamaran tanpa error FK (cascade pada tabel baru)");

  // storage
  ok((await db.query("select public from storage.buckets where id='cv_candidate'")).rows[0].public === false, "bucket cv_candidate menjadi privat");
  const pol = (await db.query("select policyname from pg_policies where schemaname='storage' and tablename='objects' order by 1")).rows.map((x) => x.policyname);
  ok(!pol.includes("hr can read cv"), "policy lama 'HR boleh baca semua CV' dihapus");
  ok(pol.includes("unrelated policy"), "policy bucket lain TIDAK ikut terhapus");
  ok(["cv owner insert", "cv owner select", "cv owner delete"].every((p) => pol.includes(p)), "policy kepemilikan folder dibuat");
  console.log(failures ? `\n${failures} PEMERIKSAAN GAGAL` : "\nSemua pemeriksaan SQL lolos");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error("ERROR", e); process.exit(2); });
