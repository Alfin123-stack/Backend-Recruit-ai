const supabase = require("../config/supabase");

const COLS = "id, application_id, slots, duration_minutes, type, location, notes, status, picked_slot, interview_id, created_at";
const WITH_APP = `${COLS}, applications(candidate_id, status, jobs(title, company_id, companies(name, hr_id)))`;

async function insert(row) {
  const { data, error } = await supabase.from("interview_slot_offers").insert([row]).select(COLS).single();
  return { data, error };
}
async function findById(id) {
  const { data, error } = await supabase.from("interview_slot_offers").select(WITH_APP).eq("id", id).maybeSingle();
  return { data, error };
}
async function findOpenByApplication(applicationId) {
  const { data, error } = await supabase.from("interview_slot_offers").select("id, slots").eq("application_id", applicationId).eq("status", "open");
  return { data, error };
}
async function listForCandidate(candidateId) {
  const { data, error } = await supabase
    .from("interview_slot_offers")
    .select(`${COLS}, applications!inner(candidate_id, jobs(title, companies(name)))`)
    .eq("applications.candidate_id", candidateId)
    .eq("status", "open")
    .order("created_at", { ascending: false });
  return { data, error };
}
async function listForCompany(companyId) {
  const { data, error } = await supabase
    .from("interview_slot_offers")
    .select(`${COLS}, applications!inner(candidate_id, jobs!inner(title, company_id))`)
    .eq("applications.jobs.company_id", companyId)
    .order("created_at", { ascending: false })
    .limit(200);
  return { data, error };
}
// Perubahan atomik: hanya berhasil bila status MASIH "open".
async function transitionIfOpen(id, patch) {
  const { data, error } = await supabase.from("interview_slot_offers").update(patch).eq("id", id).eq("status", "open").select(COLS).maybeSingle();
  return { data, error };
}
async function update(id, patch) {
  const { error } = await supabase.from("interview_slot_offers").update(patch).eq("id", id);
  return { error };
}

module.exports = { insert, findById, findOpenByApplication, listForCandidate, listForCompany, transitionIfOpen, update };
