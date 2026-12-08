const router = require("express").Router();
const crypto = require("crypto");
const { purgeRejectedCvs } = require("../services/retentionService");
const { processPending } = require("../services/analysisQueueService");

// Vercel Cron memanggil GET dengan header "Authorization: Bearer <CRON_SECRET>".
function cronAuth(req, res, next) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ error: "CRON_SECRET belum dikonfigurasi" });
  const given = Buffer.from(req.headers.authorization || "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

router.get("/retention", cronAuth, async (req, res, next) => {
  try {
    res.json(await purgeRejectedCvs());
  } catch (err) {
    next(err);
  }
});

// Worker antrean analisis (mencoba ulang analisis CV yang gagal saat apply). Jalankan tiap beberapa menit.
router.get("/analysis", cronAuth, async (req, res, next) => {
  try {
    res.json(await processPending({ limit: Number(req.query.limit) || 5 }));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
