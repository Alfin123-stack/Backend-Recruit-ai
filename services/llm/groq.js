const { LLMError } = require("./errors");
const { getLlmConfig } = require("../../config/llm");

// Cadangan: Groq punya API OpenAI-compatible. Dipanggil via fetch (tanpa dependensi tambahan).
// Untuk output JSON dipakai "JSON object mode" + validasi zod di sisi kita, karena dukungan
// json_schema berbeda-beda per model (dan sebagian model mengabaikannya).
async function generate({ model, system, messages, json, temperature, maxOutputTokens, signal }) {
  const cfg = getLlmConfig();
  const body = {
    model,
    messages: [
      ...(system ? [{ role: "system", content: system }] : []),
      ...messages.map((m) => ({
        role: m.role === "model" ? "assistant" : m.role === "assistant" ? "assistant" : "user",
        content: String(m.content ?? ""),
      })),
    ],
    temperature,
    max_completion_tokens: maxOutputTokens,
    ...(json ? { response_format: { type: "json_object" } } : {}),
  };

  let res;
  try {
    res = await fetch(`${cfg.groqBaseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.groqKey}` },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new LLMError("Timeout memanggil Groq", { code: "timeout", retryable: true });
    }
    throw new LLMError(err?.message || "Gagal terhubung ke Groq", { code: "network", retryable: true });
  }

  if (!res.ok) {
    let detail = "";
    try {
      const j = await res.json();
      detail = j?.error?.message || "";
    } catch {
      /* abaikan */
    }
    throw new LLMError(`Groq ${res.status}${detail ? `: ${detail}` : ""}`, {
      status: res.status,
      code: String(res.status),
      retryable: res.status >= 500,
    });
  }

  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? "";
}

module.exports = { generate };
