const rateLimit = require("express-rate-limit");
const logger = require("../utils/logger");
const env = require("../config/env");

// FIX (reliability/security): express-rate-limit default nyimpen counter DI
// MEMORI PROSES. Di Vercel (serverless), tiap invocation bisa jalan di
// container/instance berbeda -- counter di-reset tiap kali, jadi limiter
// TIDAK benar-benar konsisten membatasi apapun di production.
//
// Solusinya pakai store terpusat (Redis). Upstash dipilih karena
// serverless-friendly (REST-based, cocok dipasangkan dengan Vercel).
//
// FALLBACK: kalau env Upstash belum di-set (misal saat dev di lokal tanpa
// akun Upstash), otomatis jatuh ke in-memory limiter biasa supaya app tetap
// bisa jalan -- tapi WARNING di-log supaya tidak lupa di-setup untuk production.

let aiLimiter;

// Dukung 2 sumber penamaan env:
// 1. UPSTASH_REDIS_REST_URL/TOKEN -- kalau bikin database manual di upstash.com
// 2. KV_REST_API_URL/KV_REST_API_TOKEN -- kalau connect lewat Vercel
//    Marketplace (Storage tab di Vercel dashboard), ini nama default yang
//    dikasih Vercel begitu integrasi Upstash di-attach ke project.
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

const hasUpstashConfig = REDIS_URL && REDIS_TOKEN;

if (hasUpstashConfig) {
  const { Ratelimit } = require("@upstash/ratelimit");
  const { Redis } = require("@upstash/redis");

  const redis = new Redis({
    url: REDIS_URL,
    token: REDIS_TOKEN,
  });

  const limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, "60 s"),
    prefix: "recruitai:ai-limit",
  });

  aiLimiter = async (req, res, next) => {
    try {
      // Key per-user kalau sudah login (lebih adil), fallback ke IP kalau belum.
      const key = req.user?.id || req.ip;
      const { success, remaining, reset } = await limiter.limit(key);

      res.setHeader("X-RateLimit-Remaining", remaining);

      if (!success) {
        return res.status(429).json({
          error: "Terlalu banyak request AI, coba lagi sebentar lagi.",
          retryAt: new Date(reset).toISOString(),
        });
      }
      next();
    } catch (err) {
      // Kalau Upstash down/error, jangan block seluruh fitur AI -- log dan lanjut.
      logger.error({ err }, "Upstash rate limit error, request diteruskan tanpa limit");
      next();
    }
  };

  logger.info("Rate limiter AI: pakai Upstash Redis (serverless-safe)");
} else {
  logger.warn(
    "UPSTASH_REDIS_REST_URL/TOKEN belum di-set -- rate limiter AI pakai in-memory " +
      "(TIDAK reliable di serverless/multi-instance). Setup Upstash sebelum production.",
  );

  aiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    // Semua endpoint AI wajib login, jadi batas dihitung per akun (dipasang SETELAH authMiddleware).
    keyGenerator: (req) => req.user?.id || "unknown",
    message: { error: "Terlalu banyak request AI, coba lagi sebentar lagi." },
  });
}

// ── KUOTA HARIAN (biaya AI) ─────────────────────────────────────────────────
// Berbeda dari limiter per-menit: ini membatasi total panggilan AI per akun per hari (analisis CV, chat, apply, reanalyze).
// Nilai dibaca dari config/env.js sehingga USER_DAILY_LIMIT=0 benar-benar berarti 0 (bukan "pakai default").
// Catatan: tanpa Redis (Upstash) hitungan disimpan di memori tiap instance serverless, jadi batasnya bisa sedikit longgar.
const USER_DAILY = env.USER_DAILY_LIMIT;
if (!hasUpstashConfig) {
  logger.warn("Kuota harian AI memakai memori lokal (per instance). Cukup untuk uji coba; pasang Upstash bila pengguna banyak.");
}

const memoryCounts = new Map();
let dailyRedis = null;
if (hasUpstashConfig) {
  const { Redis } = require("@upstash/redis");
  dailyRedis = new Redis({ url: REDIS_URL, token: REDIS_TOKEN });
}

async function bumpDaily(key) {
  const day = new Date().toISOString().slice(0, 10);
  const k = `recruitai:daily:${day}:${key}`;
  if (dailyRedis) {
    const n = await dailyRedis.incr(k);
    if (n === 1) await dailyRedis.expire(k, 60 * 60 * 26);
    return n;
  }
  for (const old of memoryCounts.keys()) if (!old.includes(day)) memoryCounts.delete(old);
  const n = (memoryCounts.get(k) || 0) + 1;
  memoryCounts.set(k, n);
  return n;
}

const aiDailyQuota = async (req, res, next) => {
  const limit = USER_DAILY;
  try {
    const n = await bumpDaily(`u:${req.user.id}`);
    res.setHeader("X-Daily-Remaining", String(Math.max(limit - n, 0)));
    if (n > limit) {
      return res.status(429).json({ error: "Batas analisis harian tercapai. Coba lagi besok." });
    }
    return next();
  } catch (err) {
    // Redis bermasalah: jangan matikan fitur untuk user yang sudah login; catat saja.
    logger.error({ err }, "Kuota harian error, request diteruskan");
    return next();
  }
};

module.exports = { aiLimiter, aiDailyQuota };
