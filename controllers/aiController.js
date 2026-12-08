const { analyzeCv } = require("../services/analysisService");

// Analisis CV (wajib login + email terverifikasi). Perlindungan: limiter per akun + kuota harian per akun, dipasang di routes/aiRoutes.js.
exports.analyze = async (req, res, next) => {
  try {
    const { text, jobDescription } = req.body;
    // Sebelumnya jobDescription dikirim frontend tapi diabaikan; sekarang dipakai untuk analisis yang sadar-lowongan.
    const job = jobDescription?.trim() ? { title: "", description: jobDescription.trim(), requirements: "", skills: [] } : null;
    const result = await analyzeCv({ text, job });
    res.json(result);
  } catch (err) {
    next(err);
  }
};
