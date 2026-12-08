const supabase = require("../config/supabase");

// `.in()` dikirim lewat URL GET: ~1000 UUID (~38 KB) melebihi batas panjang URL. Dipecah per 100 id.
async function findByIds(ids) {
  const unique = [...new Set(ids)];
  const out = [];
  for (let i = 0; i < unique.length; i += 100) {
    const { data } = await supabase.from("users").select("id, full_name, email").in("id", unique.slice(i, i + 100));
    out.push(...(data || []));
  }
  return out;
}

async function findById(id) {
  const { data } = await supabase
    .from("users")
    .select("full_name, email")
    .eq("id", id)
    .single();
  return data;
}

async function findByEmail(email) {
  const { data } = await supabase.from("users").select("id, email, role, full_name").ilike("email", email).maybeSingle();
  return data;
}

module.exports = {
  findByEmail, findByIds, findById };
