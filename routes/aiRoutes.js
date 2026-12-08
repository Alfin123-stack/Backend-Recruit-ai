const router = require("express").Router();
const { analyze } = require("../controllers/aiController");
const authMiddleware = require("../middleware/authMiddleware");
const requireVerifiedEmail = require("../middleware/requireVerifiedEmail");
const validate = require("../middleware/validate");
const { aiLimiter, aiDailyQuota } = require("../middleware/rateLimiters");
const { analyzeSchema } = require("../validators/aiValidator");

// Analisis CV WAJIB login (akun dengan email terverifikasi). Urutan: login -> email terverifikasi ->
// batas per menit (per akun) -> validasi input -> kuota harian -> analisis.
router.post("/analyze", authMiddleware, requireVerifiedEmail, aiLimiter, validate(analyzeSchema), aiDailyQuota, analyze);

module.exports = router;
