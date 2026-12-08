# Prosedur insiden data pribadi (kerangka)

> Dokumen kerja, **bukan nasihat hukum**. Isi bagian bertanda `____` dan tinjau dengan konsultan hukum. UU PDP (dan PP 33/2026 yang berlaku
> 16 Januari 2027) mengatur kewajiban notifikasi kegagalan pelindungan data; periksa tenggat dan pihak yang harus diberi tahu saat ini.

**Penanggung jawab (DPO / PIC):** ____  **Kontak:** ____  **Cadangan:** ____

## 1. Deteksi
Sumber sinyal: lonjakan 401/403/429 di log (`X-Request-Id` ada di setiap respons), notifikasi "CV perlu ditinjau manual", laporan pengguna, peringatan Supabase/Vercel/Upstash, `npm audit` di CI.

## 2. Tindakan 60 menit pertama
1. Catat waktu & sumber; buka catatan insiden (siapa, apa, kapan).
2. **Batasi**: cabut/rotasi kunci yang terlibat — `SUPABASE_SERVICE_ROLE_KEY`, `OFFER_TOKEN_SECRET` (membatalkan semua link offer), `GEMINI_KEY`, `GROQ_API_KEY`, `CRON_SECRET`, kredensial SMTP.
3. Bila CV bisa terbuka publik: pastikan bucket `cv_candidate` privat (migrasi `20261201000100`), lalu periksa log akses storage.
4. Amankan bukti: ekspor log (Vercel, Supabase) sebelum rotasi/retensi menghapusnya.

## 3. Penilaian
| Pertanyaan | Jawaban |
|---|---|
| Data apa yang terlibat (CV, kontak, hasil analisis, catatan HR)? | ____ |
| Berapa banyak subjek data & dari wilayah mana? | ____ |
| Apakah data terbaca pihak tak berwenang, atau hanya hilang/rusak? | ____ |
| Risiko bagi subjek (penipuan, diskriminasi, reputasi)? | ____ |

## 4. Pemberitahuan
Pihak yang mungkin harus diberi tahu: subjek data terdampak, otoritas PDP (bila sudah terbentuk/menetapkan prosedur), penyedia yang terlibat. Tenggat: ____ (periksa regulasi berlaku). Draf pesan ke pengguna: ____

## 5. Pemulihan & pelajaran
Perbaiki akar masalah, tambah tes yang mereproduksinya, perbarui `docs/AI-GOVERNANCE.md` & DPIA, catat tanggal selesai.

## Tombol darurat yang sudah ada di kode
- Matikan analisis AI: kosongkan `GEMINI_KEY` & `GROQ_API_KEY` → apply tetap jalan, analisis masuk antrean.
- Hentikan pembuatan offer baru: rotasi `OFFER_TOKEN_SECRET` (token lama tidak lagi valid).
- Hapus data seseorang: `DELETE /api/me` (kandidat) atau prosedur manual untuk akun pemilik company.
