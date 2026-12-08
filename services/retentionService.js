const supabase = require("../config/supabase");
const storageService = require("./storageService");
const logger = require("../utils/logger");

// Retensi minimisasi data: CV pelamar yang DITOLAK dihapus dari storage setelah N bulan
// (record lamaran & riwayat tetap ada untuk audit). Default 12 bulan, atur lewat RETENTION_MONTHS.
async function purgeRejectedCvs({ months = Number(process.env.RETENTION_MONTHS) || 12, batch = 200, now = new Date() } = {}) {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - months);

  const { data, error } = await supabase
    .from("applications")
    .select("id, cv_url")
    .eq("status", "rejected")
    .not("cv_url", "is", null)
    .lt("created_at", cutoff.toISOString())
    .limit(batch);
  if (error) throw error;

  let purged = 0;
  for (const app of data || []) {
    const path = storageService.pathFromUrl(app.cv_url) || (/^https?:/i.test(app.cv_url) ? null : app.cv_url);
    try {
      if (path) await storageService.removeFiles([path]);
      const { error: upErr } = await supabase.from("applications").update({ cv_url: null }).eq("id", app.id);
      if (upErr) throw upErr;
      purged += 1;
    } catch (err) {
      logger.warn({ err, applicationId: app.id }, "Retensi: gagal menghapus CV");
    }
  }
  logger.info({ purged, scanned: (data || []).length, months }, "Retensi CV selesai");
  return { purged, scanned: (data || []).length, cutoff: cutoff.toISOString() };
}

module.exports = { purgeRejectedCvs };
