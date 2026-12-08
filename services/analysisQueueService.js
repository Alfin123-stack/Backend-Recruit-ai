// Antrean analisis berbasis Postgres (tanpa infrastruktur tambahan). Dipakai saat semua provider AI
// gagal ketika apply: lamaran tetap tersimpan, analisis dicoba ulang otomatis dengan backoff.
const supabase = require("../config/supabase");
const logger = require("../utils/logger");

const MAX_ATTEMPTS = 5;
const missing = (e) => !!e && (e.code === "42P01" || e.code === "PGRST205");

// delayMs: jeda sebelum worker boleh mengambil (saat apply, analisis inline masih berjalan -- cegah analisis ganda).
async function enqueue(applicationId, reason = "", delayMs = 0) {
  const { error } = await supabase.from("analysis_queue").upsert(
    { application_id: applicationId, status: "pending", attempts: 0, last_error: String(reason).slice(0, 500), run_after: new Date(Date.now() + delayMs).toISOString(), updated_at: new Date().toISOString() },
    { onConflict: "application_id" },
  );
  if (error && !missing(error)) logger.warn({ err: error, applicationId }, "Gagal enqueue analisis");
}

async function markDone(applicationId) {
  const { error } = await supabase.from("analysis_queue").update({ status: "done", updated_at: new Date().toISOString() }).eq("application_id", applicationId);
  if (error && !missing(error)) logger.warn({ err: error, applicationId }, "Gagal menandai antrean selesai");
}

async function processPending({ limit = 5, now = new Date() } = {}) {
  const { reanalyzeSystem } = require("./applicationService"); // lazy: hindari circular import
  const { data, error } = await supabase
    .from("analysis_queue")
    .select("application_id, attempts")
    .eq("status", "pending")
    .lte("run_after", now.toISOString())
    .order("run_after", { ascending: true })
    .limit(limit);
  if (error) {
    if (missing(error)) return { processed: 0, done: 0, failed: 0, skipped: "analysis_queue belum dimigrasi" };
    throw error;
  }

  let done = 0;
  let failed = 0;
  for (const job of data || []) {
    // Klaim atomik: hanya satu worker yang bisa memproses baris ini.
    const { data: claimed } = await supabase
      .from("analysis_queue")
      .update({ status: "running", updated_at: now.toISOString() })
      .eq("application_id", job.application_id)
      .eq("status", "pending")
      .select("application_id")
      .maybeSingle();
    if (!claimed) continue;

    try {
      await reanalyzeSystem(job.application_id);
      await supabase.from("analysis_queue").update({ status: "done", updated_at: new Date().toISOString() }).eq("application_id", job.application_id);
      done += 1;
    } catch (err) {
      const attempts = job.attempts + 1;
      const terminal = attempts >= MAX_ATTEMPTS || err.statusCode === 400 || err.statusCode === 404; // CV rusak/hilang: percuma diulang
      const delayMin = 5 * 2 ** (attempts - 1);
      await supabase
        .from("analysis_queue")
        .update({
          status: terminal ? "failed" : "pending",
          attempts,
          last_error: String(err.message).slice(0, 500),
          run_after: new Date(now.getTime() + delayMin * 60000).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("application_id", job.application_id);
      failed += 1;
      logger.warn({ err: err.message, applicationId: job.application_id, attempts, terminal }, "Analisis antrean gagal");
    }
  }
  return { processed: (data || []).length, done, failed };
}

module.exports = { enqueue, markDone, processPending, MAX_ATTEMPTS };
