const { ForbiddenError } = require("../utils/errors");

// Wajib dipasang SETELAH authMiddleware. Akun yang emailnya belum terverifikasi tidak boleh memakai analisis AI
// (mencegah pendaftaran massal dengan email palsu untuk menghabiskan kuota AI).
// Pengguna login Google/OAuth otomatis dianggap terverifikasi oleh Supabase (email_confirmed_at terisi).
module.exports = (req, res, next) => {
  if (!req.user?.email_confirmed_at) {
    return next(new ForbiddenError("Email belum terverifikasi. Verifikasi emailmu lalu coba lagi."));
  }
  next();
};
