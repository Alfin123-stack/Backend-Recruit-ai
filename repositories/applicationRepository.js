const supabase = require("../config/supabase");

// ── Ownership check (dipakai updateApplicationStatus, createOfferToken,
//    updateOnboardingSent -- sebelumnya di-copy-paste manual 3x di controller) ──
async function findWithJobCompany(id) {
  const { data, error } = await supabase
    .from("applications")
    .select("id, jobs(company_id)")
    .eq("id", id)
    .single();
  return { data, error };
}

// ── HR: daftar semua applications untuk sekumpulan job_id ──
async function findByJobIds(jobIds) {
  const { data, error } = await supabase
    .from("applications")
    .select(
      `
      id, status, offer_status, offer_expires_at, onboarding_sent, cv_url, created_at, candidate_id, job_id,
      jobs(id, title, companies(name)),
      resume_analysis(resume_score, matching_score, extracted_skills)
    `,
    )
    .in("job_id", jobIds)
    .order("created_at", { ascending: false });
  return { data, error };
}

// ── Candidate: apakah sudah pernah apply ke job ini ──
async function findByJobAndCandidate(jobId, candidateId) {
  const { data } = await supabase
    .from("applications")
    .select("id, status")
    .eq("job_id", jobId)
    .eq("candidate_id", candidateId)
    .maybeSingle();
  return data;
}

// Kolom baru (migrasi opsional) -- kalau belum dimigrasi, fallback ke payload lama supaya app tetap jalan.
function isMissingColumn(error) {
  return !!error && (error.code === "42703" || error.code === "PGRST204" || /column .* does not exist|Could not find the .* column/i.test(error.message || ""));
}
function isMissingTable(error) {
  return !!error && (error.code === "42P01" || error.code === "PGRST205" || /relation .* does not exist|Could not find the table/i.test(error.message || ""));
}

async function insert(payload, { consentAt } = {}) {
  const run = (row) => supabase.from("applications").insert([row]).select().single();
  let res = await run(consentAt ? { ...payload, ai_consent_at: consentAt } : payload);
  if (res.error && consentAt && isMissingColumn(res.error)) res = await run(payload);
  return res;
}

// Update dengan guard status saat ini (optimistic concurrency) -> 0 baris = status sudah berubah.
async function updateStatusIf(id, fromStatus, toStatus, extra = {}) {
  const { data, error } = await supabase
    .from("applications")
    .update({ status: toStatus, ...extra })
    .eq("id", id)
    .eq("status", fromStatus)
    .select("id, status, candidate_id, jobs(title)")
    .maybeSingle();
  return { data, error };
}

async function findForStatusChange(id) {
  const { data, error } = await supabase
    .from("applications")
    .select("id, status, offer_status, offer_expires_at, candidate_id, jobs(company_id, title)")
    .eq("id", id)
    .maybeSingle();
  return { data, error };
}

async function findForCv(id) {
  const { data, error } = await supabase
    .from("applications")
    .select("id, candidate_id, cv_url, job_id, jobs(id, title, description, requirements, skills, company_id)")
    .eq("id", id)
    .maybeSingle();
  return { data, error };
}

async function findByCompanyId(companyId, { limit = 500, offset = 0, status, jobId } = {}) {
  const build = (withTags) => {
    let q = supabase
      .from("applications")
      .select(
        `id, status, offer_status, offer_expires_at, onboarding_sent, cv_url, created_at, candidate_id, job_id${withTags ? ", tags" : ""},
       jobs!inner(id, title, company_id, companies(name)),
       resume_analysis(resume_score, matching_score, extracted_skills)`,
        { count: "exact" },
      )
      .eq("jobs.company_id", companyId)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (status) q = q.eq("status", status);
    if (jobId) q = q.eq("job_id", jobId);
    return q;
  };
  let res = await build(true);
  if (res.error && isMissingColumn(res.error)) res = await build(false); // kolom tags belum dimigrasi
  return { data: res.data, error: res.error, count: res.count };
}

async function updateTags(id, tags) {
  const { data, error } = await supabase.from("applications").update({ tags }).eq("id", id).select("id, tags").maybeSingle();
  return { data, error };
}

async function insertNote(row) {
  const { data, error } = await supabase.from("application_notes").insert([row]).select("id, body, author_id, created_at").single();
  return { data, error };
}
async function listNotes(applicationId) {
  const { data, error } = await supabase
    .from("application_notes")
    .select("id, body, author_id, created_at, users(full_name)")
    .eq("application_id", applicationId)
    .order("created_at", { ascending: false });
  return { data, error };
}
async function deleteNote(id, applicationId, authorId) {
  const { data, error } = await supabase
    .from("application_notes")
    .delete()
    .eq("id", id)
    .eq("application_id", applicationId)
    .eq("author_id", authorId)
    .select("id")
    .maybeSingle();
  return { data, error };
}

