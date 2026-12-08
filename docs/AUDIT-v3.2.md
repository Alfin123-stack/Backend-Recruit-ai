# Audit v3.2 + v3.3 — pemeriksaan ulang terhadap pekerjaan v3 / v3.1

Dilakukan setelah v3.1 dengan pemeriksaan yang lebih ketat daripada tes unit (tes unit memakai mock, jadi tidak menangkap salah nama
fungsi, salah kolom, atau ketidaksesuaian bentuk data frontend↔backend).

## Metode
1. **Audit statis pemanggilan fungsi**: setiap `modul.fungsi()` di services/controllers/middleware/routes dicocokkan dengan ekspor modulnya → 0 masalah.
2. **Pencocokan rute**: semua path `/api/...` yang dipakai frontend dibandingkan dengan rute Express yang benar-benar terpasang.
3. **Pencocokan payload**: bentuk body yang dikirim frontend dibandingkan dengan setiap validator zod (interview, evaluasi, offer, onboarding, saved-jobs, cv-analysis, chat, analyze).
4. **SQL dijalankan di Postgres sungguhan** (PGlite + pgvector): ketiga migrasi, idempotensi, constraint, indeks unik, policy storage, dan fungsi RPC (`npm run test:migrations`).
5. **`npm audit`** untuk backend dan frontend (gerbang CI).
6. Pemindaian string UI untuk sisa bahasa Indonesia; tinjauan ulang jalur anggota tim; tinjauan batas waktu serverless.

## Temuan & status
| # | Temuan | Dampak | Status |
|---|---|---|---|
| 1 | `GET /api/auth/me` dan `GET /api/company` dipanggil frontend tetapi **tidak pernah ada** di backend (sudah ada sebelum v3) | profil kandidat & data company di dashboard HR diam-diam kosong | **Diperbaiki** (`/api/auth/me` ditambah; frontend memakai `/api/companies/me`) |
| 2 | Anggota tim HR (fitur v3.1) masih diperlakukan "bukan pemilik" di: profil company, baca evaluasi, pencarian kandidat di chat, `createNotificationFromClient` | anggota tim terblokir / melihat "belum punya company" | **Diperbaiki** + tes regresi |
| 3 | Notifikasi lamaran baru, respons offer, permintaan tinjauan, pilihan slot hanya ke **pemilik** | anggota tim tidak tahu ada kejadian | **Diperbaiki** (`notifyCompanyHr` ke seluruh tim) |
| 4 | Anggota tim mencoba mengubah profil company → error 500 samar | UX | **Diperbaiki** (403 jelas) |
| 5 | Dependensi **produksi** backend: high/critical (`proxy-addr` memengaruhi pembatasan per-IP, `body-parser`, `zod`, dll.) → gerbang `npm audit` CI gagal | keamanan + CI merah | **Diperbaiki** (`npm audit fix`; produksi 0, semua dependensi exit 0 pada level high) |
| 6 | Dependensi produksi **frontend**: 1 critical + 35 high (`next`, `nodemailer`, `tiptap`, `dompurify`, `sharp`, `zod`, …) | keamanan | **Diperbaiki** (produksi 0 kerentanan; Next 16.2.10→16.5.0, nodemailer 9→10.6.3) |
| 7 | Rantai AI bisa memakan > 60 dtk (tiap percobaan punya timeout sendiri; timeout diulang) padahal `maxDuration` fungsi = 60 dtk | apply bisa terpotong platform | **Diperbaiki**: anggaran total (`LLM_TOTAL_BUDGET_MS`=45 dtk), timeout 15 dtk, timeout tidak diulang; Groq tetap kebagian waktu (dites) |
| 8 | Validasi chat menolak riwayat bila balasan asisten > 2000 karakter | chat macet setelah jawaban panjang | **Diperbaiki** (dipotong, bukan ditolak) |
| 9 | Batas catatan terlalu kecil untuk rich text (HTML): evaluasi 5000, interview 3000 | catatan panjang ditolak 400 | **Diperbaiki** (20.000) |
| 10 | `GET /:id/analysis` dan ekspor data ikut mengirim vektor embedding 768 dimensi | payload besar, data turunan CV bocor ke client | **Diperbaiki** + tes |
| 11 | Self-scheduling selalu `insert` interview, sedangkan `createInterview` asli memperbarui interview terakhir | bisa menghasilkan dua baris interview per lamaran | **Diperbaiki** (logika upsert yang sama) + tes |
| 12 | Tawaran slot yang tak pernah dipilih mengunci HR (indeks "satu tawaran terbuka") dan UI tidak punya tombol batalkan | HR tidak bisa membuat tawaran baru | **Diperbaiki**: tawaran yang semua slotnya lewat dibatalkan otomatis + tombol "Cancel offer" di panel kandidat |
| 13 | Fungsi `match_applications` bergantung pada `search_path` pemanggil untuk operator `<=>` | bisa gagal "operator does not exist" pada peran PostgREST | **Diperbaiki** (`set search_path = public, extensions`) dan diuji dengan search_path minimal |
| 14 | Sisa teks Indonesia di UI yang terlewat pemindaian sebelumnya ("Alamat / Ruangan", "Link Meeting", "Mengirim…", status "dibatalkan"); konfirmasi hapus akun "HAPUS" | UI tidak konsisten | **Diperbaiki** (konfirmasi sekarang "DELETE"; API tetap menerima "HAPUS") |
| 15 | Halaman HR yang menghitung agregat (Jobs, Analytics, Dashboard) memuat maksimal 500 lamaran tanpa tanda | angka bisa terpotong untuk company besar | **Dikurangi** (limit 1000). **Belum tuntas**: company dengan > 1000 pelamar masih terpotong → butuh endpoint agregat di server |

