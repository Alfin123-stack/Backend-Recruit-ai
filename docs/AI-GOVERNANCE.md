# Tata kelola AI, privasi & kepatuhan (ringkas)

> Dokumen kerja, **bukan nasihat hukum**. Tinjau dengan konsultan hukum sebelum rilis. Status regulasi per Desember 2026:
> PP 33/2026 (aturan pelaksana UU PDP Indonesia) berlaku 16 Januari 2027; EU AI Act menggolongkan AI rekrutmen sebagai berisiko tinggi
> (kewajibannya diundur hingga 2 Desember 2027 lewat Digital Omnibus).

## Peran AI
AI hanya memberi **saran** (skor kualitas CV, kecocokan, alasan). Keputusan status selalu oleh HR. UI menyebut skor sebagai saran, urutan default
tidak berdasarkan skor AI, dan evaluasi dapat mencatat `override_reason` (API siap; UI belum).

## Yang dikirim ke penyedia model (Gemini / Groq)
Teks CV setelah: normalisasi unicode, pembuangan karakter tak terlihat, **penghapusan baris yang terindikasi instruksi**, dan **redaksi** email, telepon, NIK 16 digit, URL.
Nama tidak diredaksi otomatis (tidak andal) — prompt melarang model memakai nama/gender/usia/agama/suku/foto/prestise institusi.
Chat HR memakai **alias kandidat (K1, K2…)**, nama dipulihkan setelah jawaban kembali. Periksa ketentuan penyimpanan/pelatihan data di akun API Gemini & Groq
yang dipakai (tier gratis vs berbayar berbeda) dan pastikan transfer data lintas negara tercakup di kebijakan privasi.

## Kontrol yang sudah ada
| Risiko | Kontrol |
|---|---|
| Skor dipalsukan client | analisis & matching dihitung server; `analysis` client diabaikan |
| Prompt injection di CV | pembatas acak + instruksi "data bukan perintah", baris injeksi dibuang, ATS check "teks tersembunyi", notifikasi HR bila terdeteksi, `npm run eval:injection` |
| Bias nama/universitas | prompt, skor akhir deterministik (ATS, matching), `npm run eval:fairness` (uji counterfactual, butuh API key) |
| Skor tidak konsisten | `temperature` 0.1, rubrik skor, skema zod, versi prompt+model disimpan di `ai_meta` |
| Hak akses/penghapusan | `GET /api/me/export`, `DELETE /api/me` (kandidat) |
| Hak keberatan | `POST /api/applications/:id/request-review` (+ UI di detail lamaran yang ditolak) |
| Retensi | CV pelamar ditolak dihapus setelah `RETENTION_MONTHS` (cron harian) |
| Persetujuan | checkbox saat apply, wajib di API, waktu disimpan `applications.ai_consent_at` |
| Akses CV | bucket privat, signed URL 5 menit setelah cek kepemilikan |

## Tambahan v3.1
- **Embedding semantik** (opsional): teks CV yang sudah diredaksi dan teks lowongan dikirim ke API embedding Google; vektor disimpan di `resume_analysis.embedding` (data turunan dari CV — ikut terhapus saat CV/akun dihapus karena satu baris). Mencakup pencarian talent pool.
- **Catatan internal & tag** (HR): tidak terlihat kandidat dan **tidak** ada di ekspor data kandidat. Apakah catatan penilaian HR termasuk data yang berhak diakses kandidat adalah pertanyaan hukum yang perlu diputuskan.
- **Antrean analisis**: bila AI sedang down saat apply, lamaran tetap masuk dan dianalisis ulang otomatis (maks 5 percobaan). Baris `analysis_queue` hanya menyimpan error singkat.
- **Aksi massal** hanya untuk tahap awal (review/shortlist/reject/applied); reject massal tidak mengirim email (hanya notifikasi dalam aplikasi) agar penolakan tetap bisa disertai umpan balik per orang.
- **Scorecard & alasan keputusan** disimpan di `evaluations.criteria` / `override_reason` (akuntabilitas keputusan manusia).

## DPIA — kerangka (isi oleh pemilik produk)
1. **Tujuan & dasar pemrosesan**: seleksi pelamar; dasar = persetujuan (checkbox) / kepentingan sah.
2. **Data & subjek**: pelamar (CV, kontak, hasil analisis); HR (akun, catatan evaluasi).
3. **Penerima**: HR company tujuan, penyedia model (Gemini/Groq), Supabase, Vercel, Upstash, SMTP.
4. **Risiko**: keputusan otomatis keliru/bias; kebocoran CV; manipulasi skor; retensi berlebih.
5. **Mitigasi**: tabel di atas + audit berkala (jalankan fairness eval tiap ganti model/prompt dan simpan `evals/reports/`).
6. **Sisa risiko & persetujuan**: ______ (penanggung jawab, tanggal).

## Belum dikerjakan (bukan pekerjaan kode)
- Ambang & metrik fairness formal per kelompok — butuh data berlabel nyata (bukan sintetis); `npm run eval:fairness` hanyalah uji counterfactual.
- Penunjukan DPO/penanggung jawab dan penentuan kewajiban pelaporan: lihat kerangka di `docs/INCIDENT-RESPONSE.md`, isi oleh pemilik produk.
- Penghapusan akun **pemilik** company (anggota tim HR sudah bisa menghapus akunnya sendiri): butuh keputusan atas data lowongan & pelamar.
