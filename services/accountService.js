const supabase = require("../config/supabase");
const storageService = require("./storageService");
const logger = require("../utils/logger");
const companyRepository = require("../repositories/companyRepository");
const { ValidationError, ConflictError } = require("../utils/errors");

const MISSING = (e) => !!e && (e.code === "42P01" || e.code === "PGRST205");

async function safeSelect(label, q) {
  const { data, error } = await q;
  if (error && !MISSING(error)) logger.warn({ err: error, label }, "export: query gagal");
  return data || [];
}

// Hak akses data pribadi (UU PDP): semua data milik pengguna dalam satu berkas JSON.
async function exportMyData(user) {
  const uid = user.id;
  const profile = await safeSelect("users", supabase.from("users").select("*").eq("id", uid));
  const applications = await safeSelect(
    "applications",
    supabase.from("applications").select("id, job_id, status, cv_url, created_at, offer_status, jobs(title, companies(name))").eq("candidate_id", uid),
  );
  const appIds = applications.map((a) => a.id);
  const byApp = async (table, cols) =>
    appIds.length ? safeSelect(table, supabase.from(table).select(cols).in("application_id", appIds)) : [];

  return {
    exported_at: new Date().toISOString(),
    profile: profile[0] || null,
    applications,
    resume_analysis: (await byApp("resume_analysis", "*")).map(({ embedding, ...rest }) => rest),
    status_history: await byApp("application_status_history", "*"),
    interviews: await byApp("interviews", "id, application_id, scheduled_at, type, location, status, round"),
    evaluations: await byApp("evaluations", "application_id, score, recommendation, notes, created_at"),
    cv_analysis: await safeSelect("cv_analysis", supabase.from("cv_analysis").select("*").eq("user_id", uid)),
    saved_jobs: await safeSelect("saved_jobs", supabase.from("saved_jobs").select("job_id, created_at").eq("candidate_id", uid)),
    notifications: await safeSelect("notifications", supabase.from("notifications").select("type, title, message, created_at").eq("user_id", uid)),
  };
}

async function del(table, column, value, isIn = false) {
  const q = supabase.from(table).delete();
  const { error } = await (isIn ? q.in(column, value) : q.eq(column, value));
  if (error && !MISSING(error)) throw error;
}

// Hak penghapusan. Untuk akun HR (pemilik company) tidak otomatis: butuh penanganan data lowongan/pelamar.
async function deleteMyAccount(user, confirm) {
  if (!["HAPUS", "DELETE"].includes(String(confirm ?? "").trim().toUpperCase())) {
    throw new ValidationError('Ketik "HAPUS" atau "DELETE" untuk mengonfirmasi');
  }
  const uid = user.id;

  if (user.role === "hr") {
    // Anggota tim HR (bukan pemilik company) boleh menghapus akunnya sendiri. Pemilik company tetap manual:
    // menghapusnya berarti memutuskan nasib lowongan & data pelamar (butuh keputusan bisnis/hukum).
    const owned = await companyRepository.findOwnedByHrId(uid);
    if (owned) {
      throw new ValidationError("Akun pemilik company tidak bisa dihapus mandiri. Hapus/transfer company lewat admin dukungan.");
    }
    try {
      await del("company_members", "user_id", uid);
      await del("notifications", "user_id", uid);
      await del("users", "id", uid);
    } catch (err) {
      if (err?.code === "23503") {
        throw new ConflictError("Akunmu terkait riwayat evaluasi/interview yang harus dipertahankan. Hubungi admin untuk anonimisasi.");
      }
      throw err;
    }
    const { error } = await supabase.auth.admin.deleteUser(uid);
    if (error) logger.error({ err: error, uid }, "Gagal menghapus auth user HR");
    logger.info({ uid }, "Akun anggota HR dihapus atas permintaan");
    return { ok: true };
  }
  if (user.role !== "candidate") throw new ValidationError("Peran akun tidak didukung untuk penghapusan mandiri.");

  const { data: apps } = await supabase.from("applications").select("id").eq("candidate_id", uid);
  const appIds = (apps || []).map((a) => a.id);

  if (appIds.length) {
    for (const table of ["resume_analysis", "application_status_history", "evaluations", "interviews"]) {
      await del(table, "application_id", appIds, true);
    }
    await del("notifications", "application_id", appIds, true);
  }
  await del("applications", "candidate_id", uid);
  await del("saved_jobs", "candidate_id", uid);
  await del("cv_analysis", "user_id", uid);
  await del("notifications", "user_id", uid);

  const files = await storageService.listUserFiles(uid);
  await storageService.removeFiles(files);

  await del("users", "id", uid);
  const { error } = await supabase.auth.admin.deleteUser(uid);
  if (error) logger.error({ err: error, uid }, "Gagal menghapus auth user (data aplikasi sudah dihapus)");
  logger.info({ uid, applications: appIds.length, files: files.length }, "Akun dihapus atas permintaan pengguna");
  return { ok: true };
}

module.exports = { exportMyData, deleteMyAccount };
