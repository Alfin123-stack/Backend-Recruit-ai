const supabase = require("../config/supabase");

// Satu-satunya tempat query Supabase untuk tabel `companies`.

// Pemilik (companies.hr_id) ATAU anggota tim (company_members). Tabel company_members bersifat opsional
// (migrasi); bila belum ada, perilaku sama seperti sebelumnya.
async function findByHrId(hrId) {
  const { data } = await supabase.from("companies").select("id").eq("hr_id", hrId).maybeSingle();
  if (data) return data;

  const { data: member, error } = await supabase
    .from("company_members")
    .select("company_id")
    .eq("user_id", hrId)
    .maybeSingle();
  if (error || !member) return null; // null kalau HR belum punya company
  return { id: member.company_id };
}

async function findHrIdByCompanyId(companyId) {
  const { data } = await supabase.from("companies").select("hr_id").eq("id", companyId).maybeSingle();
  return data?.hr_id || null;
}

async function findOwnedByHrId(hrId) {
  const { data } = await supabase.from("companies").select("id").eq("hr_id", hrId).maybeSingle();
  return data;
}

async function listMembers(companyId) {
  const { data, error } = await supabase
    .from("company_members")
    .select("user_id, role, created_at, users(full_name, email)")
    .eq("company_id", companyId)
    .order("created_at", { ascending: true });
  return { data, error };
}

async function addMember(companyId, userId, role, addedBy) {
  const { data, error } = await supabase
    .from("company_members")
    .insert([{ company_id: companyId, user_id: userId, role, added_by: addedBy }])
    .select()
    .single();
  return { data, error };
}

async function removeMember(companyId, userId) {
  const { error } = await supabase.from("company_members").delete().eq("company_id", companyId).eq("user_id", userId);
  return { error };
}

// Profil lengkap company untuk pemilik ATAU anggota tim.
async function findFullByHrId(hrId) {
  const company = await findByHrId(hrId);
  if (!company) return { data: null, error: { code: "PGRST116" } }; // "tidak ada baris" -> service mengembalikan null
  const { data, error } = await supabase.from("companies").select("*").eq("id", company.id).single();
  return { data, error };
}

// Semua HR yang harus menerima notifikasi company: pemilik + anggota tim.
async function listHrIds(companyId) {
  const ids = [];
  const { data: owner } = await supabase.from("companies").select("hr_id").eq("id", companyId).maybeSingle();
  if (owner?.hr_id) ids.push(owner.hr_id);
  const { data: members, error } = await supabase.from("company_members").select("user_id").eq("company_id", companyId);
  if (!error) for (const m of members || []) ids.push(m.user_id);
  return [...new Set(ids)];
}

async function insert(hrId, payload) {
  const { data, error } = await supabase
    .from("companies")
    .insert([{ hr_id: hrId, ...payload }])
    .select()
    .single();
  return { data, error };
}

async function updateByHrId(hrId, payload) {
  const { data, error } = await supabase
    .from("companies")
    .update(payload)
    .eq("hr_id", hrId)
    .select()
    .single();
  return { data, error };
}

async function findAllWithJobs() {
  const { data, error } = await supabase
    .from("companies")
    .select("id, name, description, company_size, logo_url, jobs(id, title, location, skills, is_active)");
  return { data, error };
}

async function findPublicById(id) {
  const { data, error } = await supabase
    .from("companies")
    .select("id, name, description, company_size, logo_url")
    .eq("id", id)
    .single();
  return { data, error };
}

module.exports = { listHrIds, findHrIdByCompanyId, findOwnedByHrId, listMembers, addMember, removeMember, findByHrId, findFullByHrId, insert, updateByHrId, findAllWithJobs, findPublicById };
