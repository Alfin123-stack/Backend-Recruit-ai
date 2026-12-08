const supabase = require("../config/supabase");
const logger = require("../utils/logger");

// Verifikasi token ke Supabase Auth (getUser memvalidasi ulang token), lalu ambil profil + role dari tabel users.
async function authenticate(token) {
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return { status: 401, error: "Token tidak valid" };

  const { data: profile, error: profileError } = await supabase.from("users").select("*").eq("id", data.user.id).single();
  if (profileError || !profile) return { status: 404, error: "User profile not found" };

  return { user: { ...data.user, ...profile } };
}

module.exports = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) return res.status(401).json({ error: "No token" });

    const result = await authenticate(token);
    if (result.error) return res.status(result.status).json({ error: result.error });

    req.user = result.user;
    next();
  } catch (err) {
    // Jangan bocorkan err.message mentah ke client.
    logger.error({ err }, "authMiddleware error");
    res.status(500).json({ error: "Terjadi kesalahan pada server" });
  }
};

module.exports.authenticate = authenticate;