async function rpcMatchApplications(queryVector, companyId, count = 100) {
  const { data, error } = await supabase.rpc("match_applications", { query_embedding: queryVector, p_company: companyId, match_count: count });
  return { data, error };
}

async function insertStatusHistory(row) {
  const { error } = await supabase.from("application_status_history").insert([row]);
  return { error };
}

async function findStatusHistory(applicationId) {
  const { data, error } = await supabase
    .from("application_status_history")
    .select("id, from_status, to_status, changed_by, reason, created_at")
    .eq("application_id", applicationId)
    .order("created_at", { ascending: true });
  return { data, error };
}

async function updateOfferStatusIfPending(id, updateData) {
  const { data, error } = await supabase
    .from("applications")
    .update(updateData)
    .eq("id", id)
    .eq("offer_status", "pending")
    .select()
    .maybeSingle();
  return { data, error };
}

async function updateStatus(id, status) {
  const { data, error } = await supabase
    .from("applications")
    .update({ status })
    .eq("id", id)
    .select("id, status, candidate_id, jobs(title)")
    .single();
  return { data, error };
}

// ── Candidate: daftar applications milik sendiri ──
async function findByCandidateId(candidateId) {
  const { data, error } = await supabase
    .from("applications")
    .select(
      `
      id, status, created_at, cv_url, job_id,
      jobs(title, companies(name)),
      resume_analysis(resume_score, matching_score)
    `,
    )
    .eq("candidate_id", candidateId)
    .order("created_at", { ascending: false });
  return { data, error };
}

async function updateOfferPending(id, expiresAt) {
  const { error } = await supabase
    .from("applications")
    .update({ offer_status: "pending", offer_expires_at: expiresAt })
    .eq("id", id);
  return { error };
}

async function findOfferDetail(id) {
  const { data, error } = await supabase
    .from("applications")
    .select(
      "id, candidate_id, status, offer_status, offer_expires_at, jobs(title, companies(id, hr_id, name))",
    )
    .eq("id", id)
    .single();
  return { data, error };
}

async function updateOfferStatus(id, updateData) {
  const { data, error } = await supabase
    .from("applications")
    .update(updateData)
    .eq("id", id)
    .select()
    .single();
  return { data, error };
}

async function updateOnboardingSent(id, onboardingSent) {
  const { data, error } = await supabase
    .from("applications")
    .update({ onboarding_sent: onboardingSent })
    .eq("id", id)
    .select("id, onboarding_sent, candidate_id, jobs(title)")
    .single();
  return { data, error };
}

async function insertResumeAnalysis(applicationId, analysis) {
  const base = {
    application_id: applicationId,
    resume_score: analysis.resumeScore,
    matching_score: analysis.matchingScore ?? 0,
    ats_score: analysis.atsScore,
    overall_score: analysis.overallScore,
    extracted_skills: analysis.skills,
    categories: analysis.categories,
    strengths: analysis.strengths,
    improvements: analysis.improvements,
  };
  const extended = {
    ...base,
    ats_checks: analysis.atsChecks ?? null,
    match_breakdown: analysis.matching ?? null,
    ai_meta: analysis.aiMeta ?? null,
    injection_flagged: !!analysis.aiMeta?.injectionFlagged,
  };

  const { data: existing } = await supabase.from("resume_analysis").select("id").eq("application_id", applicationId).maybeSingle();
  const write = (row) =>
    existing
      ? supabase.from("resume_analysis").update(row).eq("id", existing.id)
      : supabase.from("resume_analysis").insert([row]);

  // Coba varian terlengkap dulu; kolom opsional yang belum dimigrasi -> turun ke varian lebih sederhana.
  const { toPgVector } = require("../services/embeddingService");
  const variants = [];
  if (analysis.embedding) variants.push({ ...extended, embedding: toPgVector(analysis.embedding) });
  variants.push(extended, base);
  let error = null;
  for (const row of variants) {
    ({ error } = await write(row));
    if (!error || !isMissingColumn(error)) break;
  }
  return { error };
}

async function findResumeAnalysis(applicationId) {
  const { data, error } = await supabase.from("resume_analysis").select("*").eq("application_id", applicationId).maybeSingle();
  return { data, error };
}

module.exports = {
  updateTags,
  insertNote,
  listNotes,
  deleteNote,
  rpcMatchApplications,
  isMissingColumn,
  isMissingTable,
  updateStatusIf,
  findForStatusChange,
  findForCv,
  findByCompanyId,
  insertStatusHistory,
  findStatusHistory,
  updateOfferStatusIfPending,
  findResumeAnalysis,
  findWithJobCompany,
  findByJobIds,
  findByJobAndCandidate,
  insert,
  updateStatus,
  findByCandidateId,
  updateOfferPending,
  findOfferDetail,
  updateOfferStatus,
  updateOnboardingSent,
  insertResumeAnalysis,
};
