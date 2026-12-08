# Perubahan API & urutan deploy

## ⚠️ Perubahan yang tidak kompatibel (frontend lama berhenti bekerja)
| Endpoint | Sebelumnya | Sekarang |
|---|---|---|
| `POST /api/applications/apply` | menerima `analysis` (skor) dari client | body: `{ job_id, cv_path, consent: true }`. Server mengunduh CV, menganalisis, menghitung skor. `analysis` dari client **diabaikan**. `consent` wajib. |
| `PUT /api/applications/:id/status` | status apa pun kapan pun | hanya transisi yang valid (409 bila tidak), dicatat di `application_status_history` |
| `PUT /api/interviews/:id` | siapa pun role HR bisa ubah | hanya HR pemilik company (403 selain itu) |
| `GET /api/applications/hr` | semua baris | maks 500 baris (`?limit=&offset=&status=&job_id=`), total di header `X-Total-Count` |
| `POST /api/ai/analyze` | publik, tanpa login, tanpa batas harian | **wajib login + email terverifikasi** (401 / 403 bila tidak), batas per menit dan per hari dihitung per akun (`USER_DAILY_LIMIT`), memakai `jobDescription`. Analisis anonim dan Turnstile (Cloudflare) dihapus. |

→ **Deploy backend dan frontend baru bersamaan.**

## Endpoint baru
`GET /health` · `GET /api/applications/:id/cv-url` (signed URL, 5 menit) · `GET /api/applications/:id/history` · `GET /api/applications/:id/analysis` · `POST /api/applications/:id/reanalyze` · `POST /api/applications/:id/request-review` · `GET /api/applications/hr/export.csv` · `GET /api/interviews/:id/ics` · `GET|POST|DELETE /api/companies/members` · `GET /api/me/export` · `DELETE /api/me` · `GET /api/cron/retention` (butuh `CRON_SECRET`)

## Endpoint tambahan (v3.1)
`GET /api/talent-pool?q=&tag=&status=&job_id=` · `POST /api/applications/bulk-status` · `GET|POST /api/applications/:id/notes` · `DELETE /api/applications/:id/notes/:noteId` · `PUT /api/applications/:id/tags` ·
`POST /api/slot-offers` · `GET /api/slot-offers/company` · `DELETE /api/slot-offers/:id` · `GET /api/slot-offers/mine` · `POST /api/slot-offers/:id/pick` ·
`GET /api/email-templates` · `GET|PUT|DELETE /api/email-templates/:type` · `GET /api/cron/analysis` (worker antrean analisis; butuh `CRON_SECRET`)

## Tambahan v3.2
`GET /api/auth/me` (profil user login; sebelumnya dipanggil frontend tetapi tidak ada). Frontend memakai `GET /api/companies/me` (bukan `/api/company`).
Env baru/berubah: `LLM_TIMEOUT_MS` default 15000, `LLM_TOTAL_BUDGET_MS` (45000), `AI_OUTPUT_LANGUAGE`, `EMBEDDINGS_ENABLED`, `EMBEDDING_MODEL`. Notifikasi lamaran/offer/pilihan slot kini ke seluruh tim HR.

## Deploy di Vercel (penting)
- `vercel.json` memakai `builds` + `routes` (bentuk asli). **Jangan menambah `functions`** — Vercel menolak kombinasi `functions` + `builds`.
- Batas durasi fungsi diatur di dashboard (Project Settings → Functions → Max Duration). Pastikan `LLM_TOTAL_BUDGET_MS` lebih kecil dari batas itu dikurangi ±8 dtk.
  Contoh: batas 60 dtk → `LLM_TOTAL_BUDGET_MS=45000` (default); batas 10 dtk → `LLM_TIMEOUT_MS=6000`, `LLM_TOTAL_BUDGET_MS=8000`.
- Cron: `retention` dan `analysis` berjalan **harian** (aman untuk Hobby). Di Pro ubah jadwal analisis menjadi `*/10 * * * *`.
- Lamaran selalu disimpan **sebelum** analisis AI dan masuk antrean; bila analisis tidak selesai, worker `/api/cron/analysis` menyelesaikannya.
- Kuota AI harian (`USER_DAILY_LIMIT`, default 30; `0` = semua panggilan AI ditolak) dihitung per akun, bersama oleh analisis CV, chat, apply, dan reanalyze.

## Bahasa
Pesan error API **default Inggris** (selaras UI). Kirim header `X-Lang: id` untuk pesan asli Indonesia. Teks hasil AI mengikuti `AI_OUTPUT_LANGUAGE` (`en` default, `id`, atau `cv`).
Notifikasi yang disimpan di database kini berbahasa Inggris. `tests/i18n.test.js` menjaga agar setiap pesan baru punya terjemahan.

## Urutan deploy yang aman
1. Jalankan `supabase/migrations/20261201000000_recruitai_hardening.sql` (aman diulang; semua kolom/tabel baru opsional bagi backend).
   Sebelum itu cek duplikat lamaran: `select job_id, candidate_id, count(*) from applications group by 1,2 having count(*)>1;`
2. Isi env backend (lihat `.env.example`): minimal `GEMINI_KEY` **atau** `GROQ_API_KEY`, `FRONTEND_URLS`, `OFFER_TOKEN_SECRET` ≥ 32 karakter, `CRON_SECRET`.
3. Deploy **backend + frontend** bersamaan.
4. Jalankan `20261202000000_recruitai_features.sql` (embedding/pgvector, tag & catatan, template email, self-scheduling, antrean). Tiap fitur baru mengembalikan 501 bila bagian SQL-nya belum dijalankan.
5. Setelah keduanya hidup: jalankan `20261201000100_private_cv_bucket.sql` (bucket CV privat).
6. Embedding semantik (opsional): set `EMBEDDINGS_ENABLED=true`, cek `EMBEDDING_MODEL`. Lamaran lama belum punya embedding; jalankan "Run analysis" (`/reanalyze`) bila ingin ikut dicari semantik.
7. Cek `GET /health`, lalu coba alur: analisis CV → apply → HR buka CV → ubah status.

## Provider AI (Gemini → Groq)
Urutan percobaan: `GEMINI_MODEL` → `GEMINI_FALLBACK_MODEL` → `GROQ_MODEL` → `GROQ_FALLBACK_MODEL`.
Respons JSON divalidasi zod; gagal/limit/timeout → otomatis pindah ke berikutnya. Model yang berulang gagal dilewati 60 detik (circuit breaker).
Ubah `LLM_PROVIDER_ORDER=groq,gemini` untuk menjadikan Groq utama. Nama model diatur lewat env karena ID model Google/Groq sering berganti — cek daftar model yang berlaku di dokumentasi masing-masing sebelum produksi.
