const supabase = require("../config/supabase");

// Dipakai getOwnedApplicationForHR (service) -- select juga candidate_id
// karena dibutuhkan untuk kirim notifikasi ke kandidat setelah evaluasi
// tersimpan.
async function findApplicationForHROwnership(applicationId) {
  const { data } = await supabase
    .from("applications")
    .select("id, candidate_id, jobs(company_id)")
    .eq("id", applicationId)
    .single();
  return data;
}

// Dipakai getEvaluationsByApplication -- shape beda dikit (butuh hr_id,
// bukan company_id) karena ownership check di sini beda arah (candidate
// ATAU HR boleh lihat, bukan cuma HR).
async function findApplicationForAccessCheck(applicationId) {
  const { data, error } = await supabase
    .from("applications")
    .select("id, candidate_id, jobs(company_id, companies(hr_id))")
    .eq("id", applicationId)
    .single();
  return { data, error };
}

async function findInterviewById(interviewId) {
  const { data } = await supabase
    .from("interviews")
    .select("id, application_id")
    .eq("id", interviewId)
    .single();
  return data;
}

// `criteria`/`override_reason` adalah kolom opsional (migrasi). Bila belum ada, simpan tanpa keduanya.
async function insert(payload) {
  const run = (row) => supabase.from("evaluations").insert([row]).select().single();
  let res = await run(payload);
  if (res.error && (res.error.code === "42703" || res.error.code === "PGRST204" || /column .* does not exist|Could not find the .* column/i.test(res.error.message || ""))) {
    const { criteria, override_reason, ...legacy } = payload;
    res = await run(legacy);
  }
  return res;
}

async function findByApplicationId(applicationId) {
  const { data, error } = await supabase
    .from("evaluations")
    .select("*, users(full_name)")
    .eq("application_id", applicationId)
    .order("created_at", { ascending: false });
  return { data, error };
}

// Dipakai untuk ambil job title + company name saat kirim notifikasi
// evaluasi ke kandidat.
async function findJobDetailByApplicationId(applicationId) {
  const { data } = await supabase
    .from("applications")
    .select("jobs(title, companies(name))")
    .eq("id", applicationId)
    .single();
  return data;
}

module.exports = {
  findApplicationForHROwnership,
  findApplicationForAccessCheck,
  findInterviewById,
  insert,
  findByApplicationId,
  findJobDetailByApplicationId,
};
