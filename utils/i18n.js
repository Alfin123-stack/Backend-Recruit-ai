// Pesan error ditulis dalam Bahasa Indonesia di kode sumber. Antarmuka frontend berbahasa Inggris, jadi respons
// diterjemahkan di satu titik (wrapper res.json di requestContext): default "en"; kirim header `X-Lang: id`
// untuk pesan asli. tests/i18n.test.js memastikan setiap pesan di kode punya terjemahan (tidak ada yang terlewat).
const EN = {
  // — umum —
  "Data tidak ditemukan": "Not found",
  "Input tidak valid": "Invalid input",
  "Data sudah ada / konflik": "Already exists / conflict",
  "Terjadi kesalahan pada server": "Something went wrong on the server",
  "Endpoint tidak ditemukan": "Endpoint not found",
  "Autentikasi diperlukan": "Authentication required",
  "Token tidak valid": "Invalid token",
  "Anda tidak memiliki akses ke lamaran ini": "You do not have access to this application",
  "Application ID diperlukan": "Application ID is required",
  "Sudah disimpan": "Already saved",
  "CRON_SECRET belum dikonfigurasi": "CRON_SECRET is not configured",
  "Tidak ada field valid untuk diupdate": "No valid fields to update",
  "Status tidak valid": "Invalid status",
  "type tidak valid": "Invalid type",
  "title dan message wajib diisi": "title and message are required",
  "application_id wajib diisi": "application_id is required",
  "application_id dan scheduled_at wajib diisi": "application_id and scheduled_at are required",
  "job_id wajib diisi": "job_id is required",
  "job_id harus UUID valid": "job_id must be a valid UUID",
  "cv_url harus URL valid": "cv_url must be a valid URL",
  "expires_at wajib diisi": "expires_at is required",
  "expires_at tidak valid": "expires_at is invalid",
  "expires_at harus di masa depan": "expires_at must be in the future",
  "offer_status tidak valid": "Invalid offer_status",
  "onboarding_sent harus boolean": "onboarding_sent must be a boolean",
  "recommendation tidak valid": "Invalid recommendation",
  "score harus angka bulat 1-10": "score must be a whole number from 1 to 10",
  "interview_id tidak sesuai dengan application_id": "interview_id does not match application_id",
  "Tanggal/waktu tidak valid": "Invalid date/time",
  "Title wajib diisi": "Title is required",
  "Nama perusahaan wajib diisi": "Company name is required",
  "Perusahaan tidak ditemukan": "Company not found",
  "HR belum memiliki company, buat company terlebih dahulu": "You do not have a company yet. Create one first",
  "HR sudah memiliki perusahaan": "This HR user already has a company",
  "Lowongan tidak ditemukan": "Job not found",
  "Interview tidak ditemukan": "Interview not found",
  "Lamaran tidak ditemukan": "Application not found",
  "Status tidak valid.": "Invalid status.",
  // — lamaran / offer / status —
  "Kamu sudah melamar ke posisi ini": "You have already applied for this position",
  "Lowongan tidak ditemukan atau sudah ditutup": "This job was not found or is closed",
  "Lowongan sudah melewati batas waktu pendaftaran": "The application deadline for this job has passed",
  "Persetujuan pemrosesan data wajib diberikan": "You must accept the data processing notice",
  "Persetujuan pemrosesan data (termasuk analisis AI) wajib diberikan": "You must accept the data processing notice (including AI analysis)",
  "Offer belum dibuat. Buat offer letter terlebih dahulu sebelum mengubah status ke offered.": "No offer exists yet. Create the offer letter before moving to \"offered\".",
  "Offer sudah kedaluwarsa. Buat offer baru.": "The offer has expired. Create a new one.",
  "Offer sudah kedaluwarsa": "The offer has expired",
  "Kandidat baru bisa berstatus hired setelah offer diterima.": "A candidate can only be marked hired after accepting the offer.",
  "Offer sudah diterima kandidat; status tidak bisa dimundurkan.": "The candidate already accepted the offer; the status cannot be moved back.",
  "Offer sudah diterima kandidat.": "The candidate already accepted the offer.",
  "Offer hanya bisa dibuat untuk kandidat yang sudah dievaluasi.": "Offers can only be created for evaluated candidates.",
  "Offer ini sudah tidak berlaku.": "This offer is no longer valid.",
  "Offer sudah direspons sebelumnya.": "This offer has already been answered.",
  "Masa berlaku offer maksimal 120 hari": "An offer can be valid for 120 days at most",
  "Status lamaran baru saja berubah. Muat ulang halaman lalu coba lagi.": "The application status just changed. Reload the page and try again.",
  "Tinjauan manual hanya dapat diminta untuk lamaran yang ditolak.": "A human review can only be requested for rejected applications.",
  "Permintaan tinjauan manual sudah dikirim untuk lamaran ini.": "A human review was already requested for this application.",
  "Analisis belum tersedia": "The analysis is not available yet",
  // — CV / file —
  "File CV wajib diunggah": "Please upload your CV",
  "File CV bukan milikmu": "That CV file does not belong to you",
  "Lokasi file CV tidak valid": "Invalid CV file location",
  "Hanya file PDF yang didukung": "Only PDF files are supported",
  "File CV tidak ditemukan di penyimpanan. Unggah ulang CV-mu.": "The CV file was not found in storage. Please upload it again.",
  "Ukuran CV maksimal 5MB": "The CV can be 5MB at most",
  "File bukan PDF yang valid": "The file is not a valid PDF",
  "CV tidak dapat dibuka": "The CV could not be opened",
  "CV tidak tersedia": "No CV is available",
  "Teks CV tidak terbaca atau terlalu pendek (mungkin PDF hasil scan/gambar).": "The CV text could not be read or is too short (it may be a scanned/image PDF).",
  "Teks CV tidak ditemukan": "CV text not found",
  "Teks CV terlalu panjang (maks 15.000 karakter)": "The CV text is too long (15,000 characters at most)",
  // — AI / kuota —
  "Layanan AI sedang tidak tersedia, coba lagi sebentar lagi.": "The AI service is temporarily unavailable. Please try again shortly.",
  "Provider AI belum dikonfigurasi (GEMINI_KEY / GROQ_API_KEY).": "No AI provider is configured (GEMINI_KEY / GROQ_API_KEY).",
  "Terlalu banyak request AI, coba lagi sebentar lagi.": "Too many AI requests. Please try again shortly.",
  "Email belum terverifikasi. Verifikasi emailmu lalu coba lagi.": "Your email is not verified yet. Verify your email and try again.",
  "Batas analisis harian tercapai. Coba lagi besok.": "You reached the daily analysis limit. Try again tomorrow.",
  "Message tidak boleh kosong": "The message cannot be empty",
  "Pesan terlalu panjang (maks 2.000 karakter)": "The message is too long (2,000 characters at most)",
  // — fitur: catatan/tag/tim/template/slot —
  "Catatan tidak boleh kosong": "The note cannot be empty",
  "Catatan tidak ditemukan atau bukan milikmu": "Note not found or not yours",
  "Fitur catatan membutuhkan migrasi database terbaru": "Notes need the latest database migration",
  "Fitur tag membutuhkan migrasi database terbaru": "Tags need the latest database migration",
  "Fitur self-scheduling membutuhkan migrasi database terbaru": "Self-scheduling needs the latest database migration",
  "Fitur template email membutuhkan migrasi database terbaru": "Email templates need the latest database migration",
  "Jenis template tidak dikenal": "Unknown template type",
  "Template khusus belum dibuat (pakai bawaan)": "No custom template yet (the default is used)",
  "Hanya pemilik company yang dapat mengubah profil company": "Only the company owner can edit the company profile",
  "Hanya pemilik company yang dapat mengelola anggota tim": "Only the company owner can manage team members",
  "Pengguna dengan email tersebut belum terdaftar": "No user with that email is registered yet",
  "Pengguna tersebut bukan akun HR": "That user is not an HR account",
  "Kamu sudah menjadi pemilik company ini": "You already own this company",
  "Pengguna tersebut sudah memiliki company sendiri": "That user already has their own company",
  "Pengguna sudah menjadi anggota tim": "That user is already on the team",
  "Format waktu slot tidak valid": "Invalid time slot format",
  "Berikan 1–10 slot waktu": "Provide 1–10 time slots",
  "Semua slot harus minimal 30 menit dari sekarang": "Every slot must be at least 30 minutes from now",
  "Slot maksimal 60 hari ke depan": "Slots can be 60 days ahead at most",
  "Slot interview hanya bisa ditawarkan untuk kandidat berstatus shortlisted atau interview.": "Interview slots can only be offered to shortlisted or interview-stage candidates.",
  "Masih ada tawaran slot yang belum dipilih untuk kandidat ini. Batalkan dulu bila ingin mengganti.": "This candidate still has an open slot offer. Cancel it first to replace it.",
  "Tawaran jadwal tidak ditemukan": "Slot offer not found",
  "Tawaran jadwal ini sudah tidak aktif.": "This slot offer is no longer active.",
  "Tawaran jadwal ini baru saja dipilih.": "This slot offer was just taken.",
  "Tawaran ini sudah tidak aktif.": "This offer is no longer active.",
  "Slot yang dipilih tidak ada di tawaran": "The chosen slot is not part of the offer",
  "Slot tersebut sudah lewat. Minta HR menawarkan jadwal baru.": "That slot has passed. Ask HR to offer new times.",
  "Gagal menjadwalkan interview, coba lagi.": "Could not schedule the interview. Please try again.",
  // — akun —
  "Peran akun tidak didukung untuk penghapusan mandiri.": "This account type cannot be deleted by yourself.",
  "Akun pemilik company tidak bisa dihapus mandiri. Hapus/transfer company lewat admin dukungan.": "A company owner account cannot be deleted by yourself. Ask support to delete or transfer the company.",
  "Akunmu terkait riwayat evaluasi/interview yang harus dipertahankan. Hubungi admin untuk anonimisasi.": "Your account is linked to evaluation/interview records that must be kept. Contact support to anonymise it.",
};

