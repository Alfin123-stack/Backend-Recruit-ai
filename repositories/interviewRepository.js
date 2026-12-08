const supabase = require("../config/supabase");

// ── Applications (dipakai buat scoping ke company milik HR) ──
async function findApplicationsByJobIds(jobIds) {
  const { data } = await supabase
    .from("applications")
    .select("id, candidate_id, job_id, status, offer_status, jobs(title)")
    .in("job_id", jobIds);
  return data || [];
}

async function findShortlistedApplications(jobIds) {
  const { data, error } = await supabase
    .from("applications")
    .select("id, candidate_id, job_id, jobs(title)")
    .in("job_id", jobIds)
    .eq("status", "shortlisted");
  return { data, error };
}

async function findApplicationForOwnership(applicationId) {
  const { data } = await supabase
    .from("applications")
    .select("id, jobs(company_id)")
    .eq("id", applicationId)
    .single();
  return data;
}

async function findApplicationsByCandidateId(candidateId) {
  const { data, error } = await supabase
    .from("applications")
    .select("id, job_id, jobs(title, company_id, companies(name))")
    .eq("candidate_id", candidateId);
  return { data, error };
}

// Dipakai buat notifikasi (createInterview & updateInterview)
async function findAppDetailForNotif(applicationId) {
  const { data } = await supabase
    .from("applications")
    .select("candidate_id, jobs(title, companies(name))")
    .eq("id", applicationId)
    .single();
  return data;
}

// ── Interviews ─────────────────────────────────────────────
// `.in()` dikirim lewat URL GET; ratusan UUID melebihi batas panjang URL -> dipecah per 100 id lalu digabung.
const CHUNK = 100;
async function inChunks(ids, run) {
  const rows = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error } = await run(ids.slice(i, i + CHUNK));
    if (error) return { data: null, error };
    rows.push(...(data || []));
  }
  return { data: rows, error: null };
}

async function findByApplicationIds(appIds) {
  const { data, error } = await inChunks(appIds, (chunk) =>
    supabase.from("interviews").select("*").in("application_id", chunk).order("scheduled_at", { ascending: true }),
  );
  if (error) return { data: null, error };
  data.sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at)); // urutan global setelah penggabungan
  return { data, error: null };
}

async function findStatusByApplicationIds(appIds) {
  const { data } = await inChunks(appIds, (chunk) =>
    supabase.from("interviews").select("application_id, status").in("application_id", chunk),
  );
  return data || [];
}

async function findLatestByApplicationId(applicationId) {
  const { data } = await supabase
    .from("interviews")
    .select("id, status")
    .eq("application_id", applicationId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data;
}

async function insertInterview(applicationId, payload) {
  const { data, error } = await supabase
    .from("interviews")
    .insert([{ application_id: applicationId, ...payload }])
    .select()
    .single();
  return { data, error };
}

async function updateInterviewById(id, payload) {
  const { data, error } = await supabase
    .from("interviews")
    .update(payload)
    .eq("id", id)
    .select()
    .single();
  return { data, error };
}

async function findById(id) {
  const { data, error } = await supabase
    .from("interviews")
    .select("application_id, status, scheduled_at, type")
    .eq("id", id)
    .single();
  return { data, error };
}

async function findFullById(id) {
  const { data, error } = await supabase
    .from("interviews")
    .select("id, application_id, status, scheduled_at, type, location, notes, duration_minutes, round, interviewer_name, applications(candidate_id, jobs(title, company_id, companies(name)))")
    .eq("id", id)
    .maybeSingle();
  return { data, error };
}

module.exports = {
  findFullById,
  findApplicationsByJobIds,
  findShortlistedApplications,
  findApplicationForOwnership,
  findApplicationsByCandidateId,
  findAppDetailForNotif,
  findByApplicationIds,
  findStatusByApplicationIds,
  findLatestByApplicationId,
  insertInterview,
  updateInterviewById,
  findById,
};
