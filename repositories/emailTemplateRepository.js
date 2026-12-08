const supabase = require("../config/supabase");

async function list(companyId) {
  const { data, error } = await supabase.from("email_templates").select("type, subject, body, updated_at").eq("company_id", companyId);
  return { data, error };
}
async function get(companyId, type) {
  const { data, error } = await supabase.from("email_templates").select("type, subject, body, updated_at").eq("company_id", companyId).eq("type", type).maybeSingle();
  return { data, error };
}
async function upsert(row) {
  const { data, error } = await supabase.from("email_templates").upsert([{ ...row, updated_at: new Date().toISOString() }], { onConflict: "company_id,type" }).select("type, subject, body, updated_at").single();
  return { data, error };
}
async function remove(companyId, type) {
  const { error } = await supabase.from("email_templates").delete().eq("company_id", companyId).eq("type", type);
  return { error };
}

module.exports = { list, get, upsert, remove };
