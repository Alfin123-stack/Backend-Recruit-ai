const applicationRepository = require("../repositories/applicationRepository");
const companyRepository = require("../repositories/companyRepository");
const { getHRApplications, assertApplicationOwnedByHR, updateApplicationStatus } = require("./applicationService");
const embeddings = require("./embeddingService");
const { ValidationError, NotFoundError, AppError } = require("../utils/errors");
const logger = require("../utils/logger");

const tokens = (q) => String(q || "").toLowerCase().split(/[^a-z0-9+#.]+/).filter((t) => t.length >= 2);

function keywordScore(item, qTokens) {
  if (!qTokens.length) return 0;
  const hay = [
    item.candidate_name,
    item.job_title,
    ...(item.tags || []),
    ...(item.extracted_skills || []).map((s) => (typeof s === "string" ? s : s?.name)),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  const hit = qTokens.filter((t) => hay.includes(t)).length;
  return hit / qTokens.length; // 0..1
}

// Talent pool = seluruh pelamar company (lintas lowongan, semua status) yang bisa dicari ulang.
// q diproses secara semantik bila embedding aktif & tersimpan, jika tidak pencarian kata kunci.
async function searchTalentPool(hrId, { q, tag, status, job_id, limit = 50 } = {}) {
  const company = await companyRepository.findByHrId(hrId);
  if (!company) return { items: [], mode: "none" };

  const { items } = await getHRApplications(hrId, { limit: 1000, status, job_id });
  let pool = tag ? items.filter((i) => (i.tags || []).includes(String(tag).toLowerCase())) : items;
  const cap = Math.min(Math.max(Number(limit) || 50, 1), 200);

  if (!q || !String(q).trim()) {
    return { items: pool.slice(0, cap).map((i) => ({ ...i, relevance: null })), mode: "browse" };
  }

  const query = String(q).trim().slice(0, 200);
  const qTokens = tokens(query);
  let semantic = new Map();
  let mode = "keyword";
  const qv = await embeddings.embedQuery(query);
  if (qv) {
    const { data, error } = await applicationRepository.rpcMatchApplications(embeddings.toPgVector(qv), company.id, 200);
    if (error) logger.warn({ err: error.message }, "match_applications gagal; pakai kata kunci");
    else if (data?.length) {
      semantic = new Map(data.map((r) => [r.application_id, r.similarity]));
      mode = "semantic+keyword";
    }
  }

  const scored = pool
    .map((i) => {
      const kw = keywordScore(i, qTokens);
      const sem = semantic.has(i.id) ? embeddings.similarityToScore(semantic.get(i.id)) / 100 : 0;
      const relevance = Math.round((mode === "keyword" ? kw : 0.7 * sem + 0.3 * kw) * 100);
      return { ...i, relevance };
    })
    .filter((i) => i.relevance > 0)
    .sort((a, b) => b.relevance - a.relevance);

  return { items: scored.slice(0, cap), mode };
}

async function setTags(hrId, applicationId, tags) {
  await assertApplicationOwnedByHR(hrId, applicationId);
  const clean = [...new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 10);
  const { data, error } = await applicationRepository.updateTags(applicationId, clean);
  if (error) {
    if (applicationRepository.isMissingColumn(error)) throw new AppError("Fitur tag membutuhkan migrasi database terbaru", 501);
    throw error;
  }
  if (!data) throw new NotFoundError("Lamaran tidak ditemukan");
  return { id: data.id, tags: data.tags || [] };
}

async function addNote(hrId, applicationId, body) {
  await assertApplicationOwnedByHR(hrId, applicationId);
  const text = String(body || "").trim();
  if (!text) throw new ValidationError("Catatan tidak boleh kosong");
  const { data, error } = await applicationRepository.insertNote({ application_id: applicationId, author_id: hrId, body: text.slice(0, 2000) });
  if (error) {
    if (applicationRepository.isMissingTable(error)) throw new AppError("Fitur catatan membutuhkan migrasi database terbaru", 501);
    throw error;
  }
  return data;
}

async function listNotes(hrId, applicationId) {
  await assertApplicationOwnedByHR(hrId, applicationId);
  const { data, error } = await applicationRepository.listNotes(applicationId);
  if (error) {
    if (applicationRepository.isMissingTable(error)) return [];
    throw error;
  }
  return (data || []).map((n) => ({ id: n.id, body: n.body, author_id: n.author_id, author_name: n.users?.full_name || null, created_at: n.created_at }));
}

async function deleteNote(hrId, applicationId, noteId) {
  await assertApplicationOwnedByHR(hrId, applicationId);
  const { data, error } = await applicationRepository.deleteNote(noteId, applicationId, hrId); // hanya penulis catatan
  if (error) throw error;
  if (!data) throw new NotFoundError("Catatan tidak ditemukan atau bukan milikmu");
  return { ok: true };
}

// Ubah status banyak lamaran sekaligus. Setiap item tetap melewati state machine + cek kepemilikan sendiri-sendiri.
async function bulkUpdateStatus(hrId, ids, status, skipStatusNotification) {
  const results = [];
  for (const id of ids) {
    try {
      await updateApplicationStatus(hrId, id, { status, skipStatusNotification });
      results.push({ id, ok: true });
    } catch (err) {
      results.push({ id, ok: false, error: err.message, code: err.statusCode || 500 });
    }
  }
  const succeeded = results.filter((r) => r.ok).length;
  return { results, succeeded, failed: results.length - succeeded };
}

module.exports = { searchTalentPool, setTags, addNote, listNotes, deleteNote, bulkUpdateStatus, keywordScore };