## Diperiksa dan baik (tanpa perubahan)
- Semua pemanggilan fungsi lintas modul cocok dengan ekspor.
- Semua path API frontend (kecuali dua yang diperbaiki di #1) ada di backend; urutan rute `/api/applications/bulk-status` vs `/:id` benar (dites).
- Payload nyata frontend lolos validator: reschedule interview, evaluasi, status offer, analyze, offer-token, onboarding-sent, saved-jobs, cv-analysis.
- Enum tipe notifikasi sama dengan controller asli.
- Kolom `round`, `duration_minutes`, `interviewer_name` pada `interviews` memang dipakai `createInterview` asli (jadi ICS/self-scheduling aman).
- Migrasi SQL: berhasil, idempoten, constraint/indeks bekerja, policy storage lama dihapus tanpa menyentuh policy bucket lain.

## Keterbatasan audit (jujur)
- Skema dasar pada `scripts/validate-migrations.js` adalah **perkiraan** tabel Anda. Jalankan juga di staging dengan skema asli.
- Perilaku PostgREST/supabase-js (filter bersarang `applications.jobs.company_id`, `!inner`, `rpc()` dengan string vektor, `upsert onConflict`) tidak bisa diuji tanpa Supabase asli; semuanya diuji lewat mock repository.
- Provider AI (Gemini, Groq, embedding) hanya diuji dengan mock. `next build` tidak bisa selesai di sandbox (tidak ada akses Google Fonts); `tsc` bersih dan Next dinaikkan minor (16.5.0) → jalankan `npm run build` sebelum rilis.


---

# Putaran kedua (v3.3)

Metode tambahan: **menjalankan server sungguhan** (mode produksi, hanya dependensi produksi) dan menguji lewat HTTP; **`next build` sungguhan** (Google Fonts di-stub,
Supabase/backend ditiru dengan server tiruan agar 35 halaman bisa digenerate); lint backend dengan aturan `no-undef`; uji eksekusi renderer template email;
tinjauan kepemilikan semua rute lama; pembacaan ulang konfigurasi deploy terhadap dokumentasi Vercel.

| # | Temuan | Dampak | Status |
|---|---|---|---|
| 16 | **`vercel.json` saya memuat `functions` bersama `builds`** — Vercel melarang kombinasi ini (validasi skema gagal) | **deploy backend akan gagal** | **Diperbaiki**: `functions` dibuang, kembali ke bentuk asli + `crons`. Batas durasi diatur dari dashboard (lihat `docs/API-CHANGES.md`) |
| 17 | Cron analisis tiap 10 menit — paket Hobby hanya mengizinkan cron harian | deploy ditolak di Hobby | **Diperbaiki**: default harian (`30 3 * * *`); ubah ke `*/10 * * * *` bila memakai Pro |
| 18 | Lamaran baru dibuat **setelah** analisis AI selesai; bila platform menghentikan fungsi di tengah analisis, lamaran hilang | kehilangan lamaran | **Diperbaiki**: CV diperiksa (cepat) → lamaran disimpan → masuk antrean → analisis berjalan → ditandai selesai. Fungsi terhenti = lamaran tetap ada, worker menyelesaikan nanti. Antrean ditunda 3 menit agar tidak bentrok dengan analisis inline |
| 19 | Origin CORS yang tidak diizinkan → error 500 + log berisik (sudah ada sebelum v3) | log noise | **Diperbaiki**: respons tanpa header CORS |
| 20 | Log request mencatat path relatif router (`/analysis`) | sulit dilacak | **Diperbaiki** (`originalUrl`) |
| 21 | `.in("id", [~1000 UUID])` lewat URL GET melebihi batas panjang URL (users: dipakai daftar HR; interviews: sudah ada sebelum v3) | error 414/400 untuk company besar | **Diperbaiki**: dipecah per 100 id + tes |
| 22 | `/apply` dan `/:id/reanalyze` hanya dibatasi per menit | biaya AI bisa dibakar (±14 ribu analisis/hari/akun) | **Diperbaiki**: kuota harian ikut dipasang |
| 23 | Filter `job_id` / `status` tak valid di `GET /api/applications/hr` → 500 dari Postgres | UX / log | **Diperbaiki** (400) |
| 24 | Gagal menyinkronkan status "interview" setelah menjadwalkan hanya dicatat di console | status pipeline tidak sinkron tanpa tanda | **Diperbaiki** (toast peringatan) |
| 25 | Klaim saya "3 error lint lama" keliru: sebenarnya **8 error lint yang sudah ada sebelumnya** (file tidak saya ubah; dibuktikan dengan `cmp`). 67 file yang saya ubah/tambah: 0 error, 0 warning | informasi keliru | **Dikoreksi** |

## Diperiksa dan baik (putaran kedua)
- Boot produksi dengan `npm ci --omit=dev`: `GET /health` 200 + `X-Request-Id`; tanpa token 401; body kosong ke `/api/ai/analyze` → 400 ("Invalid input" / `X-Lang: id` → "Input tidak valid"); CORS: origin sah diberi header, origin lain tidak; cron tanpa secret → 503; semua provider AI gagal → 503 dengan pesan aman (tanpa detail internal); env produksi tanpa `FRONTEND_URLS`/secret pendek → gagal start dengan pesan jelas.
- `next build` (Next 16.5.0): **compile + TypeScript lolos, 35 halaman terbentuk** termasuk `/dashboard/hr/talent`. Catatan: halaman `/jobs` membaca Supabase saat build (perilaku asli project) sehingga build butuh Supabase yang terjangkau.
- Lint backend (`no-undef`, `no-redeclare`, dst.): 0 error.
- Renderer template email: tag di nama kandidat di-escape, CR/LF di subject dibuang (anti header injection), URL jadi link dengan `&` benar, `javascript:` tidak jadi `<a>`.
- Kepemilikan: semua rute lama (jobs, notifications, interviews, cv-analysis, saved-jobs) terscoping ke company/user; tidak ada IDOR lain.

## Batasan yang tetap ada
- Batas durasi fungsi: tidak bisa diatur lewat `vercel.json` bila memakai `builds`. Atur di Project Settings → Functions (Max Duration) dan set `LLM_TOTAL_BUDGET_MS` **di bawah** batas itu dikurangi ±8 dtk (unduh/ekstrak/simpan). Paket dengan batas 10 dtk: `LLM_TIMEOUT_MS=6000`, `LLM_TOTAL_BUDGET_MS=8000` (analisis mungkin sering gagal → andalkan antrean).
- Perilaku PostgREST/Supabase asli dan provider AI tetap hanya diuji lewat mock.
