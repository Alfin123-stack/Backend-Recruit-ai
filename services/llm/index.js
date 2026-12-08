const logger = require("../../utils/logger");
const { getLlmConfig } = require("../../config/llm");
const gemini = require("./gemini");
const groq = require("./groq");
const { parseJsonLoose } = require("./json");
const { LLMError, LLMUnavailableError } = require("./errors");

const providers = { gemini, groq };

// Circuit breaker sederhana per (provider:model): setelah beberapa kegagalan berturut-turut
// (mis. model sudah dimatikan / kuota habis) model itu dilewati sementara, jadi request
// berikutnya langsung ke cadangan tanpa menunggu timeout lagi.
const breaker = new Map();

function isOpen(key) {
  const b = breaker.get(key);
  return !!b && b.openUntil > Date.now();
}
function recordFail(key, cfg) {
  const b = breaker.get(key) || { fails: 0, openUntil: 0 };
  b.fails += 1;
  if (b.fails >= cfg.breakerThreshold) {
    b.openUntil = Date.now() + cfg.breakerCooldownMs;
    b.fails = 0;
  }
  breaker.set(key, b);
}
function recordOk(key) {
  breaker.delete(key);
}

function buildPlan(cfg) {
  const plan = [];
  for (const p of cfg.providerOrder) {
    if (p === "gemini" && cfg.geminiKey) {
      plan.push({ provider: "gemini", model: cfg.geminiModel });
      if (cfg.geminiFallbackModel && cfg.geminiFallbackModel !== cfg.geminiModel) {
        plan.push({ provider: "gemini", model: cfg.geminiFallbackModel });
      }
    }
    if (p === "groq" && cfg.groqKey) {
      plan.push({ provider: "groq", model: cfg.groqModel });
      if (cfg.groqFallbackModel && cfg.groqFallbackModel !== cfg.groqModel) {
        plan.push({ provider: "groq", model: cfg.groqFallbackModel });
      }
    }
  }
  return plan;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withTimeout(fn, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

function toLLMError(err) {
  return err instanceof LLMError ? err : new LLMError(err?.message || "LLM error", { code: "error" });
}

async function run({ system, messages, json, schema, temperature, maxOutputTokens, task }) {
  const cfg = getLlmConfig();
  const plan = buildPlan(cfg);
  if (plan.length === 0) {
    throw new LLMUnavailableError("Provider AI belum dikonfigurasi (GEMINI_KEY / GROQ_API_KEY).");
  }

  const attempts = [];
  const deadline = Date.now() + cfg.totalBudgetMs;
  for (const step of plan) {
    const key = `${step.provider}:${step.model}`;
    // Anggaran waktu total: jangan memulai percobaan baru bila sisa waktu terlalu sedikit (fungsi serverless dibatasi).
    if (deadline - Date.now() < 3000) {
      attempts.push({ ...step, skipped: "time_budget" });
      continue;
    }
    if (isOpen(key)) {
      attempts.push({ ...step, skipped: "circuit_open" });
      continue;
    }

    const started = Date.now();
    for (let retry = 0; retry <= cfg.transientRetries; retry += 1) {
      try {
        const remaining = deadline - Date.now();
        if (remaining < 3000) break;
        const text = await withTimeout(
          (signal) =>
            providers[step.provider].generate({
              model: step.model,
              system,
              messages,
              json,
              temperature,
              maxOutputTokens,
              signal,
            }),
          Math.min(cfg.timeoutMs, remaining - 1000),
        );

        if (!text || !String(text).trim()) {
          throw new LLMError("Respons kosong dari model", { code: "empty", retryable: false });
        }

        let data = text;
        if (json) {
          data = parseJsonLoose(text);
          if (schema) {
            const parsed = schema.safeParse(data);
            if (!parsed.success) {
              const why = parsed.error.issues
                .slice(0, 3)
                .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
                .join("; ");
              throw new LLMError(`Skema respons tidak valid: ${why}`, { code: "schema", retryable: false });
            }
            data = parsed.data;
          }
        }

        recordOk(key);
        const meta = {
          provider: step.provider,
          model: step.model,
          attempts: attempts.length + 1,
          latencyMs: Date.now() - started,
          task,
        };
        if (attempts.length > 0) {
          logger.warn({ ...meta, previous: attempts }, "LLM berhasil lewat cadangan");
        }
        return { data, meta };
      } catch (err) {
        const e = toLLMError(err);
        attempts.push({ ...step, code: e.code, status: e.status, message: e.message });
        // Timeout sudah memakan seluruh jatah waktunya -> jangan diulang di model yang sama (langsung ke cadangan).
        if (e.retryable && e.code !== "timeout" && retry < cfg.transientRetries) {
          await sleep(300 * (retry + 1));
          continue;
        }
        // Masalah isi respons (schema/kosong/bukan JSON) bukan tanda model down.
        if (!["schema", "empty", "bad_json"].includes(e.code)) recordFail(key, cfg);
        break;
      }
    }
  }

  logger.error({ task, attempts }, "Semua provider LLM gagal");
  throw new LLMUnavailableError(undefined, attempts);
}

/** Minta JSON terstruktur. `schema` = zod schema (divalidasi; gagal -> coba model/provider berikutnya). */
function generateJSON({ system, prompt, schema, temperature = 0.2, maxOutputTokens = 6144, task = "json" }) {
  return run({
    system,
    messages: [{ role: "user", content: prompt }],
    json: true,
    schema,
    temperature,
    maxOutputTokens,
    task,
  });
}

/** Chat teks biasa. `messages` = [{role:'user'|'assistant', content}] */
function generateText({ system, messages, temperature = 0.5, maxOutputTokens = 1024, task = "chat" }) {
  return run({ system, messages, json: false, temperature, maxOutputTokens, task });
}

function _resetForTests() {
  breaker.clear();
}

module.exports = { generateJSON, generateText, buildPlan, _resetForTests };
