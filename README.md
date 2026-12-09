# 🤝 RecruitAI — Backend
_REST API untuk platform rekrutmen berbasis AI. Kandidat menganalisis CV dan melamar, HR mengelola proses sampai offer dan onboarding. Skor AI hanya **saran**, keputusan tetap di tangan HR. Dibangun dengan **Express**, **Supabase**, dan **Gemini / Groq**._

![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A518-339933?logo=nodedotjs)
![Express](https://img.shields.io/badge/Express-5-black?logo=express)
![Supabase](https://img.shields.io/badge/Supabase-Postgres-green?logo=supabase)
![Zod](https://img.shields.io/badge/Zod-4-3068b7)
![Gemini](https://img.shields.io/badge/AI-Gemini%20%2B%20Groq-4285F4?logo=google)
![Jest](https://img.shields.io/badge/Tests-Jest-c21325?logo=jest)
![Vercel](https://img.shields.io/badge/Deploy-Vercel-black?logo=vercel)

Frontend-nya ada di repo terpisah: **Frontend-Recruit-ai** (Next.js).

---

## 📖 Gambaran Umum

**RecruitAI** punya dua peran. **Kandidat** mengunggah CV, melihat analisis dan kecocokan dengan lowongan, lalu melamar.
**HR** menjalankan seluruh pipeline: shortlist, interview, evaluasi, offer letter, sampai onboarding.

Backend ini memegang semua aturan bisnis, jadi tidak bisa dilewati dari browser:
- skor AI dihitung di server, bukan dikirim dari klien,
- perubahan status lamaran dikendalikan **state machine** di server,
- CV disimpan di bucket privat dan hanya dibuka lewat tautan bertanda tangan yang kedaluwarsa dalam 5 menit,
- HR hanya bisa mengakses data perusahaannya sendiri.

Alur status lamaran:

```
applied → review → shortlisted → interview → evaluated → offered → hired → onboard
   └──────────── rejected (bisa dari banyak tahap, dan bisa dibuka kembali) ────────────┘
```

Setiap perubahan status tercatat di riwayat untuk audit.

<details>
<summary>Perubahan terbaru (v3.4)</summary>

| Sebelumnya | Sekarang |
|---|---|
| Analisis CV bisa dipakai tanpa login (dengan captcha Cloudflare Turnstile) | **Wajib login dan email terverifikasi.** Turnstile dan jalur anonim dihapus |
| Batas per menit untuk chat dihitung per IP | Semua batas AI dihitung **per akun** |
| `USER_DAILY_LIMIT=0` diam-diam menjadi 30 | `0` benar-benar berarti semua panggilan AI ditolak |
| `pdf-parse` dimuat saat server start | Dimuat saat dipakai, dan `vercel.json` menyertakan `@napi-rs/canvas` agar jalan di Vercel |
| `npm run dev` memakai `nodemon` yang tidak terpasang | `node --watch server.js` |

</details>

---

## ✨ Fitur

- 🔑 **Auth dan peran** → Token Supabase diverifikasi di tiap request. Peran `candidate` dan `hr` dicek per endpoint.
- 📄 **Analisis CV** → Skor ATS (8 pemeriksaan deterministik), ringkasan dan saran dari LLM, dan skor kecocokan dengan lowongan.
- 📨 **Melamar** → CV diunduh dan dibaca di server (PDF), lamaran disimpan lebih dulu, lalu analisis dijalankan. Bila analisis gagal, lamaran tetap ada dan diulang lewat antrean.
- 🧭 **Pipeline HR** → Shortlist, interview, evaluasi, offer, hired, onboard. Aturan transisi dan syarat offer ditegakkan di server.
- 📝 **Offer letter bertoken** → Tautan respons offer ditandatangani HMAC dan punya masa berlaku, sehingga kandidat bisa menerima atau menolak tanpa login.
- 📅 **Interview dan jadwal** → HR membuat jadwal, kandidat bisa memilih slot yang ditawarkan, dan tersedia undangan kalender `.ics`.
- ⭐ **Evaluasi** → HR menyimpan evaluasi, kandidat dan HR bisa melihatnya.
- 🗂 **Talent pool** → Pencarian kandidat, tag, catatan, dan aksi massal untuk ubah status.
- ✉️ **Template email** → Template per perusahaan dan per jenis email (offer, rejection, onboarding), bisa diubah dan direset.
- 👥 **Tim HR** → Beberapa HR dalam satu perusahaan.
- 🔔 **Notifikasi** → Untuk kandidat dan seluruh tim HR, termasuk peringatan bila CV terindikasi mengandung instruksi untuk AI.
- 🤖 **Chatbot** → Asisten untuk HR dan kandidat. Nama kandidat tidak dikirim ke penyedia model, diganti alias (K1, K2, …).
- 🔒 **Privasi** → Ekspor data, hapus akun, permintaan tinjauan manual untuk lamaran ditolak, dan penghapusan otomatis CV pelamar ditolak setelah N bulan.

---

## 🏗 Teknologi

**Server**
- Node.js `>= 18` (disarankan 22) dan Express 5
- Helmet, hpp, CORS (daftar putih `FRONTEND_URLS`), `xss` untuk membersihkan input
- Zod 4 untuk validasi input dan keluaran AI
- Pino untuk log, envalid untuk validasi env saat start

**Data**
- Supabase: Postgres, Auth, Storage (bucket CV privat)
- Upstash Redis (opsional) untuk batas pemakaian yang konsisten di serverless
- Matching semantik dengan pgvector (opsional)

**AI**
- Gemini (`@google/genai`) dan Groq (REST), dengan cadangan otomatis di antara keduanya
- `pdf-parse` v2 untuk membaca teks CV

**Alat bantu**
- Jest 30, Supertest, PGlite (+ pgvector) untuk menguji migrasi SQL

---

## ⚡ Memulai

### ✅ Prasyarat
- Node.js `>= 18.11` (disarankan 22). `npm run dev` memakai `node --watch`.
- Project [Supabase](https://supabase.com)
- Kunci API Gemini ([aistudio.google.com/apikey](https://aistudio.google.com/apikey)) atau Groq ([console.groq.com/keys](https://console.groq.com/keys))

### 📥 Instalasi
```bash
git clone https://github.com/Alfin123-stack/Backend-Recruit-ai.git
cd Backend-Recruit-ai
npm ci
```

### 🔐 Variabel lingkungan
Salin `.env.example` menjadi `.env`, lalu isi **bagian wajib** saja dulu.

| Variabel | Keterangan |
|---|---|
| `SUPABASE_URL` | Wajib. Supabase → Project Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Wajib. Hanya untuk server, jangan pernah dikirim ke browser |
| `OFFER_TOKEN_SECRET` | Wajib. Acak, **minimal 32 karakter** di production |
| `FRONTEND_URLS` | Wajib di production. Alamat frontend, pisah koma bila lebih dari satu |
| `GEMINI_KEY` / `GROQ_API_KEY` | Wajib salah satu. Isi keduanya untuk cadangan otomatis |
| `PORT` | Lokal saja, mis. `5000` (samakan dengan `NEXT_PUBLIC_API_URL` di frontend) |
| `USER_DAILY_LIMIT` | Opsional. Panggilan AI per akun per hari (bawaan `30`, `0` menolak semua) |
| `KV_REST_API_URL` + `KV_REST_API_TOKEN` | Opsional. Redis dari Vercel/Upstash. Atau pakai `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` |
| `CRON_SECRET` | Opsional. Mengaktifkan `/api/cron/*` (retensi CV dan ulang analisis). Harus berbeda dari `OFFER_TOKEN_SECRET` |
| `RETENTION_MONTHS` | Opsional. CV pelamar ditolak dihapus setelah N bulan (bawaan `12`) |
| `GEMINI_MODEL`, `GROQ_MODEL`, `LLM_PROVIDER_ORDER`, `LLM_TIMEOUT_MS`, `LLM_TOTAL_BUDGET_MS` | Opsional. Atur model dan batas waktu (bawaan 15 dtk per percobaan, 45 dtk total) |
| `EMBEDDINGS_ENABLED` | Opsional. `true` untuk matching semantik (butuh migrasi pgvector) |

> Jangan pernah meng-commit `.env`. Setiap baris opsional di `.env.example` menjelaskan apa yang terjadi bila dikosongkan. Backend sengaja **gagal start** bila variabel wajib kosong atau `OFFER_TOKEN_SECRET` terlalu pendek.

### ▶️ Jalankan
```bash
npm run dev      # http://localhost:5000  (cek /health)
npm test         # tes otomatis
```

---

## 🧩 Menyiapkan layanan

### Supabase
1. Buat project baru.
2. Jalankan migrasi di **SQL Editor**, **berurutan**, dan di staging dulu setelah backup:

   | Urutan | File | Isi |
   |---|---|---|
   | 1 | `20261201000000_recruitai_hardening.sql` | Pengetatan keamanan, RLS, constraint, riwayat status, antrean analisis |
   | 2 | `20261202000000_recruitai_features.sql` | Talent pool, tag dan catatan, slot interview, template email, tim HR |
   | 3 (terakhir) | `20261201000100_private_cv_bucket.sql` | Bucket CV privat |

   > Migrasi bucket menghapus **semua policy storage yang menyebut `cv_candidate`**, termasuk yang kamu buat sendiri. Catat dulu policy yang ada:
   > `select policyname, qual, with_check from pg_policies where schemaname='storage' and tablename='objects';`
   > Urutan 1 → deploy backend dan frontend → 2 → 3.
3. **Authentication → Providers → Email → Confirm email: aktif.** Analisis CV menolak akun yang emailnya belum terverifikasi.
4. Sebelum migrasi 1, pastikan tidak ada lamaran ganda (pasangan `job_id` dan `candidate_id` yang sama).

### Redis (opsional)
Tanpa Redis, batas pemakaian disimpan di memori tiap instance. Cukup untuk uji coba, tetapi di Vercel tiap instance menghitung sendiri sehingga batas bisa longgar. Bila Redis dipasang lewat Vercel Storage/Marketplace, variabel `KV_REST_API_URL` dan `KV_REST_API_TOKEN` otomatis terbaca. Variabel lain dari Vercel (`REDIS_URL`, `KV_URL`, token read-only) tidak dipakai.

---

## 🤖 Tentang Fitur AI

AI dipakai untuk meringkas CV, memberi saran, dan menjalankan chatbot. **Skor tidak murni dari LLM**:

| Komponen | Cara menghitung |
|---|---|
| Skor ATS | 8 pemeriksaan deterministik oleh kode (struktur, kata kunci, dan sejenisnya) |
| Kecocokan lowongan | Skill (bobot 0,5), relevansi teks (0,3), pengalaman (0,2). Dengan embedding: skill 0,4, relevansi 0,1, semantik 0,3, pengalaman 0,2 |
| Ringkasan dan saran | LLM, keluarannya divalidasi dengan skema Zod |

**Cadangan otomatis** (`services/llm`): Gemini → Gemini cadangan → Groq → Groq cadangan, dengan circuit breaker, batas waktu per percobaan, dan anggaran waktu total.

**Pengaman:**
- Teks CV dinormalisasi, baris yang berisi instruksi untuk AI dibuang, dan data pribadi (email, telepon, NIK, tautan) disamarkan sebelum dikirim.
- CV yang terindikasi mengandung instruksi untuk AI memicu notifikasi agar HR meninjaunya manual.
- Chat HR memakai alias kandidat, bukan nama asli.
- Urutan daftar kandidat default tidak berdasarkan skor AI. Skor ditampilkan sebagai saran.
- Ada evaluasi offline: `npm run eval:injection` (tanpa API key) dan `npm run eval:fairness` (butuh API key).

**Batas pemakaian:**

| Lapisan | Batas |
|---|---|
| Global | 100 request per 15 menit per IP |
| AI per menit | 10 request per akun |
| AI per hari | `USER_DAILY_LIMIT` (30) per akun, dipakai bersama oleh analisis CV, chat, apply, dan reanalyze |
| Ukuran body JSON | 200 KB |

> ⚠️ **Privasi:** isi CV tetap dikirim ke penyedia model (Gemini/Groq) walau data pribadinya sudah disamarkan. Pertimbangkan paket berbayar bila datanya sensitif. Lihat `docs/AI-GOVERNANCE.md`.

---

## 🔁 Alur kerja

```
Kandidat: unggah CV → POST /api/ai/analyze (login + email terverifikasi) → skor ATS + saran
        │
        ▼
POST /api/applications/apply
   ├─ cek: consent, lowongan aktif dan belum lewat deadline, belum pernah melamar
   ├─ unduh CV dari bucket privat → ekstrak teks PDF (tolak bila < 100 karakter)
   ├─ simpan lamaran + riwayat status → masuk antrean analisis
   ├─ analisis AI (bila gagal, worker cron mengulang sampai 5 kali)
   └─ notifikasi ke kandidat dan seluruh tim HR
        │
        ▼
HR: PUT /api/applications/:id/status  (state machine) → interview → evaluasi → offer → hired → onboard
```

### Aturan perubahan status

| Dari | Boleh ke |
|---|---|
| `applied` | `review`, `shortlisted`, `rejected` |
| `review` | `applied`, `shortlisted`, `rejected` |
| `shortlisted` | `interview`, `rejected` |
| `interview` | `evaluated`, `shortlisted`, `rejected` |
| `evaluated` | `offered`, `interview`, `rejected` |
| `offered` | `hired`, `evaluated`, `rejected` |
| `hired` | `onboard` |
| `rejected` | `applied`, `review`, `shortlisted` |

Syarat tambahan: status `offered` butuh offer yang masih berlaku, `hired` hanya setelah offer diterima, dan offer yang sudah diterima tidak bisa dimundurkan.

---

## 🌐 Endpoint API

Semua endpoint selain yang bertanda **publik** memerlukan header `Authorization: Bearer <token Supabase>`.

| Grup | Endpoint | Akses |
|---|---|---|
| Sistem | `GET /`, `GET /health` | publik |
| Auth | `GET /api/auth/me` | login |
| Analisis CV | `POST /api/ai/analyze` | login + email terverifikasi |
| | `GET /api/cv-analysis/latest`, `POST /api/cv-analysis` | login |
| Chat | `POST /api/chat` | login |
| Lowongan | `GET /api/jobs`, `GET /api/jobs/:id` | publik |
| | `GET /api/jobs/my`, `POST /api/jobs/create`, `PUT/DELETE /api/jobs/:id` | HR |
| Perusahaan | `GET /api/companies`, `GET /api/companies/:id` | publik |
| | `GET /api/companies/me`, `POST /api/companies/create`, `PUT /api/companies/update` | HR |
| Tim HR | `GET/POST /api/companies/members`, `DELETE /api/companies/members/:userId` | HR |
| Lamaran | `POST /api/applications/apply` | kandidat |
| | `GET /api/applications/my`, `/check/:job_id`, `/:id/cv-url`, `/:id/history`, `/:id/analysis` | login |
| | `GET /api/applications/hr`, `/hr/export.csv`, `PUT /:id/status`, `POST /:id/offer-token`, `PUT /:id/onboarding-sent` | HR |
| | `POST /api/applications/:id/reanalyze` | login (kena batas AI) |
| | `POST /api/applications/:id/request-review` | kandidat |
| | `PUT /api/applications/:id/offer` | pemegang token offer |
| Talent pool | `GET /api/talent-pool`, `POST /api/applications/bulk-status`, catatan dan tag per lamaran | HR |
| Slot interview | `POST/GET/DELETE /api/slot-offers…` | HR |
| | `GET /api/slot-offers/mine`, `POST /api/slot-offers/:id/pick` | kandidat |
| Template email | `GET/PUT/DELETE /api/email-templates/:type` | HR |
| Interview | `GET/POST /api/interviews`, `GET /shortlisted`, `PUT /:id` | HR |
| | `GET /api/interviews/my`, `GET /:id/ics` | login |
| Evaluasi | `POST /api/evaluations` | HR |
| | `GET /api/evaluations/application/:applicationId` | HR dan kandidat |
| Lowongan tersimpan | `GET/POST /api/saved-jobs`, `DELETE /:job_id`, `GET /check/:job_id` | login |
| Notifikasi | `GET/POST/PUT/DELETE /api/notifications…` | login |
| Akun | `GET /api/me/export`, `DELETE /api/me` | login |
| Cron | `GET /api/cron/retention`, `GET /api/cron/analysis` | `CRON_SECRET` |

Daftar lengkap perubahan endpoint: `docs/API-CHANGES.md`.

---

## 🔒 Keamanan

- **Verifikasi token** Supabase di setiap request, lalu peran dicek per endpoint.
- **Analisis CV** hanya untuk akun dengan email terverifikasi.
- **CV privat**: bucket tidak publik, tautan unduh berupa signed URL 5 menit setelah cek kepemilikan.
- **Skor dihitung di server**, status dikendalikan state machine, dan tabel dilindungi RLS.
- **Token offer** ditandatangani HMAC-SHA256 dengan `OFFER_TOKEN_SECRET` dan punya masa berlaku.
- **Endpoint cron** membandingkan secret dengan `timingSafeEqual`.
- **Header dan input**: Helmet, hpp, CORS daftar putih, pembersihan XSS, dan validasi Zod di setiap route.
- **Error 500** tidak membocorkan pesan mentah, dan setiap request punya `request-id`.
- Prosedur insiden: `docs/INCIDENT-RESPONSE.md`.

---

## 🧱 Struktur Proyek

```
server.js            entry point, middleware global, mount route
config/              env (validasi envalid), klien Supabase
routes/              definisi endpoint per domain
controllers/         lapisan HTTP tipis
services/            logika bisnis (applicationService, analysisService, matchingService, atsChecks,
                     talentService, slotOfferService, retentionService, analysisQueueService, ...)
  llm/               Gemini, Groq, rantai cadangan, parser JSON, error
repositories/        akses database per entitas
middleware/          auth, role, requireVerifiedEmail, rateLimiters, sanitize, validate, errorHandler
validators/          skema Zod
utils/               offerToken, pdfExtractor, i18n, textSafety, csv, logger
supabase/migrations/ migrasi SQL
evals/               evaluasi fairness dan injection
scripts/             validate-migrations
tests/               Jest
docs/                API-CHANGES, AI-GOVERNANCE, AUDIT-v3.2, INCIDENT-RESPONSE
vercel.json          konfigurasi deploy + jadwal cron
```

```
Frontend ─► Express (helmet, CORS, rate limit, sanitize)
               │  authMiddleware → role → validate (Zod)
               ▼
           controllers → services ─► repositories ─► Supabase (Postgres, Storage)
                            └──────► llm (Gemini / Groq, cadangan otomatis)
```

---

## 🚀 Deploy (Vercel)

1. Push ke GitHub dan impor repo sebagai project baru di Vercel.
2. Isi variabel lingkungan wajib di **Settings → Environment Variables**. Isi `FRONTEND_URLS` dengan alamat frontend.
3. `vercel.json` sudah menyertakan `@napi-rs/canvas` dan `pdf-parse` ke bundel fungsi lewat `includeFiles`. Tanpa itu, pembacaan PDF crash di Vercel (`DOMMatrix is not defined`).
4. (Opsional) Sambungkan Redis lewat **Storage**, dan isi `CRON_SECRET` untuk mengaktifkan cron.
5. Jalankan migrasi sesuai urutan di atas.
6. Buka `https://<domain-backend>/health`. Hasilnya harus `{"status":"ok", ...}`.
7. Uji alur: daftar, verifikasi email, analisis CV, melamar, HR membuka CV dan mengubah status.

**Perlu diketahui:**
- Cron di `vercel.json`: retensi tiap hari 03:00 UTC dan antrean analisis 03:30 UTC. Paket Hobby membatasi cron maksimal sekali sehari, jadi analisis yang gagal baru diulang keesokan harinya. Tanpa `CRON_SECRET`, endpoint cron membalas 503 dan HR bisa menekan **Run analysis** di detail lamaran.
- Setiap perubahan variabel butuh **Redeploy**.

---

## 📝 Catatan dan Batasan

- **Belum diuji dengan layanan asli.** Tes otomatis memakai mock untuk Supabase, Gemini, dan Groq. Migrasi diuji di PGlite dengan skema perkiraan, bukan skema Supabase sungguhan. Uji di staging sebelum production.
- **ID model default** (`GEMINI_MODEL`, `GROQ_MODEL`, dan seterusnya) harus dicek di akun penyedia, karena nama model sering berganti.
- **Tanpa Redis**, batas pemakaian per instance sehingga bisa longgar di Vercel.
- **Filter XSS global** mengubah `<` dan `>` di teks CV menjadi `&lt;` dan `&gt;` sebelum dianalisis.
- **Belum ada:** banyak versi CV per kandidat, tarik kembali lamaran, pertanyaan screening per lowongan, saran pertanyaan interview dari AI, `override_reason` wajib saat HR mengabaikan saran AI, dan endpoint agregat untuk dashboard (agregat dihitung di frontend).
- Pesan error di kode sumber berbahasa Indonesia, sedangkan respons API default berbahasa Inggris lewat lapisan i18n (kirim header `X-Lang: id` untuk Indonesia).

---

## 📜 Skrip

| Perintah | Keterangan |
|---|---|
| `npm run dev` | Server pengembangan dengan auto-reload (`node --watch`) |
| `npm start` | Menjalankan server |
| `npm test` | Menjalankan tes Jest |
| `npm run test:ci` | Tes untuk CI |
| `npm run test:migrations` | Menjalankan migrasi SQL di Postgres lokal (PGlite) dan memeriksa constraint |
| `npm run eval:injection` | Evaluasi ketahanan terhadap prompt injection (offline) |
| `npm run eval:fairness` | Evaluasi keadilan skor (butuh API key) |

Tes mencakup otorisasi dan peran, state machine, analisis AI dengan provider yang di-mock, keamanan teks (injeksi dan penyamaran data pribadi), kuota dan batas pemakaian, serta migrasi SQL. CI (`.github/workflows/ci.yml`) menjalankan `npm ci`, audit dependensi, cek sintaks, tes, dan validasi migrasi.