// Pesan dinamis (mengandung variabel).
const PATTERNS = [
  [/^Perubahan status dari "(.+)" ke "(.+)" tidak diizinkan$/, (_, a, b) => `Changing the status from "${a}" to "${b}" is not allowed`],
  [/^Offer sudah pernah direspons sebelumnya \((.+)\)$/, (_, s) => `This offer was already answered (${s})`],
  [/^Ketik "HAPUS" atau "DELETE" untuk mengonfirmasi$/, () => 'Type "DELETE" to confirm'],
  [/^Placeholder tidak dikenal: (.+)\. Yang tersedia: (.+)$/, (_, a, b) => `Unknown placeholder: ${a}. Available: ${b}`],
];

function translate(message, lang = "en") {
  if (lang !== "en" || typeof message !== "string") return message;
  if (EN[message]) return EN[message];
  for (const [re, fn] of PATTERNS) {
    const m = message.match(re);
    if (m) return fn(...m);
  }
  return message;
}

// Header khusus `X-Lang: id` memilih Bahasa Indonesia; selain itu "en". Sengaja BUKAN Accept-Language:
// browser pengguna berbahasa Indonesia otomatis mengirim "id-ID", padahal UI frontend berbahasa Inggris.
function pickLang(header) {
  return String(header || "").trim().toLowerCase().startsWith("id") ? "id" : "en";
}

module.exports = { translate, pickLang, EN };
