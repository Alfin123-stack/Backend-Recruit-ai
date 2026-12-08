const { cleanEnv, str, port, num } = require("envalid");

// Validasi env saat startup: app gagal start dengan pesan jelas, bukan error 500 samar saat endpoint dipanggil.
const env = cleanEnv(process.env, {
  SUPABASE_URL: str(),
  SUPABASE_SERVICE_ROLE_KEY: str(),
  OFFER_TOKEN_SECRET: str(),
  PORT: port({ default: 3000 }),
  FRONTEND_URLS: str({ default: "" }),

  // ── AI: minimal salah satu provider harus ada (dicek di bawah) ──
  GEMINI_KEY: str({ default: "" }),
  GEMINI_MODEL: str({ default: "gemini-3.8-flash" }),
  GEMINI_FALLBACK_MODEL: str({ default: "gemini-3.5-flash-lite" }),
  GROQ_API_KEY: str({ default: "" }),
  GROQ_MODEL: str({ default: "openai/gpt-oss-120b" }),
  GROQ_FALLBACK_MODEL: str({ default: "openai/gpt-oss-20b" }),
  LLM_PROVIDER_ORDER: str({ default: "gemini,groq" }),
  LLM_TIMEOUT_MS: num({ default: 15000 }),
  LLM_TOTAL_BUDGET_MS: num({ default: 45000 }),

  // ── Kuota & keamanan (opsional) ──
  // USER_DAILY_LIMIT: jumlah panggilan AI per akun per hari (analisis CV, chat, apply, reanalyze). 0 = semua panggilan AI ditolak.
  USER_DAILY_LIMIT: num({ default: 30 }),
  CRON_SECRET: str({ default: "" }),
  RETENTION_MONTHS: num({ default: 12 }),
  CV_BUCKET: str({ default: "cv_candidate" }),
  AI_OUTPUT_LANGUAGE: str({ default: "en" }),
  EMBEDDINGS_ENABLED: str({ default: "false" }),
  EMBEDDING_MODEL: str({ default: "gemini-embedding-001" }),

  // Upstash (rate limit & kuota terpusat). Tanpa ini fallback in-memory (tidak andal di serverless).
  UPSTASH_REDIS_REST_URL: str({ default: "" }),
  UPSTASH_REDIS_REST_TOKEN: str({ default: "" }),
  KV_REST_API_URL: str({ default: "" }),
  KV_REST_API_TOKEN: str({ default: "" }),
});

if (!env.GEMINI_KEY && !env.GROQ_API_KEY) {
  throw new Error("Set minimal salah satu: GEMINI_KEY atau GROQ_API_KEY (provider AI).");
}
if (process.env.NODE_ENV === "production" && !env.FRONTEND_URLS) {
  throw new Error("FRONTEND_URLS wajib di production (daftar origin frontend dipisah koma), jika tidak CORS memblokir frontend.");
}
if (process.env.NODE_ENV === "production" && env.OFFER_TOKEN_SECRET.length < 32) {
  throw new Error("OFFER_TOKEN_SECRET minimal 32 karakter di production.");
}

module.exports = env;
