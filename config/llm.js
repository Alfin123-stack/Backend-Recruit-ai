// Konfigurasi LLM dibaca saat dipanggil (bukan saat require) supaya mudah di-override di test
// dan tidak bergantung urutan load modul.
const DEFAULTS = {
  geminiModel: "gemini-3.8-flash",
  geminiFallbackModel: "gemini-3.5-flash-lite",
  groqModel: "openai/gpt-oss-120b",
  groqFallbackModel: "openai/gpt-oss-20b",
  providerOrder: "gemini,groq",
  timeoutMs: 15000, // per percobaan; Gemini + cadangan + Groq (3 x 15 dtk) tetap muat dalam anggaran total
  totalBudgetMs: 45000, // total seluruh rantai; harus < maxDuration fungsi (vercel.json: 60 dtk) dikurangi unduh/ekstrak/simpan
  transientRetries: 1,
  breakerThreshold: 3,
  breakerCooldownMs: 60000,
};

const num = (v, d) => (v !== undefined && v !== "" && !Number.isNaN(Number(v)) ? Number(v) : d);

function getLlmConfig() {
  const e = process.env;
  return {
    geminiKey: e.GEMINI_KEY || "",
    geminiModel: e.GEMINI_MODEL || DEFAULTS.geminiModel,
    geminiFallbackModel: e.GEMINI_FALLBACK_MODEL || DEFAULTS.geminiFallbackModel,
    groqKey: e.GROQ_API_KEY || "",
    groqModel: e.GROQ_MODEL || DEFAULTS.groqModel,
    groqFallbackModel: e.GROQ_FALLBACK_MODEL || DEFAULTS.groqFallbackModel,
    groqBaseUrl: e.GROQ_BASE_URL || "https://api.groq.com/openai/v1",
    providerOrder: (e.LLM_PROVIDER_ORDER || DEFAULTS.providerOrder)
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    timeoutMs: num(e.LLM_TIMEOUT_MS, DEFAULTS.timeoutMs),
    totalBudgetMs: num(e.LLM_TOTAL_BUDGET_MS, DEFAULTS.totalBudgetMs),
    transientRetries: num(e.LLM_TRANSIENT_RETRIES, DEFAULTS.transientRetries),
    breakerThreshold: num(e.LLM_BREAKER_THRESHOLD, DEFAULTS.breakerThreshold),
    breakerCooldownMs: num(e.LLM_BREAKER_COOLDOWN_MS, DEFAULTS.breakerCooldownMs),
  };
}

module.exports = { getLlmConfig, DEFAULTS };
